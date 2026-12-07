// Concatenates the server modules into one ES module (they share one scope and have no imports).
import { readdir, readFile } from 'node:fs/promises';

export const SERVER_FILES = [
  'public/lib/subnets.js', 'public/lib/github.js',
  'src/core.js', 'src/chain.js',
  'src/subnets/cadmind.js', 'src/subnets/nepher.js', 'src/subnets/attune.js', 'src/subnets/openroboto.js', 'src/subnets/thor.js',
  'src/subnets/swarm.js', 'src/subnets/unidroid.js', 'src/subnets/carbon.js',
  'src/overview.js', 'src/details.js', 'src/routes.js',
];

const root = new URL('../', import.meta.url);

export async function serverSource() {
  const parts = await Promise.all(SERVER_FILES.map(async file => '// ---- ' + file + '\n' + await readFile(new URL(file, root), 'utf8')));
  return parts.join('\n');
}

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', json: 'application/json' };

export async function publicAssets() {
  const assets = {};
  async function walk(dir) {
    for (const entry of await readdir(new URL(dir, root), { withFileTypes: true })) {
      const path = dir + entry.name;
      if (entry.isDirectory()) await walk(path + '/');
      else {
        const type = TYPES[entry.name.split('.').at(-1)] || 'application/octet-stream';
        assets['/' + path.slice('public/'.length)] = { type: type + '; charset=utf-8', body: await readFile(new URL(path, root), 'utf8') };
      }
    }
  }
  await walk('public/');
  return assets;
}
