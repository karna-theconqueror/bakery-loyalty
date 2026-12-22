'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.OWNER_PASSWORD = 'correct-horse-battery';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.WHATSAPP_VERIFY_TOKEN = 'test-verify-token';
process.env.WHATSAPP_SIMULATE = 'true';
process.env.CRON_SECRET = 'test-cron-secret';
process.env.DEFAULT_COUNTRY_CODE = '91';
process.env.SHOP_TIMEZONE = 'Asia/Kolkata';

const { createApp } = require('../src/app');
const { getDb, closeDb, nowIso, shopDate, addDaysIso } = require('../src/db');
const { config } = require('../src/config');
const { normalizePhone } = require('../src/phone');
const { getStats, listCustomers } = require('../src/visits');
const { getSettings, updateSettings } = require('../src/settings');
const { runDailyCheck, buildCampaigns, verifySignature, handleWebhookPayload } = require('../src/whatsapp');
const { createXlsx } = require('../src/xlsx');

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-test-'));
  return getDb(path.join(dir, 'test.sqlite'));
}

async function start(db) {
  const app = createApp({ db, runDailyCheck });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function post(base, url, body, cookie) {
  const res = await fetch(base + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: res.headers.get('set-cookie') };
}

function isoNoon(date) {
  return new Date(`${date}T06:00:00Z`); // 11:30 in Asia/Kolkata
}

test('phone normalization to E.164', () => {
  assert.equal(normalizePhone('98765 43210'), '919876543210');
  assert.equal(normalizePhone('+91 98765-43210'), '919876543210');
  assert.equal(normalizePhone('00919876543210'), '919876543210');
  assert.equal(normalizePhone('+1 (555) 123-4567', '1'), '15551234567');
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone(''), null);
});

