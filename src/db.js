'use strict';

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { config } = require('./config');

const _dbs = new Map();

function getDb(dbPath = config.DB_PATH) {
  const key = path.resolve(dbPath);
  if (_dbs.has(key)) return _dbs.get(key);
  const db = new DatabaseSync(key);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  _dbs.set(key, db);
  return db;
}

function closeDb() {
  for (const db of _dbs.values()) db.close();
  _dbs.clear();
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      birth_date TEXT NOT NULL,
      consent INTEGER NOT NULL DEFAULT 0,
      consent_at TEXT,
      opted_out_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      visit_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (customer_id, visit_date)
    );
    CREATE INDEX IF NOT EXISTS idx_visits_date ON visits(visit_date);
    CREATE INDEX IF NOT EXISTS idx_visits_customer ON visits(customer_id, visit_date);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      phone TEXT NOT NULL,
      template_key TEXT NOT NULL,
      template_name TEXT NOT NULL,
      dedupe_key TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'queued',
      simulated INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 1,
      wamid TEXT,
      error_code TEXT,
      error_message TEXT,
      details TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_msg_created ON message_log(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_msg_status ON message_log(status);
    CREATE INDEX IF NOT EXISTS idx_msg_wamid ON message_log(wamid);

    CREATE TABLE IF NOT EXISTS webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
  `);
}

function nowIso() {
  return new Date().toISOString();
}

// YYYY-MM-DD in the configured shop timezone (defaults to Asia/Kolkata).
function shopDate(date = new Date(), timeZone = config.SHOP_TIMEZONE) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }
}

function addDaysIso(isoDate, days) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T12:00:00Z`);
  const b = Date.parse(`${toIso}T12:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

module.exports = { getDb, closeDb, nowIso, shopDate, addDaysIso, daysBetween, isValidIsoDate };
