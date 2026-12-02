#!/usr/bin/env node
/*
 * 构建：把 core / api / 前端页面 / 图标 / SW 合成一份 __QINLIN_PRIMITIVE__.js，
 * 再把这份脚本内联进 .plugin，得到「单文件、自包含」的 Loon 插件。
 *
 *   node build.js                  # 用 config.local.json 里的密钥（若有）
 *   node build.js --demo           # 强制演示模式，不注入任何密钥
 *   node build.js --base http://x  # 改虚拟域名（默认 http://door.test）
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var ROOT = __dirname;
var DEMO = process.argv.indexOf('--demo') >= 0;
var BASE = 'http://door.test';
var bi = process.argv.indexOf('--base');
if (bi >= 0 && process.argv[bi + 1]) BASE = process.argv[bi + 1].replace(/\/+$/, '');
var HOST = BASE.replace(/^https?:\/\//, '');
/* 默认不改名：www.google.com/generate_204 是 RFC 定义的 204 探测地址，系统本身一定会去解析它，
   所以能保证请求进 TUN。插件用 [URL Rewrite] 把它的 generate_204 改成本地，再用 Rewrite 吐页面。 */
var LOCAL = 'qinlin' + '.' + HOST;      /* 本地虚拟域名，仅作 Host 映射占位 */

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

var cfg = {};
try { cfg = JSON.parse(read('config.local.json')); } catch (e) { cfg = {}; }
if (DEMO) cfg = {};

var APP_ID = cfg.appId || 'ql';
var appSecret = cfg.appSecret || '';
var aesKey = cfg.aesKey || '';
if (!/^[0-9a-fA-F]{32}$/.test(aesKey)) aesKey = '';
if (!/^[A-Za-z0-9_-]{8,80}$/.test(appSecret)) appSecret = '';  // appsecret 不是 hex

var css = read('src/app.css');
var js = read('src/app.js');
var sw = read('src/sw.js');
var tplHtml = read('src/index.template.html');
var iconB64 = fs.readFileSync(path.join(ROOT, 'assets/icon-180.png')).toString('base64');
var iconData = 'data:image/png;base64,' + iconB64;

var title = cfg.title || '亲邻开门';
var shell = tplHtml
  .replace('__STYLE__', css)
  .replace('__APP__', js)
  .replace(/__ICON_180__/g, iconData)
  .replace(/亲邻开门/g, title)
  .replace('__MANIFEST__', '/manifest.webmanifest');

var manifest = {
  name: title,
  short_name: title.slice(0, 8),
  lang: 'zh-CN',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#070F18',
  theme_color: '#070F18',
  icons: [{ src: '/icon-180.png', sizes: '180x180', type: 'image/png', purpose: 'any' }]
};

var template = {
  shell: shell,
  icon: iconData,
  manifest: manifest,
  sw: sw
};

/* ---------- 组装单文件脚本 ---------- */
function coreRequire(code) {
  return code.replace(/^var core = require\('\.\/qinlin-core\.js'\);\s*$/m, 'var core = require("core");');
}

var EXPORT_RE = /module\.exports\s*=\s*\{[\s\S]*\};\s*$/m;
var coreRaw = read('scripts/qinlin-core.js');
var coreSrc = coreRaw.replace(EXPORT_RE, '');
var exportStart = coreSrc.length;
// 把 core 的导出对象原样带出来：var __CORE__ = module.exports 由构建时展开为字面量
var exportIdx = coreRaw.search(EXPORT_RE);
var coreExports = coreRaw.slice(coreRaw.indexOf('{', exportIdx)).trim();
if (coreExports.slice(-1) === ';') coreExports = coreExports.slice(0, -1);
if (coreExports.slice(-1) !== '}') throw new Error('core exports 解析失败');
var apiSrc = coreRequire(read('scripts/qinlin-api.js'))
  .replace('var core = require("core");', 'var core = __CORE__;');

// 注入常量
apiSrc = apiSrc
  .replace("var AES_KEY = '';", 'var AES_KEY = ' + JSON.stringify(aesKey) + ';')
  .replace("var APP_SECRET = '';", 'var APP_SECRET = ' + JSON.stringify(appSecret) + ';')
  .replace("var APP_ID = 'ql';", 'var APP_ID = ' + JSON.stringify(APP_ID) + ';');

coreSrc = coreSrc.replace('var TEMPLATE = null;', 'var TEMPLATE = ' + JSON.stringify(template) + ';');

var hostRe = '';   // 构建时拼好的 URL 正则（Rewrite 条件用）
var rewriteHome = 'request if ${url} ~= /^https?:\\/\\/' + HOST.replace(/\./g, '\\.') +
  '(\\/|:|$)/i then response.body.mock("html", `' + shell + '`, 200)';

