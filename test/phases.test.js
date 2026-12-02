/*
 * 三时机分派测试：同一份脚本，在 request / response / cron 三种全局环境下
 * 必须做出正确动作。Loon 的三条 [Script] 条目都指向这一个文件，这是最容易踩坑的地方。
 *
 *   node test/phases.test.js
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var crypto = require('crypto');

var CODE = fs.readFileSync(path.join(__dirname, '..', '.qinlin-primitive.debug.js'), 'utf8');

function run(extra) {
  var cache = {};
  var ctx = {
    $persistentStore: { read: function (k) { return cache[k]; }, write: function (v, k) { cache[k] = v; return true; } },
    $utils: { md5: function (s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); } },
    console: { log: function () {} },
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    $loon: 'iPhone15,2 18.0 3.5.1(1010)',
    $argument: 'demo=true',
    $httpClient: { post: function (o, cb) { ctx.__http = (ctx.__http || []).concat([o.url]); cb({ error: 'test' }, null, ''); } },
    $done: function (r) { ctx.__done = r; }
  };
  for (var k in extra) ctx[k] = extra[k];
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { timeout: 5000 });
  return ctx;
}

/* 1. request 时机 + 本地域名 → 返回页面，而不是发请求出去 */
var home = run({ $request: { url: 'http://door.test/', method: 'GET', headers: {}, body: '' } });
assert.ok(home.__done && home.__done.response, '首页应该由脚本直接返回');
assert.strictEqual(home.__done.response.status, 200);
assert.ok(/text\/html/.test(home.__done.response.headers['Content-Type']));
assert.ok(home.__done.response.body.indexOf('apple-mobile-web-app-capable') > 0, '应是 PWA 页面');
assert.ok(!home.__http, '不应该向外发任何请求');

/* 2. request 时机 + /api/ → 返回 JSON */
var api = run({ $request: { url: 'http://door.test/api/state', method: 'GET', headers: {}, body: '' } });
assert.strictEqual(api.__done.response.status, 200);
var st = JSON.parse(api.__done.response.body);
assert.ok(st.doors.length > 0, '演示模式应有门');
assert.ok(!api.__http, '状态接口不应该出网');

/* 2b. 关掉演示（demo=false）→ 不返回假门，进入待登录状态 */
var liveCtx = run({ $argument: 'demo=false', $request: { url: 'http://door.test/api/state', method: 'GET', headers: {}, body: '' } });
var liveSt = JSON.parse(liveCtx.__done.response.body);
assert.strictEqual(liveSt.mode, 'live', 'demo=false 时应为 live 模式');
assert.strictEqual(liveSt.doors.length, 0, 'live 模式下不能出现演示门');
assert.strictEqual(liveSt.session, '', 'live 且未登录时不应有会话');

/* 3. request 时机 + 别的域名 → 什么都不做（$done 未被调用 = 放行） */
var pass = run({ $request: { url: 'https://www.baidu.com/', method: 'GET', headers: {}, body: '' } });
assert.ok(!pass.__done, '第三方域名必须原样放行');

/* 4. response 时机 → 只嗅探会话，不改响应 */
var sniff = run({
  $request: { url: 'https://mobileapi3.qinlinkeji.com/api/app/v1/personal/info', method: 'POST', headers: {}, body: '' },
  $response: { status: 200, headers: {}, body: '{"code":0,"data":{"sessionId":"app:abcdef0123456789abcdef0123456789"}}' }
});
assert.ok(sniff.__done && typeof sniff.__done === 'object', 'response 阶段必须调用 $done');
assert.strictEqual(sniff.__done.response, undefined, '嗅探阶段不能改写响应体');
assert.strictEqual(Object.keys(sniff.__done).length, 0, 'response 阶段应原样放行（$done({})）');

/* 5. cron 时机（无 $request / $response）→ 不抛错、直接结束 */
var cron = run({});
assert.ok(!cron.__done || cron.__done.response === undefined, 'cron 阶段不应生成任何响应');

/* 6. 插件本身：返回页面必须走 http-request 脚本，[rewrite] 段不能承载脚本 */
var plug = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'qinlin-door.lpx'), 'utf8');

['[Argument]', '[General]', '[rule]', '[host]', '[script]', '[mitm]'].forEach(function (sec) {
  assert.ok(plug.split('\n').some(function (l) { return l.trim() === sec; }), '必须有 ' + sec + ' 节');
});

