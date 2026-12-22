'use strict';

const express = require('express');
const { config, isWhatsAppConfigured, isWhatsAppSimulated } = require('../config');
const { getDb, shopDate } = require('../db');
const { renderPage, publicVars } = require('../view');
const { formatPhone } = require('../phone');
const { getStats, listCustomers, setCustomerOptOut, deleteCustomer } = require('../visits');
const { getSettings, updateSettings } = require('../settings');
const { createXlsx } = require('../xlsx');
const {
  checkOwnerPassword,
  hasOwnerPassword,
  setSessionCookie,
  clearSessionCookie,
  isAuthenticated,
  requireOwner,
  rateLimit,
  csrfGuard,
} = require('../auth');

function createAdminRouter({ db = getDb(), runDailyCheck } = {}) {
  const router = express.Router();
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 12, keyPrefix: 'owner-login' });

  router.get('/admin', (req, res) => {
    res.type('html').send(renderPage('admin.html', publicVars(db)));
  });

  router.post('/api/admin/login', loginLimiter, csrfGuard, (req, res) => {
    const password = req.body?.password;
    if (typeof password !== 'string' || !checkOwnerPassword(password)) {
      return res.status(401).json({ error: hasOwnerPassword() ? 'Incorrect password.' : 'Owner password is not configured. Run npm run setup.' });
    }
    setSessionCookie(res);
    res.json({ ok: true });
  });

  router.post('/api/admin/logout', csrfGuard, (req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/api/admin/session', (req, res) => {
    res.json({
      authenticated: isAuthenticated(req),
      whatsapp: {
        configured: isWhatsAppConfigured(),
        simulated: isWhatsAppSimulated(),
        mode: isWhatsAppSimulated() ? 'simulated' : 'live',
      },
      passwordConfigured: hasOwnerPassword(),
    });
  });

  router.use('/api/admin', requireOwner);

  router.get('/api/admin/overview', (req, res) => {
    res.json(getStats(db));
  });

  router.get('/api/admin/customers', (req, res) => {
    const customers = listCustomers(db, {
      search: req.query.search,
      filter: req.query.filter,
    });
    res.json({ customers, today: shopDate(new Date(), getSettings(db).shop_timezone) });
  });

  router.get('/api/admin/customers/export', (req, res) => {
    const customers = listCustomers(db, {
      search: req.query.search,
      filter: req.query.filter,
    });
    const settings = getSettings(db);
    const headers = [
      'Name',
      'WhatsApp number',
      'Birth date',
      'WhatsApp consent',
      'First visit',
      'Last visit',
      'Visit count',
      'Days since last visit',
      'Status',
    ];
    const rows = customers.map((c) => {
      let status = c.opted_out ? 'Stopped (STOP)' : c.consent ? 'Opted in' : 'No consent';
      if (c.is_inactive) status += ' · Inactive';
      if (c.has_upcoming_birthday) status += ' · Upcoming birthday';
      return [
        c.name,
        formatPhone(c.phone),
        c.birth_date,
        c.opted_out ? 'STOP' : c.consent ? 'Yes' : 'No',
        c.first_visit || '',
        c.last_visit || '',
        c.visit_count,
        c.days_since_visit ?? '',
        status,
      ];
    });
    const buffer = createXlsx(headers, rows, {
      sheetName: 'Customers',
      widths: [24, 20, 14, 18, 14, 14, 13, 20, 34],
    });
    const filename = `bakery-customers-${shopDate(new Date(), settings.shop_timezone)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  });

  router.post('/api/admin/customers/:id/optout', csrfGuard, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid customer ID' });
    const optedOut = req.body?.optedOut === true;
    const customer = setCustomerOptOut(db, id, optedOut);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    res.json({ ok: true, opted_out: Boolean(customer.opted_out_at) });
  });

  router.delete('/api/admin/customers/:id', csrfGuard, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid customer ID' });
    if (!deleteCustomer(db, id)) return res.status(404).json({ error: 'Customer not found' });
    res.json({ ok: true });
  });

  router.get('/api/admin/messages', (req, res) => {
    const status = String(req.query.status || 'all');
    const valid = new Set(['all', 'sent', 'delivered', 'read', 'failed', 'queued']);
    const where = valid.has(status) && status !== 'all' ? 'WHERE m.status = ?' : '';
    const params = valid.has(status) && status !== 'all' ? [status] : [];
    const messages = db
      .prepare(
        `SELECT m.id, m.customer_id, m.phone, c.name AS customer_name,
                m.template_key, m.template_name, m.status, m.simulated, m.attempts,
                m.wamid, m.error_code, m.error_message, m.created_at, m.updated_at
         FROM message_log m
         LEFT JOIN customers c ON c.id = m.customer_id
         ${where}
         ORDER BY m.id DESC
         LIMIT 500`
      )
      .all(...params);
    const counts = db.prepare('SELECT status, COUNT(*) AS count FROM message_log GROUP BY status').all();
    res.json({
      messages,
      counts: Object.fromEntries(counts.map((r) => [r.status, r.count])),
      templates: config.TEMPLATES,
      whatsappMode: isWhatsAppSimulated() ? 'simulated' : 'live',
    });
  });

  router.get('/api/admin/settings', (req, res) => {
    res.json({
      settings: getSettings(db),
      templates: config.TEMPLATES,
      whatsappMode: isWhatsAppSimulated() ? 'simulated' : 'live',
      countryCode: config.DEFAULT_COUNTRY_CODE,
    });
  });

  router.put('/api/admin/settings', csrfGuard, (req, res) => {
    const settings = updateSettings(db, req.body);
    res.json({ ok: true, settings });
  });

  if (runDailyCheck) {
    router.post('/api/admin/cron/run', csrfGuard, async (req, res, next) => {
      try {
        const result = await runDailyCheck({ db });
        res.json({ ok: true, result });
      } catch (err) {
        next(err);
      }
    });
  }

  return router;
}

module.exports = { createAdminRouter };
