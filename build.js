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
/* 默认用 .test（RFC 2606 保留域名，mDNS 不接管，iOS 上不会卡在 .local 解析） */
if (HOST.indexOf('.') < 0) HOST += '.test';

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

var cfg = {};
try { cfg = JSON.parse(read('config.local.json')); } catch (e) { cfg = {}; }
if (DEMO) cfg = {};

var APP_ID = cfg.appId || 'ql';
var appSecret = cfg.appSecret || '';
var aesKey = cfg.aesKey || '';
if (!/^[0-9a-fA-F]{32}$/.test(aesKey)) aesKey = '';
if (!/^[0-9a-fA-F]{16,64}$/.test(appSecret)) appSecret = '';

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
/* ---------- 插件：首页用 Rewrite 兜底，API 走 Script ---------- */
var hostPattern = HOST.replace(/\./g, '\\.');

var plugin = [
  '#!name = ' + title,
  '#!desc = 把官方 App 的开广告、等半天，换成桌面点一下的静默开门。网页界面由 Loon 本地托管（' + BASE + '/），可添加到 iOS 主屏幕当独立 App 用；开门请求在 Loon 内签名发出，页面看不到 sessionId。' + (aesKey && appSecret ? '' : '（当前为演示构建：只返回假门，不会碰真实门锁。）'),
  '#!author = LO',
  '#!homepage = https://github.com/Cat1007/qinlin-loon',
  '#!date = ' + (function () {
    var d = new Date();
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  })(),
  '#!tag = 门禁,社区,工具',
  '#!system = iOS,iPadOS,macOS',
  '#!loon_version = 3.5.1(983)',
  '#!type = normal',
  '',
  '[Argument]',
  'enabled = switch,true,type=boolean,tag=启用插件',
  'demo = switch,' + (aesKey && appSecret ? 'false' : 'true') + ',type=boolean,tag=演示模式,desc=只返回假门，不连接亲邻服务器',
  '',
  '[General]',
  'bypass-tun = 192.168.0.0/16,10.0.0.0/8,172.16.0.0/12,*.local',
  '',
  '# 路由说明（踩过三个坑，别改回去）：',
  '# 1) 不能用 DOMAIN,' + HOST + ',REJECT —— 直接掐连接，Safari 只会转圈，脚本没有机会跑；',
  '# 2) 不要用 .local —— iOS 优先走 mDNS，Loon 可能拿不到这个域名（请求记录里看不到）；',
  '# 3) 首页交给 [Rewrite] 直接吐 HTML，/api/* 交给 [Script]，两条路互不影响。',
  '[Host]',
  HOST + ' = 127.0.0.1',
  '',
  '# Rewrite 在规则匹配之前执行，所以就算这个域名被分流到兜底策略，这里也能先截下来。',
  '# 注意：response.body.mock 属于 response 阶段（Loon 在发上游请求之前就生成响应），因此这里必须是 "response if" 而不是 "request if"。',
  '[Rewrite]',
  'response if ${url} ~= /^https?:\\/\\/' + hostPattern + '\\/(\\?.*)?$/i then response.body.mock("html", `__HOME_HTML__`, 200, false) | response.header.set("Cache-Control", "no-store") | response.header.set("X-Content-Type-Options", "nosniff") | response.header.set("Referrer-Policy", "no-referrer")',
  '',
  '[Script]',
  '# API 与兜底：本地域名下的所有非首页请求（/api/*、/sw.js、/icon）都交给脚本',
  'request if ${url} ~= /^https?:\\/\\/' + HOST.replace(/\./g, '\\.') + '\\//i then script("__QINLIN_PRIMITIVE__") with tag="亲邻开门 · 本地页面"',
  'network-changed then script("__QINLIN_PRIMITIVE__") with tag="亲邻开门 · 保活"',
  'cron "7 */6 * * *" then script("__QINLIN_PRIMITIVE__") with tag="亲邻开门 · 后台续期", timeout=60',
  '# 上面一条是后台静默执行：每 6 小时第 7 分钟续一次会话（滑动过期，访问即延期），顺手刷新门列表',
  'response if ${enabled} == true && ${url} ~= /mobileapi3\\.qinlinkeji\\.com\\/api\\/(app|open|user)\\//i then script("__QINLIN_PRIMITIVE__") with tag="亲邻开门 · 顺手截会话", requires_body=true',
  '',
  '[Mitm]',
  'hostname = ' + HOST + ', mobileapi3.qinlinkeji.com',
  ''
].join('\n');

var pluginDesc = plugin;
var fixed = pluginDesc
  .replace(/__QINLIN_PRIMITIVE__/g, 'qinlin-primitive.js')
  .replace(/__HOME_HTML__/g, function () { return shell.replace(/`/g, '\u0060').replace(/\$\{/g, '\\${'); });

var finalScript = script.replace(/亲邻开门/g, title);

fs.writeFileSync(path.join(ROOT, ".qinlin-primitive.debug.js"), finalScript);
fs.writeFileSync(path.join(ROOT, 'plugin/qinlin-door.lpx'), fixed.trim() + '\n\n[Script:qinlin-primitive.js]\n' + finalScript);
var out = path.join(ROOT, 'plugin/qinlin-door.lpx');

// 本地预览用：把壳单独落一份，方便在浏览器里看效果
fs.writeFileSync(path.join(ROOT, 'preview/index.html'), shell);
fs.writeFileSync(path.join(ROOT, 'preview/manifest.webmanifest'), JSON.stringify(manifest, null, 2));

var size = fs.statSync(out).size;
console.log('✔ plugin/qinlin-door.lpx   ' + (size / 1024).toFixed(1) + ' KB  （脚本内联，单文件，直接导入 Loon）');
console.log('✔ .qinlin-primitive.debug.js        （调试用：单独看引擎源码，已 gitignore）');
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