var scriptSec = plug.split('[script]')[1].split('[mitm]')[0];
var reqRules = scriptSec.split('\n').filter(function (l) { return l.trim().indexOf('http-request') === 0; });
assert.ok(reqRules.length >= 2, '静态与接口必须拆成多条 http-request 规则');
assert.ok(reqRules.some(function (l) { return /api\\\//.test(l); }), '必须有一条专门匹配 /api/ 的规则');
assert.ok(reqRules.some(function (l) { return l.indexOf('(\\?.*)?$') >= 0; }), '必须有一条专门匹配页面根路径的规则');
var apiRule = reqRules.filter(function (l) { return /api\\\//.test(l); })[0] || '';
assert.ok(apiRule.indexOf('requires-body=true') > 0, '接口是 POST，必须带 requires-body=true');
var pageRules = reqRules.filter(function (l) { return !/api\\\//.test(l); });
assert.ok(pageRules.every(function (l) { return l.indexOf('requires-body') < 0; }), '页面与静态是 GET，不该带 requires-body');
assert.ok(reqRules.every(function (l) { return l.indexOf('script-path=') > 0; }), '每条规则都要指向外置脚本');
assert.ok(/http-response .*mobileapi3/.test(scriptSec), '抓会话必须是 http-response 脚本');
assert.ok(/cron "/.test(scriptSec), '必须有 cron 后台任务');
assert.ok(/network-changed /.test(scriptSec), '必须有 network-changed 任务');
assert.ok(/^DOMAIN,door\.test,DIRECT$/m.test(plug), '必须有 DIRECT 兜底，避免未命中时掉进 final');

/* 如果真出现 [rewrite] 节，里面绝不能有 script-path（Loon 会丢弃该行，整段变空） */
var rewriteLines = plug.split('\n');
var rwStart = rewriteLines.findIndex(function (l) { return l.trim() === '[rewrite]'; });
if (rwStart >= 0) {
  var rwBody = [];
  for (var i = rwStart + 1; i < rewriteLines.length && rewriteLines[i].trim().charAt(0) !== '['; i++) rwBody.push(rewriteLines[i]);
  assert.ok(rwBody.join('\n').indexOf('script-path') < 0, '[rewrite] 段不能写 script-path，会被丢弃');
}
assert.ok(plug.indexOf('[Script:') < 0, '不能内联 [Script:xxx.js]');
assert.ok(plug.indexOf('REJECT') < 0, '不能出现 REJECT（会掐断连接）');
assert.ok(/^DOMAIN,door\.test,DIRECT$/m.test(plug), '必须有 DIRECT 兜底，避免未命中时掉进 final 走代理');
assert.ok(Buffer.byteLength(plug, 'utf8') < 4000, '插件本体应保持精简');

/* 7. 外置脚本可以独立跑起来（证明发布出去的那份是完整可用的） */
var ext = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'qinlin-primitive.js'), 'utf8');
function runExt(url) {
  var cache = {};
  var ctx = {
    $persistentStore: { read: function (k) { return cache[k]; }, write: function (v, k) { cache[k] = v; return true; } },
    $utils: { md5: function (s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); } },
    console: { log: function () {} },
    setTimeout: setTimeout, clearTimeout: clearTimeout, $loon: 'iPhone15,2 18.0 3.5.1(1010)',
    $argument: 'demo=true',
    $httpClient: { post: function (o, cb) { cb({ error: 'test' }, null, ''); } },
    $request: { url: url, method: 'GET', headers: {}, body: '' },
    $done: function (r) { ctx.__done = r; }
  };
  vm.createContext(ctx);
  vm.runInContext(ext, ctx, { timeout: 5000 });
  return ctx;
}
var extHome = runExt('http://door.test/');
assert.ok(extHome.__done && extHome.__done.response && extHome.__done.response.status === 200, '外置脚本：首页应返回 200');
assert.ok(/apple-mobile-web-app-capable/.test(extHome.__done.response.body), '外置脚本：首页应是 PWA');
var extApi = runExt('http://door.test/api/state');
assert.strictEqual(JSON.parse(extApi.__done.response.body).doors.length > 0, true, '外置脚本：接口应返回演示门');

console.log('✔ 三时机分派全部正确（首页 / 接口 / 放行 / 嗅探 / 定时）');
console.log('✔ 演示开关生效（demo=false → live 且无假门）');
console.log('✔ 插件结构正确（http-request 返回页面，rewrite 段不放脚本）');
console.log('✔ 外置脚本可独立运行（首页 / 接口）');
