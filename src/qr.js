'use strict';

const QRCode = require('qrcode');

async function generateQr(url) {
  const [svg, png] = await Promise.all([
    QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 640, color: { dark: '#3B2418', light: '#FFFFFF' } }),
    QRCode.toDataURL(url, { type: 'image/png', errorCorrectionLevel: 'M', margin: 2, width: 1024, color: { dark: '#3B2418', light: '#FFFFFF' } }),
  ]);
  return { svg, png };
}

module.exports = { generateQr };
