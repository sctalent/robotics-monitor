// Sends the alerts queued by the Pages build to Telegram. Runs after a successful deploy.
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; without them it only reports what it would send.
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const site = process.env.MONITOR_PAGES_URL || 'https://sctalent.github.io/robotics-monitor/';
let alerts = [];
try { alerts = JSON.parse(await readFile(new URL('../dist/telegram-alerts.json', import.meta.url), 'utf8')); }
catch { console.log('No queued alerts.'); process.exit(0); }
if (!alerts.length) { console.log('No new alerts.'); process.exit(0); }

const token = process.env.TELEGRAM_BOT_TOKEN;
const chat = process.env.TELEGRAM_CHAT_ID;
const lines = alerts.slice(0, 12).map(event =>
  '• ' + (event.netuid ? 'SN' + event.netuid + ' ' : '') + event.subnet + ': ' + event.title +
  (event.detail ? '\n  ' + event.detail : '') + (event.url ? '\n  ' + event.url : ''));
if (alerts.length > 12) lines.push('…and ' + (alerts.length - 12) + ' more.');
const text = 'Robotics subnets: ' + alerts.length + (alerts.length === 1 ? ' alert' : ' alerts') + '\n\n' + lines.join('\n') + '\n\n' + site + '#events';

if (!token || !chat) {
  console.log('Telegram is not configured. Would send:\n' + text);
  process.exit(0);
}
function sendMessage() {
  return fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
}

let response;
for (let attempt = 1; attempt <= 2; attempt++) {
  try {
    response = await sendMessage();
    break;
  } catch (error) {
    const cause = error.cause;
    // Retry only before connecting. A timeout after sending can leave delivery uncertain.
    const connectTimeout = cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
      (cause?.code === 'ETIMEDOUT' && cause.syscall === 'connect');
    if (!connectTimeout || attempt === 2) {
      console.error('Telegram request failed: ' + (cause?.code || error.name) + '.');
      process.exit(1);
    }
    console.warn('Telegram connection timed out. Retrying once.');
    await delay(1000);
  }
}
if (!response.ok) {
  console.error('Telegram returned HTTP ' + response.status + '.');
  process.exit(1);
}
console.log('Sent ' + alerts.length + ' alerts to Telegram.');
