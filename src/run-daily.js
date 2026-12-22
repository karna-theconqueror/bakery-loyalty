'use strict';

const { getDb, closeDb } = require('./db');
const { runDailyCheck } = require('./whatsapp');

async function main() {
  const dateArg = process.argv.find((arg) => arg.startsWith('--date='));
  let now = new Date();
  if (dateArg) {
    const value = dateArg.slice('--date='.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use --date=YYYY-MM-DD');
    now = new Date(`${value}T12:00:00Z`);
  }
  const db = getDb();
  const result = await runDailyCheck({ db, now });
  console.log(JSON.stringify(result));
  closeDb();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
