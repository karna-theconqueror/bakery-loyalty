'use strict';

const { config } = require('./config');
const { nowIso, shopDate, addDaysIso, daysBetween, isValidIsoDate } = require('./db');
const { normalizePhone } = require('./phone');
const { getSettings } = require('./settings');

function visitInsert(db, customerId, visitDate) {
  const info = db
    .prepare('INSERT OR IGNORE INTO visits (customer_id, visit_date, created_at) VALUES (?, ?, ?)')
    .run(customerId, visitDate, nowIso());
  return info.changes > 0;
}

function getCustomerByPhone(db, phone) {
  return db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone) || null;
}

function getCustomerById(db, id) {
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(id) || null;
}

function getVisitSummary(db, customerId) {
  const row = db
    .prepare('SELECT COUNT(*) AS visit_count, MIN(visit_date) AS first_visit, MAX(visit_date) AS last_visit FROM visits WHERE customer_id = ?')
    .get(customerId);
  return {
    visit_count: row?.visit_count || 0,
    first_visit: row?.first_visit || null,
    last_visit: row?.last_visit || null,
  };
}

function signupCustomer(db, input, { today = shopDate(new Date()), now = nowIso() } = {}) {
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  const phone = normalizePhone(input.phone);
  const birthDate = typeof input.birthDate === 'string' ? input.birthDate.trim() : '';
  const consent = input.consent === true || input.consent === 'true' || input.consent === 1;

  if (name.length < 2 || name.length > 80) {
    return { status: 'invalid', error: 'Please enter your name (2–80 characters).' };
  }
  if (!phone) {
    return { status: 'invalid', error: 'Please enter a valid WhatsApp number.' };
  }
  if (!isValidIsoDate(birthDate)) {
    return { status: 'invalid', error: 'Please enter a valid birth date.' };
  }
  const birthYear = Number(birthDate.slice(0, 4));
  if (birthYear < 1900 || birthDate > today) {
    return { status: 'invalid', error: 'Please enter a valid birth date (not in the future).' };
  }

  const existing = getCustomerByPhone(db, phone);
  if (existing) {
    const summary = getVisitSummary(db, existing.id);
    return {
      status: 'already_registered',
      error: 'This number is already registered. Switch to "Returning customer" to check in.',
      customer: { ...existing, ...summary },
    };
  }

  let customer;
  db.exec('BEGIN');
  try {
    const info = db
      .prepare(
        `INSERT INTO customers (name, phone, birth_date, consent, consent_at, opted_out_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
      )
      .run(name, phone, birthDate, consent ? 1 : 0, consent ? now : null, now, now);
    customer = getCustomerById(db, Number(info.lastInsertRowid));
    visitInsert(db, customer.id, today);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    status: 'created',
    customer: { ...customer, ...getVisitSummary(db, customer.id) },
    visitRecorded: true,
    consent,
  };
}

function checkInCustomer(db, input, { today = shopDate(new Date()) } = {}) {
  const phone = normalizePhone(input.phone);
  if (!phone) {
    return { status: 'invalid', error: 'Please enter a valid WhatsApp number.' };
  }
  const customer = getCustomerByPhone(db, phone);
  if (!customer) {
    return { status: 'not_found', error: 'We could not find that number. Please sign up first.' };
  }
  const created = visitInsert(db, customer.id, today);
  const summary = getVisitSummary(db, customer.id);
  return {
    status: created ? 'checked_in' : 'already_today',
    customer: { ...customer, ...summary },
    visitRecorded: created,
  };
}

function periodVisits(db, fromDate, toDate) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS visits,
              COALESCE(SUM(CASE WHEN v.visit_date = f.first_date THEN 1 ELSE 0 END), 0) AS new_visits,
              COALESCE(SUM(CASE WHEN v.visit_date > f.first_date THEN 1 ELSE 0 END), 0) AS returning_visits
       FROM visits v
       JOIN (SELECT customer_id, MIN(visit_date) AS first_date FROM visits GROUP BY customer_id) f
         ON f.customer_id = v.customer_id
       WHERE v.visit_date >= ? AND v.visit_date <= ?`
    )
    .get(fromDate, toDate);
  return {
    visits: row.visits,
    newCustomers: row.new_visits,
    returningCustomers: row.returning_visits,
  };
}

function daysUntilBirthday(birthDate, today) {
  const [, month, day] = birthDate.split('-').map(Number);
  const [y, m, d] = today.split('-').map(Number);
  let next = new Date(Date.UTC(y, month - 1, day));
  const current = new Date(Date.UTC(y, m - 1, d));
  if (next < current) next = new Date(Date.UTC(y + 1, month - 1, day));
  return Math.round((next - current) / 86400000);
}

function decorateCustomers(rows, today, settings) {
  const inactiveDays = Number(settings.inactive_days_1);
  const birthdayWindow = Number(settings.birthday_days_ahead);
  return rows.map((row) => {
    const daysSinceVisit = row.last_visit ? daysBetween(row.last_visit, today) : null;
    const birthdaysIn = daysUntilBirthday(row.birth_date, today);
    const optedOut = Boolean(row.opted_out_at);
    return {
      ...row,
      consent: Boolean(row.consent),
      opted_out: optedOut,
      days_since_visit: daysSinceVisit,
      is_inactive: daysSinceVisit !== null && daysSinceVisit >= inactiveDays,
      upcoming_birthday_in: birthdaysIn,
      has_upcoming_birthday: birthdaysIn <= birthdayWindow,
    };
  });
}

function listCustomers(db, options = {}) {
  const settings = getSettings(db);
  const today = options.today || shopDate(new Date(), settings.shop_timezone);
  const search = String(options.search || '').trim().toLowerCase();
  const filter = String(options.filter || 'all');
  const digits = search.replace(/\D/g, '');

  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.phone, c.birth_date, c.consent, c.consent_at, c.opted_out_at,
              c.created_at, c.updated_at,
              COUNT(v.id) AS visit_count,
              MIN(v.visit_date) AS first_visit,
              MAX(v.visit_date) AS last_visit
       FROM customers c
       LEFT JOIN visits v ON v.customer_id = c.id
       GROUP BY c.id
       ORDER BY c.created_at DESC, c.id DESC`
    )
    .all();

  let customers = decorateCustomers(rows, today, settings);

  if (search) {
    customers = customers.filter(
      (c) =>
        c.name.toLowerCase().includes(search) ||
        c.phone.includes(digits && digits.length >= 3 ? digits : search) ||
        c.birth_date.includes(search)
    );
  }

  if (filter === 'inactive') {
    customers = customers.filter((c) => c.is_inactive);
  } else if (filter === 'birthdays') {
    customers = customers.filter((c) => c.has_upcoming_birthday);
  } else if (filter === 'no_consent') {
    customers = customers.filter((c) => !c.consent && !c.opted_out);
  } else if (filter === 'stopped') {
    customers = customers.filter((c) => c.opted_out);
  }

  return customers;
}

function getStats(db, options = {}) {
  const settings = getSettings(db);
  const today = options.today || shopDate(new Date(), settings.shop_timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const allTime = periodVisits(db, '1900-01-01', '9999-12-31');
  const customers = listCustomers(db, { today });
  const messages = db
    .prepare(
      `SELECT status, COUNT(*) AS count FROM message_log GROUP BY status`
    )
    .all();

  const msgCounts = { sent: 0, delivered: 0, read: 0, failed: 0, queued: 0 };
  for (const row of messages) msgCounts[row.status] = row.count;

  return {
    today: { date: today, ...periodVisits(db, today, today) },
    month: { from: monthStart, to: today, ...periodVisits(db, monthStart, today) },
    total: allTime,
    customers: {
      total: customers.length,
      opted_in: customers.filter((c) => c.consent && !c.opted_out).length,
      stopped: customers.filter((c) => c.opted_out).length,
      inactive: customers.filter((c) => c.is_inactive).length,
      upcoming_birthdays: customers.filter((c) => c.has_upcoming_birthday).length,
    },
    messages: msgCounts,
    settings,
  };
}

function setCustomerOptOut(db, id, optedOut) {
  const customer = getCustomerById(db, id);
  if (!customer) return null;
  const ts = optedOut ? nowIso() : null;
  db.prepare('UPDATE customers SET opted_out_at = ?, consent = ?, updated_at = ? WHERE id = ?').run(
    ts,
    optedOut ? 0 : 1,
    nowIso(),
    id
  );
  return getCustomerById(db, id);
}

function deleteCustomer(db, id) {
  const info = db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  return info.changes > 0;
}

module.exports = {
  signupCustomer,
  checkInCustomer,
  getCustomerByPhone,
  getCustomerById,
  getVisitSummary,
  listCustomers,
  getStats,
  daysUntilBirthday,
  setCustomerOptOut,
  deleteCustomer,
  addDaysIso,
};
