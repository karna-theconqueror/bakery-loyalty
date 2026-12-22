'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { config } = require('./config');
const { hashPassword } = require('./auth');

async function readHidden(prompt) {
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          process.stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(1);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

function createPrompter() {
  if (!process.stdin.isTTY) {
    return (async () => {
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      const lines = Buffer.concat(chunks).toString('utf8').split(/\r?\n/).map((s) => s.trim());
      let index = 0;
      return {
        ask: async (prompt, fallback = '') => {
          process.stdout.write(`${prompt} [${fallback}]: `);
          const line = lines[index++] ?? '';
          return line || fallback;
        },
        askPassword: async (prompt) => lines[index++] ?? '',
        close: () => {},
      };
    })();
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return Promise.resolve({
    ask: (prompt, fallback = '') => rl.question(`${prompt} [${fallback}]: `).then((v) => v.trim() || fallback),
    askPassword: async (prompt) => {
      rl.pause();
      const value = await readHidden(prompt);
      rl.resume();
      return value;
    },
    close: () => rl.close(),
  });
}

function readEnv() {
  const envPath = path.join(config.ROOT, '.env');
  const lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
  const values = {};
  for (const line of lines) {
    const eq = line.indexOf('=');
    if (eq > 0 && !line.trim().startsWith('#')) values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return { envPath, lines, values };
}

function setEnv(lines, key, value) {
  const idx = lines.findIndex((line) => line.trim().startsWith(`${key}=`));
  const newLine = `${key}=${value}`;
  if (idx === -1) lines.push(newLine);
  else lines[idx] = newLine;
}

async function main() {
  const { envPath, lines, values } = readEnv();
  const prompt = await createPrompter();
  console.log('Bakery loyalty setup — creates .env with secure secrets.');

  const publicUrl = (await prompt.ask('Public URL for the QR code', values.PUBLIC_BASE_URL || `http://localhost:${config.PORT}`)).replace(/\/+$/, '');
  const country = (await prompt.ask('Default country code, digits only', values.DEFAULT_COUNTRY_CODE || '91')).replace(/\D/g, '');
  const timezone = await prompt.ask('Shop time zone', values.SHOP_TIMEZONE || 'Asia/Kolkata');

  let password = null;
  if (values.OWNER_PASSWORD_HASH) {
    const keep = await prompt.askPassword('Owner password already set. Leave blank to keep it, or enter a new one: ');
    password = keep.trim() || null;
  } else {
    do {
      password = (await prompt.askPassword('Choose an owner dashboard password (min 8 characters): ')).trim();
      if (password.length < 8) console.log('Please use at least 8 characters.');
    } while (password.length < 8);
  }
  prompt.close();

  const generated = {
    PUBLIC_BASE_URL: publicUrl,
    DEFAULT_COUNTRY_CODE: country,
    SHOP_TIMEZONE: timezone,
    SESSION_SECRET: values.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    CRON_SECRET: values.CRON_SECRET || crypto.randomBytes(18).toString('hex'),
    WHATSAPP_VERIFY_TOKEN: values.WHATSAPP_VERIFY_TOKEN || crypto.randomBytes(16).toString('hex'),
  };
  if (password) {
    generated.OWNER_PASSWORD_HASH = hashPassword(password);
    const idx = lines.findIndex((line) => line.trim().startsWith('OWNER_PASSWORD='));
    if (idx !== -1) lines.splice(idx, 1);
  }

  for (const [key, value] of Object.entries(generated)) setEnv(lines, key, value);
  fs.writeFileSync(envPath, lines.join('\n').replace(/\n+$/, '\n') + '\n', { mode: 0o600 });
  console.log(`\nSaved ${envPath}`);
  console.log('Next: add your Meta WhatsApp Cloud API credentials to .env (see README.md).');
  console.log('Cron endpoint secret: ' + generated.CRON_SECRET);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
