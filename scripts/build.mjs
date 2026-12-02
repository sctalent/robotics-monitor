import { mkdir, readFile, writeFile } from 'node:fs/promises';

const assets = {};
for (const [name, type] of [
  ['index.html', 'text/html'],
  ['styles.css', 'text/css'],
  ['app.js', 'text/javascript'],
  ['github-watch.js', 'text/javascript'],
  ['sw.js', 'text/javascript'],
]) {
  const path = name === 'index.html' ? '/' : '/' + name;
  assets[path] = { type: type + '; charset=utf-8', body: await readFile(new URL('../public/' + name, import.meta.url), 'utf8') };
}
await mkdir(new URL('../dist/server/', import.meta.url), { recursive: true });
const worker = await readFile(new URL('../worker.js', import.meta.url), 'utf8');
const robotics = await readFile(new URL('../robotics.js', import.meta.url), 'utf8');
await writeFile(new URL('../dist/server/index.js', import.meta.url),
  'const assets = ' + JSON.stringify(assets) + ';\n' + assets['/github-watch.js'].body + '\n' + robotics + '\n' + worker);
