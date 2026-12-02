#!/usr/bin/env node
/*
 * 本地预览服务器：在没有 iPhone / Loon 的情况下，用 Node 模拟 Loon 的本地接管。
 * 它直接加载构建产物 .qinlin-primitive.debug.js —— 和插件里跑的是同一份代码、同一套协议，
 * 所以这里看到的界面、请求、状态流转，就是手机上会看到的。
 *
 *   node preview/server.js            # http://127.0.0.1:8787
 *   .../open?doorId=1000001&communityId=1234
 *
 * 把 http://door.local 指到本机（可选）：
 *   sudo sh -c 'echo "127.0.0.1 door.local" >> /etc/hosts'
 * 然后用 http://door.local:8787 打开，体验最接近真机。
 */
'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var CODE = fs.readFileSync(path.join(ROOT, '.qinlin-primitive.debug.js'), 'utf8');
var PORT = Number(process.env.PORT || 8787);
var localCache = {};

var G = {
  $persistentStore: {
    read: function (k) { return localCache[k]; },
    write: function (v, k) { localCache[k] = v; return true; }
  },
  $utils: {
    md5: undefined // 由 server 在运行时注入（Node crypto）
  },
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  $loon: 'node-preview'
};

/* 记录脚本发出的请求，便于排查 */
var log = [];
G.$httpClient = {
  post: function (opt, cb) {
    log.push({ t: Date.now(), method: 'POST', url: opt.url, body: opt.body || '' });
    // 预览模式：真实网络请求落到一个会立刻失败的占位，避免真的去敲门
    setImmediate(function () {
      cb({ error: 'preview: outbound blocked' }, { status: 0 }, '');
    });
  }
};

var crypto = require('crypto');
G.$utils = { md5: function (s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); } };

/* 用 vm 跑构建产物，每次请求注入新的 $request / $done */
var vm = require('vm');

function run(script, extra) {
  var ctx = Object.assign({}, G, extra);
  vm.createContext(ctx);
  vm.runInContext(script, ctx, { timeout: 8000 });
}

function handle(req, res) {
  var chunks = [];
  req.on('data', function (c) { chunks.push(c); });
  req.on('end', function () {
    var body = Buffer.concat(chunks).toString('utf8');
    var url = 'http://door.local' + req.url;
    var doneCalled = false;
    var $request = {
      url: url,
      method: req.method,
      headers: req.headers,
      body: body
    };
    function $done(r) {
      if (doneCalled) return;
      doneCalled = true;
      var x = r || {};
      if (!x.response) { res.writeHead(200); return res.end(''); }
      var status = x.response.status || 200;
      var headers = x.response.headers || {};
      var payload = x.response.body === undefined ? '' : x.response.body;
      if (headers['Content-Type'] && /^image\//i.test(headers['Content-Type'])) {
        payload = Buffer.from(payload, 'base64');
      }
      res.writeHead(status, headers);
      res.end(payload);
      console.log(req.method, req.url, '→', status, (body || '').slice(0, 120));
    }
    try {
      run(CODE, { $request: $request, $done: $done, $response: undefined });
      setTimeout(function () {
        if (!doneCalled) { console.warn('!! 脚本 8s 内没有 $done:', req.url); res.writeHead(504); res.end('timeout'); }
      }, 8000);
    } catch (e) {
      console.error('脚本异常：', e);
      if (!doneCalled) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('script error: ' + e.message); }
    }
  });
}

http.createServer(handle).listen(PORT, '127.0.0.1', function () {
  console.log('▸ 预览已启动：http://127.0.0.1:' + PORT + '/');
  console.log('▸ 跑的是 plugin 里同一份脚本（.qinlin-primitive.debug.js）');
  console.log('▸ 开门示例：curl -X POST -d \'{"doorId":"1000001","communityId":"1234"}\' http://127.0.0.1:' + PORT + '/api/open');
});
