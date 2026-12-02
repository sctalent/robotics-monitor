// Syntax-checks every script and the concatenated server bundle.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { writeFile, mkdir } from 'node:fs/promises';
import { serverSource } from './bundle.mjs';

const root = new URL('../', import.meta.url);
function files(dir) {
  return readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? files(dir + entry.name + '/') : /\.m?js$/.test(entry.name) ? [dir + entry.name] : []);
}
const list = [...files('public/'), ...files('src/'), ...files('scripts/')];
await mkdir(new URL('dist/', root), { recursive: true });
const bundle = new URL('dist/check-bundle.mjs', root);
await writeFile(bundle, 'const assets = {};\n' + await serverSource());
for (const file of [...list.map(item => new URL(item, root).pathname), bundle.pathname]) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}
console.log('Checked ' + (list.length + 1) + ' files.');
