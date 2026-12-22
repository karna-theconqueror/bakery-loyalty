'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { config } = require('../config');
const { getDb, nowIso } = require('../db');
const { verifyWebhook, verifySignature, handleWebhookPayload, runDailyCheck } = require('../whatsapp');
const { csrfGuard } = require('../auth');

function createWebhookRouter({ db = getDb() } = {}) {
  const router = express.Router();

  router.get('/webhook/whatsapp', (req, res) => {
    const challenge = verifyWebhook(
      req.query['hub.verify_token'],
      req.query['hub.mode'],
      req.query['hub.challenge']
    );
    if (challenge === null || challenge === undefined) return res.status(403).send('Verification failed');
    res.type('text/plain').send(String(challenge));
  });

  router.post(
    '/webhook/whatsapp',
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req, res) => {
      if (!config.WHATSAPP_APP_SECRET) {
        return res.status(503).send('Webhook secret not configured');
      }
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      const signature = req.headers['x-hub-signature-256'];
      if (!verifySignature(raw, signature)) {
        return res.status(403).send('Invalid signature');
      }
      let payload;
      try {
        payload = JSON.parse(raw.toString('utf8'));
      } catch {
        return res.status(400).send('Invalid JSON');
      }
      const eventId = crypto.createHash('sha256').update(raw).digest('hex');
      const inserted = db.prepare('INSERT OR IGNORE INTO webhook_events (event_id, created_at) VALUES (?, ?)')
        .run(eventId, nowIso());
      if (inserted.changes > 0) {
        handleWebhookPayload(db, payload);
      }
      res.status(200).send('EVENT_RECEIVED');
    }
  );

  function requireCronSecret(req, res, next) {
    const provided = req.headers['x-cron-secret'] || req.query.secret || '';
    if (!config.CRON_SECRET) {
      return res.status(503).json({ error: 'CRON_SECRET is not configured' });
    }
    const a = Buffer.from(String(provided));
    const b = Buffer.from(config.CRON_SECRET);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Invalid cron secret' });
    }
    next();
  }

  router.post('/api/cron/daily', csrfGuard, requireCronSecret, async (req, res, next) => {
    try {
      const result = await runDailyCheck({ db });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createWebhookRouter };
