'use strict';

const crypto = require('node:crypto');
const { config, isWhatsAppSimulated } = require('./config');
const { nowIso, shopDate, daysBetween } = require('./db');
const { getSettings, firstName } = require('./settings');
const { maskPhone, formatPhone } = require('./phone');

const API_BASE = () => `https://graph.facebook.com/${config.WHATSAPP_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`;
const MAX_ATTEMPTS = 3;

function pickExisting(db, dedupeKey) {
  return db.prepare('SELECT * FROM message_log WHERE dedupe_key = ?').get(dedupeKey) || null;
}

function saveLog(db, row) {
  const ts = nowIso();
  db.prepare(
    `INSERT INTO message_log
      (customer_id, phone, template_key, template_name, dedupe_key, status, simulated, attempts, wamid, error_code, error_message, details, created_at, updated_at)
     VALUES (@customer_id, @phone, @template_key, @template_name, @dedupe_key, @status, @simulated, @attempts, @wamid, @error_code, @error_message, @details, @created_at, @updated_at)
     ON CONFLICT(dedupe_key) DO UPDATE SET
       status = excluded.status,
       simulated = excluded.simulated,
       attempts = excluded.attempts,
       wamid = COALESCE(excluded.wamid, message_log.wamid),
       error_code = excluded.error_code,
       error_message = excluded.error_message,
       updated_at = excluded.updated_at`
  ).run({ ...row, created_at: row.created_at || ts, updated_at: ts });
}

/**
 * Send a single approved template message, with once-per-period idempotency.
 * @returns {Promise<{status:string, skipped?:boolean, simulated?:boolean, reason?:string, id?:number}>}
 */
