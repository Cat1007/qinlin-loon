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

/* 6. 插件本身：外置脚本 + Rewrite 拦截，且没有任何内联脚本段 */
var plug = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'qinlin-door.lpx'), 'utf8');
var live = plug.split('\n').filter(function (l) { return l.trim() && l.trim().indexOf('#') !== 0; }).join('\n');

assert.ok(/^\[Host\]\ndoor\.test = 127\.0\.0\.1/m.test(plug), '插件必须有 [Host] door.test = 127.0.0.1');
assert.ok(/^\[Rewrite\]$/m.test(plug), '插件必须有 [Rewrite] 段（缺段头整行会被忽略）');
assert.ok(/^\[Script\]$/m.test(plug), '插件必须有 [Script] 段');
assert.ok(/^\[MITM\]$/mi.test(plug), '[MITM] 段名要写成大写（与官方样例一致）');
assert.ok(/qinlin-primitive\.js/.test(plug), '脚本必须以 URL 形式外置引用');
assert.ok(plug.indexOf('[Script:') < 0, '不能再内联 [Script:xxx.js]（Loon 里会显示为空）');
assert.ok(live.indexOf('REJECT') < 0, '生效配置里不能出现 REJECT（会掐断连接，Safari 一直转圈）');
assert.ok(Buffer.byteLength(plug, 'utf8') < 8000, '插件本体应保持精简（脚本不内联）');

/* 7. 外置脚本可以独立跑起来（证明发布出去的那份是完整可用的） */
var ext = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'qinlin-primitive.js'), 'utf8');
function runExt(url) {
  var cache = {};
  var ctx = {
    $persistentStore: { read: function (k) { return cache[k]; }, write: function (v, k) { cache[k] = v; return true; } },
    $utils: { md5: function (s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); } },
    console: { log: function () {} },
    setTimeout: setTimeout, clearTimeout: clearTimeout, $loon: 'iPhone15,2 18.0 3.5.1(1010)',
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
console.log('✔ 插件结构正确（Host + Rewrite + 外置脚本，无 REJECT、无内联）');
console.log('✔ 外置脚本可独立运行（首页 / 接口）');
