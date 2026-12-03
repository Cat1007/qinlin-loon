#!/usr/bin/env node
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
const plugin = fs.readFileSync(path.join(ROOT, 'plugin/qinlin-door.lpx'), 'utf8');
const host = plugin.match(/^DOMAIN,([^,]+),DIRECT$/m)[1];
const routes = [...plugin.matchAll(/^http-request (\S+) script-path=([^,]+),/gm)].map(([, pattern, url]) => {
  const filename = path.basename(new URL(url).pathname);
  return { re: new RegExp(pattern), script: new vm.Script(fs.readFileSync(path.join(ROOT, 'scripts/routes', filename), 'utf8'), { filename }) };
});
const store = new Map();
const port = Number(process.env.PORT || 8787);
http.createServer(async (req, res) => {
  const url = 'http://' + host + req.url;
  const route = routes.find(r => r.re.test(url));
  if (!route) { res.writeHead(404); return res.end(); }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const timer = setTimeout(() => { if (!res.writableEnded) { res.writeHead(504); res.end(); } }, 8000);
  const headers = { ...req.headers };
  if (headers.origin === 'http://' + req.headers.host) headers.origin = 'http://' + host;
  try {
    route.script.runInNewContext({
      $request: { url, method: req.method, headers, body: Buffer.concat(chunks).toString('utf8') },
      $argument: { demo: true }, $loon: 'preview (1030)',
      $persistentStore: { read: key => store.get(key), write: (value, key) => { store.set(key, value); return true; } },
      $httpClient: { post: (_, cb) => cb({ error: '预览不连接上游' }, null, '') },
      setTimeout, clearTimeout,
      $done({ response }) {
        clearTimeout(timer);
        if (res.writableEnded) return;
        res.writeHead(response.status, response.headers);
        res.end(response.body);
      }
    }, { timeout: 8000 });
  } catch (err) {
    clearTimeout(timer);
    if (!res.writableEnded) { res.writeHead(500); res.end(err.message); }
  }
}).listen(port, '127.0.0.1', () => console.log('本地演示：http://127.0.0.1:' + port + '/'));