test('signup respects consent, saves first visit and prevents duplicates', async () => {
  const db = freshDb();
  const srv = await start(db);
  try {
    const r1 = await post(srv.base, '/api/signup', {
      name: 'Asha Rao', phone: '9876543210', birthDate: '1994-08-15', consent: false,
    });
    assert.equal(r1.status, 201);
    assert.equal(r1.data.consent, false);
    assert.equal(r1.data.customer.visit_count, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM message_log').get().n, 0);

    const r2 = await post(srv.base, '/api/signup', {
      name: 'Ravi Kumar', phone: '+919876543211', birthDate: '1990-02-09', consent: true,
    });
    assert.equal(r2.status, 201);
    assert.equal(r2.data.welcomeMessage.status, 'sent');
    assert.equal(r2.data.welcomeMessage.simulated, true);
    const welcome = db.prepare("SELECT * FROM message_log WHERE template_key = 'welcome'").all();
    assert.equal(welcome.length, 1);
    assert.equal(welcome[0].dedupe_key, `welcome:${r2.data.customer.id}`);

    const dup = await post(srv.base, '/api/signup', {
      name: 'Ravi', phone: '9876543211', birthDate: '1990-02-09', consent: true,
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'ALREADY_REGISTERED');
  } finally {
    await srv.close();
  }
});

test('returning check-in counts one visit per day and updates stats', async () => {
  const db = freshDb();
  const srv = await start(db);
  try {
    await post(srv.base, '/api/signup', { name: 'Asha', phone: '9876543210', birthDate: '1994-08-15', consent: false });
    const today = shopDate(new Date());
    const yesterday = addDaysIso(today, -1);
    // Sign-up already logged today's visit; remove it to simulate a returning visit later.
    db.prepare('DELETE FROM visits WHERE customer_id = 1 AND visit_date = ?').run(today);
    db.prepare('INSERT INTO visits (customer_id, visit_date, created_at) VALUES (?, ?, ?)').run(1, yesterday, nowIso());

    const first = await post(srv.base, '/api/checkin', { phone: '98 765 43210' });
    assert.equal(first.status, 200);
    assert.equal(first.data.status, 'checked_in');
    assert.equal(first.data.customer.visit_count, 2);

    const again = await post(srv.base, '/api/checkin', { phone: '+919876543210' });
    assert.equal(again.data.status, 'already_today');
    assert.equal(again.data.customer.visit_count, 2);

    const unknown = await post(srv.base, '/api/checkin', { phone: '9000000000' });
    assert.equal(unknown.status, 404);

    const stats = getStats(db);
    assert.equal(stats.today.visits, 1);
    assert.equal(stats.today.newCustomers, 0);
    assert.equal(stats.today.returningCustomers, 1);
    assert.equal(stats.total.visits, 2);
    assert.equal(stats.total.newCustomers, 1);
    assert.equal(stats.total.returningCustomers, 1);
  } finally {
    await srv.close();
  }
});

test('owner dashboard auth, stats, filters, settings and Excel export', async () => {
  const db = freshDb();
  const srv = await start(db);
  try {
    const today = shopDate(new Date());
    const old = addDaysIso(today, -15);
    const id1 = db.prepare('INSERT INTO customers (name, phone, birth_date, consent, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run('Inactive One', '919876543010', '1990-05-05', 0, nowIso(), nowIso()).lastInsertRowid;
    db.prepare('INSERT INTO visits (customer_id, visit_date, created_at) VALUES (?,?,?)').run(id1, old, nowIso());
    const birthdaySoon = addDaysIso(today, 3).slice(5);
    const id2 = db.prepare('INSERT INTO customers (name, phone, birth_date, consent, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run('Birthday Soon', '919876543011', `1992-${birthdaySoon}`, 1, nowIso(), nowIso()).lastInsertRowid;
    db.prepare('INSERT INTO visits (customer_id, visit_date, created_at) VALUES (?,?,?)').run(id2, today, nowIso());

    assert.equal((await fetch(srv.base + '/api/admin/overview')).status, 401);
    const bad = await post(srv.base, '/api/admin/login', { password: 'nope' });
    assert.equal(bad.status, 401);
    const login = await post(srv.base, '/api/admin/login', { password: 'correct-horse-battery' });
    assert.equal(login.status, 200);
    const cookie = login.cookie.split(';')[0];

    const overview = await (await fetch(srv.base + '/api/admin/overview', { headers: { Cookie: cookie } })).json();
    assert.equal(overview.today.visits, 1);
    assert.equal(overview.customers.total, 2);
    assert.equal(overview.customers.inactive, 1);
    assert.equal(overview.customers.upcoming_birthdays, 1);

    const inactive = await (await fetch(srv.base + '/api/admin/customers?filter=inactive', { headers: { Cookie: cookie } })).json();
    assert.equal(inactive.customers.length, 1);
    assert.equal(inactive.customers[0].name, 'Inactive One');

    const bdays = await (await fetch(srv.base + '/api/admin/customers?filter=birthdays', { headers: { Cookie: cookie } })).json();
    assert.equal(bdays.customers.length, 1);
    assert.equal(bdays.customers[0].name, 'Birthday Soon');

    const searched = await (await fetch(srv.base + '/api/admin/customers?search=9876543010', { headers: { Cookie: cookie } })).json();
    assert.equal(searched.customers.length, 1);

    const xlsxRes = await fetch(srv.base + '/api/admin/customers/export?filter=inactive', { headers: { Cookie: cookie } });
    assert.equal(xlsxRes.status, 200);
    assert.match(xlsxRes.headers.get('content-type'), /spreadsheetml/);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBuf.readUInt32LE(0), 0x04034b50); // ZIP signature
    assert.ok(xlsxBuf.includes(Buffer.from('Inactive One')));

    const update = await fetch(srv.base + '/api/admin/settings', {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bakery_name: 'Butter & Crumb', inactive_days_1: '7' }),
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).settings.bakery_name, 'Butter & Crumb');

    const invalid = await fetch(srv.base + '/api/admin/settings', {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ inactive_days_1: '0' }),
    });
    assert.equal(invalid.status, 400);

    const optout = await post(srv.base, `/api/admin/customers/${id2}/optout`, { optedOut: true }, cookie);
    assert.equal(optout.status, 200);
    assert.equal(optout.data.opted_out, true);
    assert.equal(listCustomers(db, { filter: 'stopped' }).length, 1);

    const del = await fetch(srv.base + `/api/admin/customers/${id1}`, {
      method: 'DELETE', headers: { Cookie: cookie },
    });
    assert.equal(del.status, 200);
    assert.equal(getStats(db).customers.total, 1);
  } finally {
    await srv.close();
  }
});

