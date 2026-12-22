'use strict';

const { config } = require('./config');
const { shopDate, getDb } = require('./db');
const { getSettings } = require('./settings');
const { runDailyCheck } = require('./whatsapp');

function shopHour(now, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);
    return Number(parts.find((p) => p.type === 'hour')?.value || '0') % 24;
  } catch {
    return now.getHours();
  }
}

function startScheduler({ db = getDb(), hour = Number(config.DAILY_CHECK_HOUR || 9), intervalMs = 15 * 60 * 1000 } = {}) {
  if (String(config.ENABLE_SCHEDULER || 'true').toLowerCase() === 'false') {
    return () => {};
  }
  let lastRunDate = null;
  let running = false;

  async function tick() {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      const tz = getSettings(db).shop_timezone;
      const date = shopDate(now, tz);
      if (date !== lastRunDate && shopHour(now, tz) >= hour) {
        const result = await runDailyCheck({ db, now });
        lastRunDate = date;
        console.log(`[daily] ${date}: sent=${result.sent} skipped=${result.skipped} failed=${result.failed}`);
      }
    } catch (err) {
      console.error('[daily] check failed:', err.message);
    } finally {
      running = false;
    }
  }

  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { startScheduler, shopHour };
