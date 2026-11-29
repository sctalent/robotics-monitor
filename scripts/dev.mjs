import { createServer } from 'node:http';
import './build.mjs';
import { pathToFileURL } from 'node:url';

const port = Number(process.env.PORT || 8080);
createServer(async (req, res) => {
  try {
    const module = await import(pathToFileURL(process.cwd() + '/dist/server/index.js'));
    const response = await module.default.fetch(new Request('http://localhost:' + port + req.url, { method: req.method }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  } catch (error) {
    console.error(error.message);
    res.writeHead(500).end('Local server error');
  }
}).listen(port, '127.0.0.1', () => console.log('Local URL http://127.0.0.1:' + port));
