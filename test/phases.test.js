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

/* 6. 插件本身：路由必须是 Host + Rewrite + Script，且绝不能出现会掐断连接的 REJECT 规则 */
var plug = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'qinlin-door.lpx'), 'utf8');
assert.ok(/\[Host\]\s*\ndoor\.test = 127\.0\.0\.1/.test(plug), '插件必须有 [Host] door.test = 127.0.0.1');
assert.ok(/^\[Rewrite\]$/m.test(plug), '插件必须有 [Rewrite] 段（没这个段，整行配置会被忽略，页面永远出不来）');
assert.ok(/^response if \$\{url\} ~= \/\^https\?:.*response\.body\.mock\("html"/m.test(plug), '首页必须由 Rewrite 的 response 阶段 mock 返回（response.body.mock 属于 response 阶段）');
// 只看真正生效的行（去掉注释），注释里提到 REJECT 是给后来人看的路由说明
var live = plug.split('\n').filter(function (l) { return l.trim() && l.trim().indexOf('#') !== 0; }).join('\n');
assert.ok(live.indexOf('REJECT') < 0, '生效配置里不能出现 REJECT（会掐断连接，Safari 一直转圈）');
assert.strictEqual(plug.split('`').length % 2, 1, 'Rewrite 的 raw string 反引号必须成对');
assert.ok(plug.indexOf('apple-mobile-web-app-capable') > 0, 'Rewrite 里必须带完整的 PWA 页面');

console.log('✔ 三时机分派全部正确（首页 / 接口 / 放行 / 嗅探 / 定时）');
console.log('✔ 插件路由正确（Host + Rewrite + Script，无 REJECT）');
