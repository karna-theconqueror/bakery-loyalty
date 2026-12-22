'use strict';

const { config } = require('./config');
const { nowIso } = require('./db');

const DEFAULTS = {
  bakery_name: 'Sunrise Bakery',
  shop_timezone: 'Asia/Kolkata',
  welcome_message: 'We are so glad you joined us! Show your welcome smile at the counter on your next visit.',
  birthday_offer: 'a complimentary pastry with any purchase',
  birthday_message: 'Come in and celebrate with us — show this message at the counter to claim your treat.',
  inactive_days_1: '10',
  inactive_offer: '20% off your next visit',
  inactive_message_1: 'We have saved a little something sweet for you.',
  inactive_days_2: '20',
  inactive_message_2: 'We miss you! Your favourite bake is waiting for you.',
  birthday_days_ahead: '30',
};

const TEXT_KEYS = [
  'bakery_name',
  'welcome_message',
  'birthday_offer',
  'birthday_message',
  'inactive_offer',
  'inactive_message_1',
  'inactive_message_2',
];

const INT_KEYS = {
  inactive_days_1: { min: 1, max: 365 },
  inactive_days_2: { min: 2, max: 730 },
  birthday_days_ahead: { min: 1, max: 365 },
};

function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = { ...DEFAULTS };
  for (const row of rows) settings[row.key] = row.value;
  // Validate numeric settings defensively even if DB was edited manually.
  for (const [key, rule] of Object.entries(INT_KEYS)) {
    const n = Number(settings[key]);
    if (!Number.isInteger(n) || n < rule.min || n > rule.max) settings[key] = DEFAULTS[key];
  }
  return settings;
}

function updateSettings(db, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('Invalid settings payload'), { status: 400 });
  }
  const allowed = new Set([...TEXT_KEYS, ...Object.keys(INT_KEYS), 'shop_timezone']);
  const entries = [];
  for (const [key, raw] of Object.entries(input)) {
    if (!allowed.has(key)) continue;
    if (typeof raw !== 'string' && typeof raw !== 'number') {
      throw Object.assign(new Error(`Invalid value for ${key}`), { status: 400 });
    }
    let value = String(raw).trim();
    if (key in INT_KEYS) {
      const n = Number(value);
      const rule = INT_KEYS[key];
      if (!Number.isInteger(n) || n < rule.min || n > rule.max) {
        throw Object.assign(new Error(`${key} must be between ${rule.min} and ${rule.max}`), { status: 400 });
      }
      value = String(n);
    } else if (key === 'shop_timezone') {
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: value });
      } catch {
        throw Object.assign(new Error('Invalid time zone'), { status: 400 });
      }
    } else {
      if (value.length > 400) {
        throw Object.assign(new Error(`${key} must be 400 characters or fewer`), { status: 400 });
      }
      if (key === 'bakery_name' && !value) {
        throw Object.assign(new Error('Bakery name cannot be empty'), { status: 400 });
      }
    }
    entries.push([key, value]);
  }
  if (!entries.length) return getSettings(db);
  const stmt = db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  );
  const ts = nowIso();
  db.exec('BEGIN');
  try {
    for (const [key, value] of entries) stmt.run(key, value, ts);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getSettings(db);
}

function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || 'friend';
}

module.exports = { DEFAULTS, TEXT_KEYS, INT_KEYS, getSettings, updateSettings, firstName };