async function sendTemplate(db, customer, { templateKey, templateName, parameters, dedupeKey }) {
  if (!customer) return { status: 'skipped', reason: 'no_customer' };
  if (customer.opted_out_at) return { status: 'skipped', reason: 'stopped' };
  if (!customer.consent) return { status: 'skipped', reason: 'no_consent' };

  const existing = pickExisting(db, dedupeKey);
  if (existing) {
    if (['queued', 'sent', 'delivered', 'read'].includes(existing.status)) {
      return { status: existing.status, skipped: true, simulated: Boolean(existing.simulated), id: existing.id };
    }
    if (existing.attempts >= MAX_ATTEMPTS) {
      return { status: 'failed', skipped: true, id: existing.id };
    }
  }

  const simulated = isWhatsAppSimulated();
  const base = {
    customer_id: customer.id,
    phone: customer.phone,
    template_key: templateKey,
    template_name: templateName,
    dedupe_key: dedupeKey,
    simulated: simulated ? 1 : 0,
    attempts: (existing?.attempts || 0) + 1,
    details: JSON.stringify(parameters),
    created_at: existing?.created_at || nowIso(),
  };

  if (simulated) {
    saveLog(db, {
      ...base,
      status: 'sent',
      wamid: `SIM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      error_code: null,
      error_message: null,
    });
    return { status: 'sent', simulated: true, id: pickExisting(db, dedupeKey).id };
  }

  // Reserve the row first so a server crash cannot cause duplicate sends.
  saveLog(db, { ...base, status: 'queued', wamid: null, error_code: null, error_message: null });
  const logId = pickExisting(db, dedupeKey).id;

  try {
    const response = await fetch(API_BASE(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: formatPhone(customer.phone),
        type: 'template',
        template: {
          name: templateName,
          language: { code: 'en' },
          ...(parameters.length
            ? { components: [{ type: 'body', parameters: parameters.map((text) => ({ type: 'text', text: String(text) })) }] }
            : {}),
        },
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = payload.error || {};
      const code = err.code != null ? String(err.code) : `HTTP_${response.status}`;
      const message = err.message || `WhatsApp API error ${response.status}`;
      // Meta error 131026 / 131049 indicates the recipient cannot be messaged (opt-out/blocked).
      if (['131026', '131049'].includes(code)) {
        db.prepare('UPDATE customers SET opted_out_at = COALESCE(opted_out_at, ?), consent = 0, updated_at = ? WHERE id = ?')
          .run(nowIso(), nowIso(), customer.id);
      }
      saveLog(db, { ...base, status: 'failed', wamid: null, error_code: code, error_message: String(message).slice(0, 500) });
      return { status: 'failed', error: message, id: logId };
    }
    const wamid = payload.messages?.[0]?.id || null;
    saveLog(db, { ...base, status: 'sent', wamid, error_code: null, error_message: null });
    return { status: 'sent', id: logId };
  } catch (err) {
    saveLog(db, { ...base, status: 'failed', wamid: null, error_code: 'NETWORK', error_message: String(err.message).slice(0, 500) });
    return { status: 'failed', error: err.message, id: logId };
  }
}

async function sendWelcome(db, customer) {
  const settings = getSettings(db);
  // Meta's pre-approved "hello_world" test template has no variables.
  const isHelloWorld = config.TEMPLATES.welcome === 'hello_world';
  return sendTemplate(db, customer, {
    templateKey: 'welcome',
    templateName: config.TEMPLATES.welcome,
    parameters: isHelloWorld ? [] : [firstName(customer.name), settings.bakery_name, settings.welcome_message],
    dedupeKey: `welcome:${customer.id}`,
  });
}

function buildCampaigns(db, customer, settings, today) {
  const campaigns = [];
  const name = firstName(customer.name);
  const monthDay = customer.birth_date.slice(5);

  if (monthDay === today.slice(5)) {
    campaigns.push({
      templateKey: 'birthday',
      templateName: config.TEMPLATES.birthday,
      parameters: [name, settings.birthday_offer, settings.birthday_message, settings.bakery_name],
      dedupeKey: `birthday:${customer.id}:${today.slice(0, 4)}`,
    });
    // Birthday wins over an inactive nudge on the same day to avoid double messaging.
    return campaigns;
  }

  const lastVisit = customer.last_visit || customer.created_at.slice(0, 10);
  const daysSince = daysBetween(lastVisit, today);
  const day1 = Number(settings.inactive_days_1);
  const day2 = Number(settings.inactive_days_2);

  if (daysSince >= day2) {
    campaigns.push({
      templateKey: 'inactive_20',
      templateName: config.TEMPLATES.inactive_20,
      parameters: [name, settings.bakery_name, settings.inactive_message_2],
      dedupeKey: `inactive20:${customer.id}:${lastVisit}`,
    });
  } else if (daysSince >= day1) {
    campaigns.push({
      templateKey: 'inactive_10',
      templateName: config.TEMPLATES.inactive_10,
      parameters: [name, settings.bakery_name, settings.inactive_offer, settings.inactive_message_1],
      dedupeKey: `inactive10:${customer.id}:${lastVisit}`,
    });
  }
  return campaigns;
}

async function runDailyCheck({ db, now = new Date() } = {}) {
  const settings = getSettings(db);
  const today = shopDate(now, settings.shop_timezone);
  const customers = db
    .prepare(
      `SELECT c.*, MAX(v.visit_date) AS last_visit
       FROM customers c
       LEFT JOIN visits v ON v.customer_id = c.id
       WHERE c.consent = 1 AND c.opted_out_at IS NULL
       GROUP BY c.id
       ORDER BY c.id`
    )
    .all();

  const result = { date: today, eligible: customers.length, sent: 0, skipped: 0, failed: 0 };
  const live = !isWhatsAppSimulated();

  for (const customer of customers) {
    for (const campaign of buildCampaigns(db, customer, settings, today)) {
      const outcome = await sendTemplate(db, customer, campaign);
      if (outcome.skipped) result.skipped += 1;
      else if (outcome.status === 'sent') result.sent += 1;
      else result.failed += 1;
      if (live) await new Promise((resolve) => setTimeout(resolve, 60));
    }
  }

  // Retain webhook dedupe records for 30 days.
  db.prepare('DELETE FROM webhook_events WHERE created_at < ?').run(
    new Date(Date.now() - 30 * 86400000).toISOString()
  );
  return result;
}

function verifyWebhook(token, mode, challenge) {
  if (mode !== 'subscribe' || !config.WHATSAPP_VERIFY_TOKEN || !token) return null;
  const a = Buffer.from(String(token));
  const b = Buffer.from(config.WHATSAPP_VERIFY_TOKEN);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return challenge;
}

function verifySignature(rawBody, signatureHeader) {
  if (!config.WHATSAPP_APP_SECRET) return false;
  if (typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=')) return false;
  const expected = crypto
    .createHmac('sha256', config.WHATSAPP_APP_SECRET)
    .update(rawBody)
    .digest('hex');
  const received = signatureHeader.slice(7).toLowerCase();
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function handleWebhookPayload(db, payload) {
  const STOP_RE = /^\s*(stop|unsubscribe|opt[\s-]?out|cancel)\s*!?\s*$/i;
  let processed = 0;
  const entries = payload?.entry || [];

  for (const entry of entries) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue;
      const value = change.value || {};

      for (const status of value.statuses || []) {
        const wamid = status.id;
        if (!wamid) continue;
        const mapped = ['sent', 'delivered', 'read', 'failed'].includes(status.status)
          ? status.status
          : 'failed';
        const error = status.error || status.errors?.[0] || null;
        db.prepare(
          `UPDATE message_log
           SET status = ?, error_code = COALESCE(?, error_code), error_message = COALESCE(?, error_message), updated_at = ?
           WHERE wamid = ?`
        ).run(
          mapped,
          error?.code != null ? String(error.code) : null,
          error?.message ? String(error.message).slice(0, 500) : null,
          nowIso(),
          wamid
        );
        processed += 1;
      }

      for (const message of value.messages || []) {
        const text = message.text?.body || '';
        if (message.type === 'text' && STOP_RE.test(text) && message.from) {
          const phone = String(message.from).replace(/\D/g, '');
          const customer = db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone);
          if (customer) {
            const ts = nowIso();
            db.prepare('UPDATE customers SET opted_out_at = COALESCE(opted_out_at, ?), consent = 0, updated_at = ? WHERE id = ?')
              .run(ts, ts, customer.id);
            db.prepare("UPDATE message_log SET status = 'failed', error_code = 'STOP', error_message = 'Customer replied STOP', updated_at = ? WHERE customer_id = ? AND status = 'queued'")
              .run(ts, customer.id);
          }
        }
        processed += 1;
      }
    }
  }
  return processed;
}

function isStopReply(text) {
  return typeof text === 'string' && /^\s*(stop|unsubscribe|opt[\s-]?out|cancel)\s*!?\s*$/i.test(text);
}

module.exports = {
  sendTemplate,
  sendWelcome,
  buildCampaigns,
  runDailyCheck,
  verifyWebhook,
  verifySignature,
  handleWebhookPayload,
  isStopReply,
  maskPhone,
};
