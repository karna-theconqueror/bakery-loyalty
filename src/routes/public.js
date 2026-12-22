'use strict';

const express = require('express');
const { config } = require('../config');
const { getDb, shopDate } = require('../db');
const { renderPage, publicVars } = require('../view');
const { signupCustomer, checkInCustomer } = require('../visits');
const { rateLimit } = require('../auth');
const { generateQr } = require('../qr');
const { sendWelcome } = require('../whatsapp');

function createPublicRouter({ db = getDb() } = {}) {
  const router = express.Router();
  const formLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'public-form' });

  router.get('/', (req, res) => {
    res.type('html').send(renderPage('index.html', publicVars(db)));
  });

  router.post('/api/signup', formLimiter, async (req, res, next) => {
    try {
      const today = shopDate(new Date());
      const result = signupCustomer(db, req.body || {}, { today });
      if (result.status === 'invalid') return res.status(400).json({ error: result.error });
      if (result.status === 'already_registered') {
        return res.status(409).json({ error: result.error, code: 'ALREADY_REGISTERED' });
      }
      let messageStatus = null;
      if (result.consent) {
        try {
          messageStatus = await sendWelcome(db, result.customer);
        } catch (err) {
          // Signup must still succeed even if WhatsApp is temporarily unavailable.
          console.error('[whatsapp] welcome send failed:', err.message);
          messageStatus = { status: 'failed', error: err.message };
        }
      }
      res.status(201).json({
        customer: {
          id: result.customer.id,
          name: result.customer.name,
          visit_count: result.customer.visit_count,
        },
        consent: result.consent,
        today,
        welcomeMessage: messageStatus,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/checkin', formLimiter, (req, res, next) => {
    try {
      const result = checkInCustomer(db, req.body || {});
      if (result.status === 'invalid') return res.status(400).json({ error: result.error });
      if (result.status === 'not_found') {
        return res.status(404).json({ error: result.error, code: 'NOT_FOUND' });
      }
      res.json({
        status: result.status,
        customer: {
          id: result.customer.id,
          name: result.customer.name,
          visit_count: result.customer.visit_count,
          first_visit: result.customer.first_visit,
          last_visit: result.customer.last_visit,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/qr', async (req, res, next) => {
    try {
      const settings = publicVars(db);
      const url = config.PUBLIC_BASE_URL;
      const { svg, png } = await generateQr(url);
      res.type('html').send(renderPage('qr.html', {
        ...settings,
        QR_URL: url,
      }, { QR_SVG: svg, QR_PNG: png }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createPublicRouter };