var script =
  '/*\n * 亲邻开门 · 单文件引擎（build.js 生成，勿手改）\n' +
  ' * 生成时间：' + new Date().toISOString() + '\n' +
  ' * 模式：' + (aesKey && appSecret ? 'live（已注入协议常量）' : 'partial（缺 AES/短信密钥，仅演示可用）') + '\n' +
  ' */\n' +
  'var module = { exports: {} };\n' +
  coreSrc + '\n' +
  'module.exports = ' + coreExports + ';\n' +
  'var __CORE__ = module.exports;\n' +
  'module = { exports: {} };\n' +
  apiSrc + '\n' +
  'var api = module.exports;\n' +
  '\n' +
  'var BOT = new RegExp("^https?:\\\\/\\\\/" + ' + JSON.stringify(HOST.replace(/\\./g, '\\\\.')) + ' + "(\\\\/|:|$)", "i");\n' +
  '\n' +
  '/* 一个脚本挂三种时机：本地域名 → 页面/接口；带 $response → 抓会话；其余 → cron */\n' +
  'if (typeof $request !== "undefined" && $request && $request.url && BOT.test(String($request.url))) {\n' +
  '  if (String($request.url).indexOf("/api/") >= 0) { api.routeApi($request); } else { api.serveStatic($request); }\n' +
  '} else if (typeof $response !== "undefined" && $response) {\n' +
  '  api.sniffHandler();\n' +
  '} else {\n' +
  '  api.cronHandler();\n' +
  '}'


var DEBUG_OUT = path.join(ROOT, '.qinlin-primitive.debug.js');
fs.writeFileSync(DEBUG_OUT, script);

/* ---------- 插件 ---------- */
/* ---------- 插件：只做三件事（按 wool_scripts 的成熟写法） ----------
 *   1. host-map 把 door.test 指向本机，请求才会进 TUN；
 *   2. script 拦截 door.test 上的任何请求，直接用 $done({response}) 回页面/接口；
 *   3. 不内联脚本——脚本文件单独发布，Loon 按 URL 拉取。
 * 之前内联 [Script:xxx.js] 的写法在 Loon 里不可靠（会显示为空脚本），全部去掉。
 */
var hostPattern = HOST.replace(/\./g, '\\.');
var localPattern = LOCAL.replace(/\./g, '\\.');
var publicPath = '/generate_204';
var scriptUrl = (process.env.QINLIN_SCRIPT_URL || '').trim();
if (!scriptUrl) {
  var repo = (cfg.scriptRepo || 'https://raw.githubusercontent.com/Cat1007/qinlin-loon/main').replace(/\/+$/, '');
  /* 关键：加版本串，否则 Loon 会一直用本地缓存的旧脚本（改多少次都没用） */
  var stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  scriptUrl = repo + '/scripts/qinlin-primitive.js?v=' + (cfg.scriptVersion || stamp);
}

var plugin = [
  '#!name=' + title,
  '#!desc=本地托管一个开门页面，添加到主屏幕当独立 App；开门请求在 Loon 内签名发出，页面看不到 sessionId。',
  '#!author=LO',
  '#!homepage=https://github.com/Cat1007/qinlin-loon',
  '#!icon=https://raw.githubusercontent.com/Cat1007/qinlin-loon/main/assets/icon-180.png',
  '#!raw-url=https://github.com/Cat1007/qinlin-loon/raw/main/plugin/qinlin-door.lpx',
  '#!tag=门禁, 社区, 工具',
  '#!system=iOS, iPadOS',
  '#!loon_version=3.5.1(983)',
  '#!date=' + (function () {
    var d = new Date();
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
  })(),
  '',
  '[Argument]',
  'demo = switch,' + (aesKey && appSecret ? 'false' : 'true') + ',tag=演示模式,desc=只返回假门，不连接亲邻服务器',
  '',
  '[General]',
  'bypass-tun =',
  'skip-proxy =',
  'real-ip =',
  'dns-server =',
  '',
  '# 兜底：万一某条脚本规则没命中，也让这个域名直连（立刻 RST），不要掉进 final 走代理超时。',
  '[rule]',
  'DOMAIN,' + HOST + ',DIRECT',
  '',
  '[host]',
  HOST + ' = 127.0.0.1',
  '',
  '# 静态与接口拆成三条互斥规则：任一失效不影响另一条，也方便在请求记录里看清命中哪一条。',
  '# 接口是 POST + JSON，只有它需要 requires-body；页面与静态是 GET，不带 body。',
  '[script]',
  'http-request ^https?:\\/\\/' + hostPattern + '\\/api\\/ script-path=' + scriptUrl + ', requires-body=true, timeout=30, tag=' + title + ' 接口',
  'http-request ^https?:\\/\\/' + hostPattern + '\\/(\\?.*)?$ script-path=' + scriptUrl + ', timeout=30, tag=' + title + ' 页面',
  'http-request ^https?:\\/\\/' + hostPattern + '\\/(index\\.html|manifest\\.webmanifest|apple-touch-icon\\.png|icon-180\\.png|favicon\\.ico)(\\?.*)?$ script-path=' + scriptUrl + ', timeout=30, tag=' + title + ' 静态',
  '',
  '# 顺手截官方 App 登录/续期时的新 sessionId（只读响应体，不改任何内容）',
  'http-response ^https?:\\/\\/mobileapi3\\.qinlinkeji\\.com\\/api\\/(app|open|user)\\/ script-path=' + scriptUrl + ', requires-body=true, timeout=30, tag=' + title + ' 抓会话',
  '',
  '# 后台静默续期 + 换网补一次',
  'cron "7 */6 * * *" script-path=' + scriptUrl + ', timeout=60, tag=' + title + ' 后台续期',
  'network-changed script-path=' + scriptUrl + ', timeout=30, tag=' + title + ' 换网补一次',
  '',
  '[mitm]',
  'hostname = mobileapi3.qinlinkeji.com',
  ''
].join('\n');

