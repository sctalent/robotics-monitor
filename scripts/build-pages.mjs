import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import './build.mjs';
import { recordRoboticsEvents } from './robotics-events.mjs';

const { default: worker } = await import('../dist/server/index.js');

const publicDir = new URL('../public/', import.meta.url);
const output = new URL('../dist/pages/', import.meta.url);
const destination = new URL('api-data/', output);
await mkdir(destination, { recursive: true });
await cp(publicDir, output, { recursive: true });

const index = await readFile(new URL('index.html', output), 'utf8');
await writeFile(new URL('index.html', output), index.replace('<html lang="en">', '<html lang="en" data-static-host>'));
await writeFile(new URL('.nojekyll', output), '');
const shared = await readFile(new URL('github-watch.js', publicDir), 'utf8');
const routes = await readFile(new URL('../worker.js', import.meta.url), 'utf8');
const robotics = await readFile(new URL('../robotics.js', import.meta.url), 'utf8');
await writeFile(new URL('pages-api.js', output), 'const assets = {};\n' + shared + '\n' + robotics + '\n' + routes);

async function snapshot(name) {
  const response = await worker.fetch(new Request('https://build.openroboto-monitor.invalid/api/' + name));
  const data = await response.json();
  if (response.ok && !data.stale) {
    await writeFile(new URL(name + '.json', destination), JSON.stringify(data));
    console.log('Prepared ' + name);
    return;
  }
  const published = process.env.SN80_PAGES_URL;
  const fallback = published && await fetch(new URL('./api-data/' + name + '.json', published), {
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (fallback?.ok) {
    const previous = await fallback.json();
    await writeFile(new URL(name + '.json', destination), JSON.stringify({
      ...previous, stale: true, warning: data.error || data.warning || 'Source delayed.',
    }));
    console.log('Preserved previous ' + name + ' snapshot');
    return;
  }
  console.warn('Snapshot temporarily unavailable: ' + name);
}

await Promise.all(['github-watch', 'weights', 'robotics'].map(snapshot));
await recordRoboticsEvents({ output: destination, published: process.env.SN80_PAGES_URL, state: process.env.ROBOTICS_STATE_FILE });
