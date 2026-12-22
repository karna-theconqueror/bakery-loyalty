'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { config } = require('./config');
const { getDb, closeDb, shopDate } = require('./db');

function backup() {
  const db = getDb();
  const dir = path.join(config.DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = `bakery-${shopDate(new Date())}.sqlite`;
  const target = path.join(dir, name);
  const escaped = target.replace(/'/g, "''");
  try {
    db.exec(`VACUUM INTO '${escaped}'`);
  } catch {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(config.DB_PATH, target);
  }
  // Keep the 14 most recent backups.
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('bakery-') && f.endsWith('.sqlite')).sort();
  for (const file of files.slice(0, -14)) fs.unlinkSync(path.join(dir, file));
  console.log(`Backup written to ${target}`);
  closeDb();
}

backup();