var finalScript = script.replace(/亲邻开门/g, title);

fs.writeFileSync(path.join(ROOT, '.qinlin-primitive.debug.js'), finalScript);
fs.writeFileSync(path.join(ROOT, 'plugin/qinlin-door.lpx'), plugin.trim() + '\n');
var out = path.join(ROOT, 'plugin/qinlin-door.lpx');

// 本地预览用：把壳单独落一份，方便在浏览器里看效果
fs.writeFileSync(path.join(ROOT, 'preview/index.html'), shell);
fs.writeFileSync(path.join(ROOT, 'preview/manifest.webmanifest'), JSON.stringify(manifest, null, 2));

fs.writeFileSync(path.join(ROOT, 'scripts/qinlin-primitive.js'), finalScript);
var size = fs.statSync(out).size;
console.log('✔ plugin/qinlin-door.lpx   ' + (size / 1024).toFixed(1) + ' KB  （配置只有几十行，脚本外置）');
console.log('✔ scripts/qinlin-primitive.js       （需要一起发布，插件按 URL 拉取）');
console.log('  脚本地址：' + scriptUrl);
console.log('  模式：' + (aesKey && appSecret ? 'live' : 'partial/demo') + '   域名：' + BASE + '   应用名：' + title);

// 自检：在沙箱里把 bundle 跑一遍 /api/state，确保单文件引擎真的能工作
(function selfCheck() {
  var vm = require('vm');
  var crypto = require('crypto');
  var cache = {};
  var ctx = {
    $persistentStore: { read: function (k) { return cache[k]; }, write: function (v, k) { cache[k] = v; return true; } },
    $utils: { md5: function (s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); } },
    console: { log: function () {} },
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    $loon: 'selfcheck',
    $httpClient: { post: function (o, cb) { cb({ error: 'selfcheck' }, null, ''); } },
    $request: { url: 'http://' + HOST + '/api/state', method: 'GET', headers: {}, body: '' },
    $argument: 'demo=true',
    $done: function (r) { ctx.__result = r; }
  };
  vm.createContext(ctx);
  vm.runInContext(finalScript, ctx);
  var r = ctx.__result;
  if (!r || !r.response || r.response.status !== 200) throw new Error('self-check: /api/state 未返回 200');
  var body = JSON.parse(r.response.body);
  if (!body.doors || !body.doors.length) throw new Error('self-check: 演示门缺失');
  console.log('✔ self-check：/api/state 返回 ' + body.doors.length + ' 扇演示门');
})();

// 自检 2：收藏 → 列表排序 → 断网也能读
(function selfCheckFav() {
  var vm = require('vm');
  var crypto = require('crypto');
  var cache = {};
  function run(url, method, body) {
    var ctx = {
      $persistentStore: { read: function (k) { return cache[k]; }, write: function (v, k) { cache[k] = v; return true; } },
      $utils: { md5: function (s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); } },
      console: { log: function () {} },
      setTimeout: setTimeout,
      clearTimeout: clearTimeout,
      $loon: 'selfcheck',
      $httpClient: { post: function (o, cb) { cb({ error: 'selfcheck' }, null, ''); } },
      $request: { url: url, method: method, headers: {}, body: body || '' },
      $argument: 'demo=true',
      $done: function (r) { ctx.__result = r; }
    };
    vm.createContext(ctx);
    vm.runInContext(finalScript, ctx);
    return JSON.parse(ctx.__result.response.body);
  }
  var st0 = run('http://' + HOST + '/api/state', 'GET');
  if (st0.favorites.length !== 0) throw new Error('self-check: 初始收藏应为空');
  var fv = run('http://' + HOST + '/api/fav', 'POST', JSON.stringify({ doorId: '1000003', communityId: '1234', on: true }));
  if (!fv.ok || fv.favorites.length !== 1) throw new Error('self-check: 收藏写入失败');
  var st1 = run('http://' + HOST + '/api/state', 'GET');
  var hit = st1.doors.filter(function (d) { return d.id === '1000003'; })[0];
  if (!hit) throw new Error('self-check: 收藏的门不在列表里');
  var off = run('http://' + HOST + '/api/fav', 'POST', JSON.stringify({ doorId: '1000003', communityId: '1234', on: false }));
  if (off.favorites.length !== 0) throw new Error('self-check: 取消收藏失败');
  console.log('✔ self-check 2：收藏 / 取消收藏 / 状态回读 正常');
})();
