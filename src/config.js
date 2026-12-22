'use strict';

const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

function bool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function loadEnvFile() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadEnvFile();

const config = {
  ROOT,
  DATA_DIR,
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '0.0.0.0',
  DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'bakery.sqlite'),
  PUBLIC_BASE_URL: (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, ''),
  OWNER_PASSWORD_HASH: process.env.OWNER_PASSWORD_HASH || '',
  OWNER_PASSWORD: process.env.OWNER_PASSWORD || '',
  SESSION_SECRET: process.env.SESSION_SECRET || '',
  COOKIE_SECURE: bool(process.env.COOKIE_SECURE),
  CRON_SECRET: process.env.CRON_SECRET || '',
  DEFAULT_COUNTRY_CODE: (process.env.DEFAULT_COUNTRY_CODE || '91').replace(/\D/g, ''),
  SHOP_TIMEZONE: process.env.SHOP_TIMEZONE || 'Asia/Kolkata',

  WHATSAPP_API_VERSION: process.env.WHATSAPP_API_VERSION || 'v21.0',
  WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN || '',
  WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET || '',
  WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN || '',
  WHATSAPP_SIMULATE: bool(process.env.WHATSAPP_SIMULATE, false),

  TEMPLATES: {
    welcome: process.env.WHATSAPP_TEMPLATE_WELCOME || 'welcome_message',
    birthday: process.env.WHATSAPP_TEMPLATE_BIRTHDAY || 'birthday_offer',
    inactive_10: process.env.WHATSAPP_TEMPLATE_INACTIVE_10 || 'inactive_offer',
    inactive_20: process.env.WHATSAPP_TEMPLATE_INACTIVE_20 || 'we_miss_you',
  },
};

// Persist a random session secret if one was not supplied, so logins survive restarts.
const secretPath = path.join(DATA_DIR, '.session-secret');
if (!config.SESSION_SECRET) {
  if (fs.existsSync(secretPath)) {
    config.SESSION_SECRET = fs.readFileSync(secretPath, 'utf8').trim();
  }
  if (!config.SESSION_SECRET) {
    config.SESSION_SECRET = require('node:crypto').randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, config.SESSION_SECRET, { mode: 0o600 });
  }
}

function isWhatsAppConfigured() {
  return Boolean(config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_PHONE_NUMBER_ID);
}

function isWhatsAppSimulated() {
  return config.WHATSAPP_SIMULATE || !isWhatsAppConfigured();
}

module.exports = { config, isWhatsAppConfigured, isWhatsAppSimulated };
