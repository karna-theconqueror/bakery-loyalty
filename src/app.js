'use strict';

const express = require('express');
const path = require('node:path');
const { config } = require('./config');
const { getDb } = require('./db');
const { createPublicRouter } = require('./routes/public');
const { createAdminRouter } = require('./routes/admin');
const { createWebhookRouter } = require('./routes/webhook');

function createApp({ db = getDb(), runDailyCheck } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Raw-body webhook must run before express.json() so HMAC verifies exact bytes.
  app.use(createWebhookRouter({ db }));
  app.use(express.json({ limit: '32kb' }));
  app.use('/css', express.static(path.join(config.ROOT, 'public', 'css')));
  app.use('/js', express.static(path.join(config.ROOT, 'public', 'js')));

  app.use(createPublicRouter({ db }));
  app.use(createAdminRouter({ db, runDailyCheck }));

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    console.error('[server]', err.message);
    if (res.headersSent) return next(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Internal server error' });
  });
  return app;
}

module.exports = { createApp };
