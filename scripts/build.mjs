// Builds the local server bundle (dist/server/index.js) used by the dev server and the Pages build.
import { mkdir, writeFile } from 'node:fs/promises';
import { publicAssets, serverSource } from './bundle.mjs';

const assets = await publicAssets();
await mkdir(new URL('../dist/server/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/server/index.js', import.meta.url),
  'const assets = ' + JSON.stringify(assets) + ';\n' + await serverSource());
