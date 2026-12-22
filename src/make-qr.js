'use strict';

const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');
const { config } = require('./config');

async function main() {
  const url = (process.argv[2] || config.PUBLIC_BASE_URL).replace(/\/+$/, '');
  const target = path.join(config.DATA_DIR, 'qr-counter.png');
  await QRCode.toFile(target, url, {
    type: 'png',
    width: 1200,
    margin: 3,
    errorCorrectionLevel: 'M',
    color: { dark: '#3B2418', light: '#FFFFFF' },
  });
  console.log(`QR code for ${url} saved to ${target}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
