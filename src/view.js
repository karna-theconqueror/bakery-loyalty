'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { config } = require('./config');
const { getSettings } = require('./settings');
const { shopDate } = require('./db');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPage(fileName, vars = {}, rawVars = {}) {
  const filePath = path.join(config.ROOT, 'public', fileName);
  let html = fs.readFileSync(filePath, 'utf8');
  for (const [key, value] of Object.entries(rawVars)) {
    html = html.split(`{{${key}}}`).join(String(value));
  }
  for (const [key, value] of Object.entries(vars)) {
    html = html.split(`{{${key}}}`).join(escapeHtml(value));
  }
  return html;
}

function publicVars(db) {
  const settings = getSettings(db);
  return {
    BAKERY_NAME: settings.bakery_name,
    COUNTRY_CODE: config.DEFAULT_COUNTRY_CODE,
    TODAY: shopDate(new Date(), settings.shop_timezone),
    PHONE_PLACEHOLDER: config.DEFAULT_COUNTRY_CODE === '91' ? 'e.g. 98765 43210' : 'e.g. +1 555 123 4567',
  };
}

module.exports = { escapeHtml, renderPage, publicVars };
