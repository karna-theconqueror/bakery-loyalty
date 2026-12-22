'use strict';

const { config } = require('./config');
const { createApp } = require('./app');
const { startScheduler } = require('./scheduler');
const { runDailyCheck } = require('./whatsapp');

const app = createApp({ runDailyCheck });
app.listen(config.PORT, config.HOST, () => {
  console.log(`Bakery loyalty app listening on http://localhost:${config.PORT}`);
  console.log(`Customer QR URL: ${config.PUBLIC_BASE_URL}`);
  startScheduler();
});