test('daily check: birthday, 10/20-day inactive, dedupe, visit reset, consent and STOP', async () => {
  const db = freshDb();
  const today = shopDate(new Date());
  const ten = addDaysIso(today, -10);
  const twenty = addDaysIso(today, -20);
  const ts = nowIso();
  const addCustomer = (name, phone, birthDate, consent, lastVisit) => {
    const id = db.prepare('INSERT INTO customers (name, phone, birth_date, consent, consent_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(name, phone, birthDate, consent, consent ? ts : null, ts, ts).lastInsertRowid;
    if (lastVisit) db.prepare('INSERT INTO visits (customer_id, visit_date, created_at) VALUES (?,?,?)').run(id, lastVisit, ts);
    return id;
  };

  const bday = addCustomer('Birthday Kid', '919876543101', `1995-${today.slice(5)}`, 1, today);
  const inactive10 = addCustomer('Ten Days', '919876543102', '1995-06-01', 1, ten);
  const inactive20 = addCustomer('Twenty Days', '919876543103', '1995-06-01', 1, twenty);
  const noConsent = addCustomer('No Consent', '919876543104', `1995-${today.slice(5)}`, 0, twenty);
  const stopped = addCustomer('Stopped', '919876543105', '1995-06-01', 1, twenty);
  db.prepare('UPDATE customers SET opted_out_at = ? WHERE id = ?').run(ts, stopped);

  // Campaign builder checks
  updateSettings(db, { inactive_days_1: '10', inactive_days_2: '20' });
  const rows = listCustomers(db);
  const find = (id) => rows.find((r) => r.id === id);

  assert.equal(buildCampaigns(db, find(bday), getSettings(db), today)[0].templateKey, 'birthday');
  assert.equal(buildCampaigns(db, find(inactive10), getSettings(db), today)[0].templateKey, 'inactive_10');
  assert.equal(buildCampaigns(db, find(inactive20), getSettings(db), today)[0].templateKey, 'inactive_20');
  assert.equal(buildCampaigns(db, find(noConsent), getSettings(db), today)[0].templateKey, 'birthday'); // builder doesn't check consent; sendTemplate does

  const first = await runDailyCheck({ db, now: isoNoon(today) });
  assert.equal(first.sent, 3); // birthday + inactive10 + inactive20
  assert.equal(first.skipped, 0);

  const second = await runDailyCheck({ db, now: isoNoon(today) });
  assert.equal(second.sent, 0);
  assert.equal(second.skipped, 3);

  const sentKeys = db.prepare('SELECT dedupe_key, template_key FROM message_log ORDER BY id').all().map((r) => r.dedupe_key);
  assert.ok(sentKeys.includes(`birthday:${bday}:${today.slice(0, 4)}`));
  assert.ok(sentKeys.includes(`inactive10:${inactive10}:${ten}`));
  assert.ok(sentKeys.includes(`inactive20:${inactive20}:${twenty}`));

  // Returning customer resets the inactive period
  db.prepare('INSERT INTO visits (customer_id, visit_date, created_at) VALUES (?,?,?)').run(inactive10, today, ts);
  const future = addDaysIso(today, 10);
  const third = await runDailyCheck({ db, now: isoNoon(future) });
  assert.ok(third.sent >= 1);
  assert.ok(db.prepare('SELECT * FROM message_log WHERE dedupe_key = ?').get(`inactive10:${inactive10}:${today}`));
});

test('webhook signature, delivery statuses and inbound STOP', async () => {
  const db = freshDb();
  const body = '{"object":"whatsapp_business_account"}';
  assert.equal(verifySignature(body, 'sha256=' + crypto.createHmac('sha256', config.WHATSAPP_APP_SECRET).update(body).digest('hex')), true);
  assert.equal(verifySignature(body, 'sha256=deadbeef'), false);
  assert.equal(verifySignature(body, null), false);

  const srv = await start(db);
  try {
    const good = await fetch(srv.base + '/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=12345');
    assert.equal(good.status, 200);
    assert.equal(await good.text(), '12345');
    const bad = await fetch(srv.base + '/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345');
    assert.equal(bad.status, 403);

    const ts = nowIso();
    const id = db.prepare('INSERT INTO customers (name, phone, birth_date, consent, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run('Stopper', '919876543200', '1990-01-01', 1, ts, ts).lastInsertRowid;
    db.prepare(
      `INSERT INTO message_log (customer_id, phone, template_key, template_name, dedupe_key, status, wamid, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`
    ).run(id, '919876543200', 'welcome', 'welcome_message', 'welcome:' + id, 'sent', 'wamid.TEST.1', ts, ts);

    const payload = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            statuses: [{ id: 'wamid.TEST.1', status: 'delivered' }],
            messages: [{ from: '919876543200', type: 'text', text: { body: 'STOP' } }],
          },
        }],
      }],
    });
    const sig = 'sha256=' + crypto.createHmac('sha256', config.WHATSAPP_APP_SECRET).update(payload).digest('hex');
    const postWebhook = () => fetch(srv.base + '/webhook/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig },
      body: payload,
    });
    assert.equal((await postWebhook()).status, 200);
    assert.equal((await postWebhook()).status, 200); // duplicate ignored

    const log = db.prepare('SELECT status FROM message_log WHERE wamid = ?').get('wamid.TEST.1');
    assert.equal(log.status, 'delivered');
    const customer = db.prepare('SELECT consent, opted_out_at FROM customers WHERE id = ?').get(id);
    assert.equal(customer.consent, 0);
    assert.ok(customer.opted_out_at);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM webhook_events').get().n, 1);

    // Direct handler with failed status
    handleWebhookPayload(db, {
      entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'wamid.TEST.1', status: 'failed', error: { code: 131026, message: 'Undeliverable' } }] } }] }],
    });
    assert.equal(db.prepare('SELECT status, error_code FROM message_log WHERE wamid = ?').get('wamid.TEST.1').error_code, '131026');

    const cron = await fetch(srv.base + '/api/cron/daily', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'wrong' },
    });
    assert.equal(cron.status, 401);
    const cronOk = await fetch(srv.base + '/api/cron/daily', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'test-cron-secret' },
    });
    assert.equal(cronOk.status, 200);
  } finally {
    await srv.close();
  }
});

test('xlsx writer generates a valid ZIP workbook', () => {
  const buf = createXlsx(['Name', 'Visits'], [['A & B', 3]], { sheetName: 'Customers' });
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const text = buf.toString('utf8');
  assert.ok(text.includes('A &amp; B'));
  assert.ok(text.includes('<autoFilter ref="A1:B2"/>'));
});
