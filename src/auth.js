'use strict';

const crypto = require('node:crypto');
const { config } = require('./config');

const COOKIE_NAME = 'bakery_sid';
const SESSION_MS = 12 * 60 * 60 * 1000;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expected] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

let fallbackHash = null;
function checkOwnerPassword(password) {
  if (config.OWNER_PASSWORD_HASH) {
    return verifyPassword(password, config.OWNER_PASSWORD_HASH);
  }
  if (config.OWNER_PASSWORD) {
    // Derived once per process from the persisted session secret as salt.
    if (!fallbackHash) fallbackHash = hashPassword(config.OWNER_PASSWORD, config.SESSION_SECRET.slice(0, 32));
    return verifyPassword(password, fallbackHash);
  }
  return false;
}

function hasOwnerPassword() {
  return Boolean(config.OWNER_PASSWORD_HASH || config.OWNER_PASSWORD);
}

function signSession(expiresAt) {
  const payload = `bakery-owner:${expiresAt}`;
  const sig = crypto.createHmac('sha256', config.SESSION_SECRET).update(payload).digest('base64url');
  return `${expiresAt}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const expiresAt = Number(parts[0]);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;
  const expected = signSession(expiresAt);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(value);
  }
  return out;
}

function setSessionCookie(res) {
  const value = signSession(Date.now() + SESSION_MS);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_MS / 1000)}`,
  ];
  if (config.COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (config.COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isAuthenticated(req) {
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[COOKIE_NAME]);
}

function requireOwner(req, res, next) {
  if (isAuthenticated(req)) return next();
  if (req.originalUrl.split('?')[0].startsWith('/api/')) {
    return res.status(401).json({ error: 'Please sign in again.' });
  }
  return res.redirect('/admin');
}

// Simple in-memory rate limiter for login and public form endpoints.
function rateLimit({ windowMs = 15 * 60 * 1000, max = 10, keyPrefix = 'rl' } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 2000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    if (bucket.count > max) {
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    }
    next();
  };
}

function csrfGuard(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  // Bodyless DELETE requests are allowed without a JSON Content-Type.
  const hasBody = req.headers['content-length'] !== undefined || req.headers['transfer-encoding'] !== undefined;
  if ((req.method !== 'DELETE' || hasBody) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Expected JSON request.' });
  }
  const origin = req.headers.origin;
  if (origin) {
    let allowed = false;
    for (const base of [config.PUBLIC_BASE_URL, `http://${req.headers.host}`, `https://${req.headers.host}`]) {
      try {
        if (new URL(base).origin === origin) {
          allowed = true;
          break;
        }
      } catch { /* ignore */ }
    }
    if (!allowed) return res.status(403).json({ error: 'Invalid request origin.' });
  }
  next();
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  checkOwnerPassword,
  hasOwnerPassword,
  setSessionCookie,
  clearSessionCookie,
  isAuthenticated,
  requireOwner,
  rateLimit,
  csrfGuard,
};
