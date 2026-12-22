'use strict';

const { config } = require('./config');

/**
 * Normalise an entered phone number to E.164 (digits only, no leading '+').
 * Accepts local numbers (using DEFAULT_COUNTRY_CODE), 00-prefixed international
 * numbers, and full international numbers with '+'.
 */
function normalizePhone(input, defaultCountryCode = config.DEFAULT_COUNTRY_CODE) {
  if (typeof input !== 'string') return null;
  let raw = input.trim().replace(/[\s().-]/g, '');
  if (!raw) return null;

  let digits;
  if (raw.startsWith('+')) {
    digits = raw.slice(1).replace(/\D/g, '');
  } else if (raw.startsWith('00')) {
    digits = raw.slice(2).replace(/\D/g, '');
  } else {
    digits = raw.replace(/\D/g, '');
    if (digits.length === 10 && defaultCountryCode) {
      digits = defaultCountryCode + digits;
    }
  }

  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return digits;
}

function formatPhone(phone) {
  if (!phone) return '';
  return `+${String(phone).replace(/^\+/, '')}`;
}

function maskPhone(phone) {
  if (!phone) return '';
  const s = String(phone);
  if (s.length <= 6) return '***';
  return `${s.slice(0, 2)}••••${s.slice(-4)}`;
}

module.exports = { normalizePhone, formatPhone, maskPhone };
