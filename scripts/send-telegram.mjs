// Sends the alerts queued by the Pages build to Telegram. Runs after a successful deploy.
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; without them it only reports what it would send.
import { readFile } from 'node:fs/promises';

const dashboard = (process.env.SN80_PAGES_URL || 'https://sctalent.github.io/openroboto-monitor/') + '#robotics';
let alerts = [];
try { alerts = JSON.parse(await readFile(new URL('../dist/telegram-alerts.json', import.meta.url), 'utf8')); }
catch { console.log('No queued robotics alerts.'); process.exit(0); }
if (!alerts.length) { console.log('No new robotics alerts.'); process.exit(0); }

const token = process.env.TELEGRAM_BOT_TOKEN;
const chat = process.env.TELEGRAM_CHAT_ID;
const lines = alerts.slice(0, 12).map(event =>
  '• ' + (event.netuid ? 'SN' + event.netuid + ' ' : '') + event.subnet + ': ' + event.title + (event.detail ? '\n  ' + event.detail : ''));
if (alerts.length > 12) lines.push('…and ' + (alerts.length - 12) + ' more.');
const text = 'Robotics subnets: ' + alerts.length + (alerts.length === 1 ? ' alert' : ' alerts') + '\n\n' + lines.join('\n') + '\n\n' + dashboard;

if (!token || !chat) {
  console.log('Telegram is not configured. Would send:\n' + text);
  process.exit(0);
}
const response = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) {
  // Report the status only; the response never contains the token, but keep logs minimal.
  console.error('Telegram returned HTTP ' + response.status + '.');
  process.exit(1);
}
console.log('Sent ' + alerts.length + ' robotics alerts to Telegram.');
