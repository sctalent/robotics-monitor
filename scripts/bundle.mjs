// Bundle the shared server scope and its SCALE codecs for Node and the static site.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readdir, readFile } from 'node:fs/promises';

export const SERVER_FILES = [
  'public/lib/subnets.js', 'public/lib/roles.js', 'public/lib/github.js',
  'src/core.js', 'src/chain.js', 'src/finney-live.js',
  'src/subnets/cadmind.js', 'src/subnets/nepher.js', 'src/subnets/attune.js', 'src/subnets/openroboto.js', 'src/subnets/thor.js',
  'src/subnets/swarm.js', 'src/subnets/unidroid.js', 'src/subnets/carbon.js', 'src/subnets/apex.js',
  'src/overview.js', 'src/details.js', 'src/history.js', 'src/routes.js',
];

const root = new URL('../', import.meta.url);

export async function serverSource() {
  const parts = await Promise.all(SERVER_FILES.map(async file => '// ---- ' + file + '\n' + await readFile(new URL(file, root), 'utf8')));
  const result = await build({ stdin: { contents: parts.join('\n'), resolveDir: fileURLToPath(root) },
    bundle: true, format: 'esm', target: 'es2022', write: false });
  return result.outputFiles[0].text;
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
