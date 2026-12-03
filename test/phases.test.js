/* 直接跑两个发布插件实际引用的脚本。每次触发都新建 VM，只共享 Loon 存储；HTTP 只用假回包。 */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const base = 'http://door.test';
const actions = ['state', 'fav', 'default', 'open', 'sync', 'sms', 'login', 'logout'];
const icons = ['/apple-touch-icon.png', '/icon-180.png', '/favicon.ico'];
const mobile = '13800000000';
const fakeSession = 'app:0123456789abcdef0123456789abcdef';
const configFile = path.resolve(root, process.env.QINLIN_TEST_CONFIG || 'config.local.example.json');
const releaseConfig = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const testConfig = { appId: 'test-client', appSecret: 'only-for-vm', aesKey: '000102030405060708090a0b0c0d0e0f' };

function loadPlugin(file) {
  const text = read('plugin/' + file);
  const sections = Object.create(null);
  let section;
  for (const line of text.split(/\r?\n/).map(s => s.trim())) {
    if (!line || line.startsWith('#')) continue;
    if (/^\[.*\]$/.test(line)) section = sections[line.slice(1, -1)] = [];
    else section.push(line);
  }
  for (const name of ['Argument', 'General', 'rule', 'host', 'script']) assert.ok(sections[name], `${file}: 缺少 [${name}]`);
  assert.ok(!Object.keys(sections).some(s => s.toLowerCase() === 'mitm'), `${file}: 本人短信登录不需要 MITM`);
  assert.ok(!(sections.rewrite || []).some(s => s.includes('script-path')), '[rewrite] 不能挂脚本');
  assert.doesNotMatch(text, /\[Script:|^DOMAIN,[^\n]*,REJECT/im);
  assert.ok(sections.rule.includes('DOMAIN,door.test,DIRECT'));
  assert.ok(sections.host.includes('door.test = 127.0.0.1'));
  const demo = sections.Argument.join('\n').match(/^demo\s*=\s*switch,(true|false),/m);
  assert.ok(demo, '插件必须声明演示开关');
  if (file === 'qinlin-test.lpx') assert.equal(demo[1], 'true');

  const rules = sections.script.map(line => {
    const type = line.split(/\s+/)[0];
    assert.ok(['http-request', 'cron', 'network-changed'].includes(type), `不应拦截第三方响应或注册未知脚本：${type}`);
    const loc = line.match(/\bscript-path=([^,\s]+)/);
    assert.ok(loc, '规则必须关联外置脚本：' + line);
    const url = new URL(loc[1]);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.search + url.hash, '', '脚本地址必须不带构建版本、查询串或片段');
    const match = url.pathname.match(/\/main\/(scripts\/routes\/[\w-]+\.js)$/);
    assert.ok(match, '脚本必须是 main 分支上稳定、独立的路由文件：' + url);
    return { type, line, file: match[1], code: read(match[1]), re: type === 'http-request' ? new RegExp(line.split(/\s+/)[1]) : null };
  });
  const matches = url => rules.filter(rule => rule.re && rule.re.test(url));
  const route = (p, origin = base) => {
    const hits = matches(origin + p);
    assert.equal(hits.length, 1, `${file}: ${origin}${p} 应只命中一条规则，实际 ${hits.map(r => r.file)}`);
    return hits[0];
  };
  const apiFiles = actions.map(action => {
    const rule = route('/api/' + action);
    assert.match(rule.line, /\bargument=\[\{demo\}\]/);
    if (action !== 'state') assert.match(rule.line, /\brequires-body=true\b/);
    return rule.file;
  });
  assert.equal(new Set(apiFiles).size, actions.length, '8 个动作应分别加载自己的脚本');
  const resources = ['/', '/index.html', '/ui.svg', '/manifest.webmanifest', '/sw.js', ...icons];
  const unknown = ['/api/missing', '/api/state/more', '/api/logins'];
  for (const p of [...actions.map(s => '/api/' + s), ...resources, ...unknown]) {
    assert.equal(route(p + '?probe=1', 'https://door.test').file, route(p).file);
  }
  for (const u of ['https://example.test/', 'http://door.test.example/api/login', 'http://evil.test/?url=http://door.test/api/state', 'https://mobileapi3.qinlinkeji.com/api/app/v1/personal/info']) {
    assert.equal(matches(u).length, 0, u + ' 不应进入插件脚本');
  }
  for (const p of resources) assert.doesNotMatch(route(p).line, /requires-body/);
  const pageFile = route('/').file;
  assert.equal(route('/index.html').file, pageFile);
  const background = ['cron', 'network-changed'].map(type => {
    const hits = rules.filter(rule => rule.type === type);
    assert.equal(hits.length, 1, `${file}: 应有一条 ${type} 任务`);
    return hits[0];
  });
  assert.match(background[0].line, /^cron\s+"7 \*\/6 \* \* \*"\s/);
  assert.equal(background[0].file, background[1].file);
  const groups = [...apiFiles, ...['/', '/ui.svg', '/manifest.webmanifest', '/sw.js', icons[0], unknown[0]].map(p => route(p).file), background[0].file];
  assert.equal(new Set(groups).size, groups.length, '各类静态资源、未知 API、后台任务均应与业务脚本分离');
  for (const rule of rules) {
    assert.doesNotMatch(rule.code, /data:image\/png;base64|iVBORw0KGgo|\$utils\.md5/i, rule.file + ' 不应嵌入 PNG 或依赖 Loon 不提供的 MD5');
    if (rule.file !== pageFile) assert.doesNotMatch(rule.code, /<!doctype\s+html|<html[\s>]|apple-mobile-web-app-capable/i, rule.file + ' 不应携带页面 HTML');
  }
  return { file, route, background, defaultDemo: demo[1] === 'true' };
}

/* 没有 Node 模块、fetch 或真实 $httpClient。默认禁止任何外呼；即便业务吞下错误也会由宿主检查。 */
async function run(rule, { request, store = {}, argument = { demo: true }, upstream = {}, code = rule.code } = {}) {
  const calls = [];
  const unexpected = [];
  let timeout;
  const deadline = new Promise((_, reject) => { timeout = setTimeout(() => reject(Error(rule.file + ' 没有调用 $done')), 2000); });
  try {
    const result = await Promise.race([deadline, new Promise((resolve, reject) => {
      const ctx = {
        $loon: 'iPhone 18.0 3.5.1(1010)', $argument: argument,
        $persistentStore: { read: k => store[k], write: (v, k) => { store[k] = v; return true; } },
        $httpClient: { post: (opts, cb) => {
          calls.push(opts);
          const url = new URL(opts.url), target = url.origin + url.pathname;
          if (!Object.hasOwn(upstream, target)) { unexpected.push(target); return cb({ error: '禁止出网' }, null, ''); }
          const fixture = upstream[target];
          if (typeof fixture === 'function') return fixture(cb);
          cb(null, { status: 200 }, JSON.stringify(fixture));
        } },
        // HTTP stub 同步回调，不等待或触发业务的网络超时；由宿主 deadline 验证异步 $done。
        setTimeout: () => 1, clearTimeout: () => {}, $done: resolve
      };
      if (request) ctx.$request = request;
      try { vm.runInNewContext(code, ctx, { filename: rule.file, timeout: 1500 }); } catch (e) { reject(e); }
    })]);
    assert.deepEqual(unexpected, [], `${rule.file}: 脚本发起未预期请求`);
    return { response: result && result.response, calls };
  } finally { clearTimeout(timeout); }
}

async function request(plugin, p, body, options = {}) {
  const headers = body === undefined ? {} : { Origin: base, 'Content-Type': 'application/json' };
  const req = { url: base + p, method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? '' : JSON.stringify(body) };
  const result = await run(plugin.route(p), { ...options, request: req });
  assert.ok(result.response, p + ' 必须由脚本返回响应');
  return result;
}
async function api(plugin, action, body, options) {
  const result = await request(plugin, '/api/' + action, body, options);
  assert.equal(result.response.status, 200, action);
  assert.match(result.response.headers['Content-Type'], /application\/json/);
  assert.match(result.response.headers['Cache-Control'], /no-store/);
  return { data: JSON.parse(result.response.body), calls: result.calls };
}

async function staticAndBackground(plugin) {
  const home = (await request(plugin, '/')).response;
  assert.equal(home.status, 200);
  assert.match(home.headers['Content-Type'], /text\/html/);
  assert.match(home.body, /apple-mobile-web-app-capable/);
  assert.match(home.body, /\/ui\.svg#/);
  const index = (await request(plugin, '/index.html?home=1')).response;
  assert.equal(index.body, home.body);
  const tag = '"' + crypto.createHash('sha256').update(home.body).digest('hex') + '"';
  assert.equal(home.headers['Cache-Control'], 'private, no-cache');
  assert.equal(index.headers['Cache-Control'], home.headers['Cache-Control']);
  assert.equal(home.headers.ETag, tag);
  assert.equal(index.headers.ETag, tag);
  const conditional = async (method, headers) => (await run(plugin.route('/'), {
    request: { url: base + '/', method, headers }
  })).response;
  for (const [method, headers] of [
    ['GET', { 'If-None-Match': tag }], ['GET', { 'if-none-match': '"old", W/' + tag }],
    ['HEAD', { 'IF-NONE-MATCH': '*' }]
  ]) {
    const hit = await conditional(method, headers);
    assert.equal(hit.status, 304);
    assert.equal(hit.body, undefined);
    assert.equal(hit.headers.ETag, tag);
    assert.equal(hit.headers['Cache-Control'], home.headers['Cache-Control']);
  }
  const changed = await conditional('GET', { 'If-None-Match': '"old"' });
  assert.equal(changed.status, 200);
  assert.equal(changed.body, home.body);
  assert.equal(changed.headers.ETag, tag);
  assert.equal((await conditional('HEAD', {})).body, '');
  const sprite = (await request(plugin, '/ui.svg')).response;
  assert.equal(sprite.status, 200);
  assert.match(sprite.headers['Content-Type'], /image\/svg\+xml/);
  assert.match(sprite.body, /<symbol\b[^>]*\bid="star"/);
  const manifest = (await request(plugin, '/manifest.webmanifest')).response;
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers['Content-Type'], /manifest\+json/);
  const appIcon = JSON.parse(manifest.body).icons[0].src;
  assert.match(appIcon, /^https:\/\/[^?#]+\/main\/assets\/icon-180\.png$/);
  assert.ok(home.body.includes(appIcon));
  const sw = (await request(plugin, '/sw.js')).response;
  assert.equal(sw.status, 200);
  assert.match(sw.headers['Content-Type'], /javascript/);
  assert.match(sw.body, /addEventListener\(['"]fetch['"]/);
  for (const p of icons) {
    const redirect = (await request(plugin, p)).response;
    assert.equal(redirect.status, 302, p);
    assert.equal(redirect.headers.Location, appIcon);
  }
  const missing = (await request(plugin, '/api/missing?x=1')).response;
  assert.equal(missing.status, 404);
  assert.equal(JSON.parse(missing.body).ok, false);
  for (const bg of plugin.background) assert.equal((await run(bg, { argument: { demo: false } })).response, undefined);
}

async function demoFlow(plugin) {
  const options = { store: {}, argument: { demo: true } };
  const call = async (action, body) => (await api(plugin, action, body, options)).data;
  const initial = await call('state');
  assert.equal(initial.mode, 'mock');
  assert.ok(initial.doors.length > 0);
  assert.equal((await api(plugin, 'state', undefined, { argument: 'demo=true' })).data.mode, 'mock');
  assert.equal((await api(plugin, 'state', undefined, { argument: 'demo=false' })).data.mode, 'live');
  const door = initial.doors[initial.doors.length - 1];
  const pair = { doorId: door.id, communityId: door.communityId };
  assert.equal((await call('sync', {})).ok, true);
  assert.equal((await call('fav', { ...pair, on: true })).ok, true);
  assert.equal((await call('default', pair)).ok, true);
  const state = await call('state');
  assert.deepEqual(state.favorites, [{ id: pair.doorId, communityId: pair.communityId }]);
  assert.equal(state.defaultDoorId, pair.doorId);
  const blocked = await run(plugin.route('/api/fav'), { ...options, request: {
    url: base + '/api/fav', method: 'POST', headers: { Origin: 'https://elsewhere.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...pair, on: false })
  } });
  assert.equal(blocked.response.status, 403, '跨源请求不能修改收藏');
  assert.deepEqual((await call('state')).favorites, state.favorites, '拒绝请求后存储不变');
  assert.equal((await call('fav', { ...pair, on: false })).ok, true);
  assert.deepEqual((await call('state')).favorites, []);
  assert.equal((await call('open', pair)).ok, true); // 只验证模拟回包，run 默认不允许任何 HTTP。
  assert.equal((await call('sms', { mobile })).ok, true);
  assert.equal((await call('login', { mobile, code: '000000' })).ok, false);
  assert.equal((await call('login', { mobile, code: '123456' })).ok, true);
  const live = { argument: { demo: false }, store: options.store };
  assert.equal((await api(plugin, 'state', undefined, live)).data.session, '', '演示登录不能授权真实模式');
  assert.equal((await call('logout', {})).ok, true);
}

/* --demo 没有协议常量：先验证发布脚本明确失败，再用纯测试常量在内存中打包同一入口。 */
const fixtureBundles = {};
function fixtureBundle(action) {
  if (!fixtureBundles[action]) fixtureBundles[action] = require('esbuild').buildSync({
    stdin: { contents: `import { runAction, ${action} } from './src/actions.mjs'; runAction(${action});`, resolveDir: root },
    write: false, bundle: true, format: 'iife', target: 'safari13', define: {
      __QINLIN_AES_KEY__: JSON.stringify(testConfig.aesKey), __QINLIN_APP_ID__: JSON.stringify(testConfig.appId),
      __QINLIN_APP_SECRET__: JSON.stringify(testConfig.appSecret)
    }
  }).outputFiles[0].text;
  return fixtureBundles[action];
}
const md5 = text => crypto.createHash('md5').update(text).digest('hex').toUpperCase();

async function liveSync(plugin, options) {
  const gateway = 'https://mobileapi3.qinlinkeji.com/api/app/user/v2/';
  const communityPath = gateway + 'communityInfo', doorPath = gateway + 'queryUserDoorByCacheNew';
  const communities = { list: [{ communityId: 71 }, { communityId: '71' }, { id: 'not-a-community' }] };
  const doors = { buildings: [
    { units: [{ doorControlId: 81, doorName: '单元门' }, { doorControlId: '81', communityId: '71' }] },
    { units: JSON.stringify([{ doorControlId: '82', communityId: 71 }, { id: 'not-a-door' }, { doorControlId: 83, communityId: 72 }]) }
  ] };
  const sync = (community, door) => api(plugin, 'sync', {}, { ...options, upstream: {
    [communityPath]: community, ...(door === undefined ? {} : { [doorPath]: door })
  } });
  const state = async () => (await api(plugin, 'state', undefined, options)).data;
  const ok = [{ success: true }, { code: 0 }, { code: '0' }, { code: 201 }, { code: '206' }];
  for (const [i, envelope] of ok.entries()) {
    const result = await sync({ ...envelope, data: communities }, { ...ok[(i + 1) % ok.length], data: doors });
    assert.equal(result.data.ok, true, '同步应接受成功响应：' + result.data.msg);
    const pairs = result.data.doors.map(d => [d.id, d.communityId]).sort();
    assert.deepEqual(pairs, [['81', '71'], ['82', '71']], '只保留当前已授权小区的门并去重');
    assert.deepEqual((await state()).doors, result.data.doors, '独立状态路由读取本次同步结果');
    assert.equal(result.calls.length, 2, '重复的授权小区只能查询一次');
    for (const post of result.calls) assert.deepEqual([...new URL(post.url).searchParams], [['sessionId', fakeSession]]);
    const [communityPost, doorPost] = result.calls;
    assert.equal(new URL(communityPost.url).pathname, new URL(communityPath).pathname);
    assert.match(communityPost.headers['Content-Type'], /^application\/json\b/i);
    const fields = JSON.parse(communityPost.body);
    assert.equal(fields.method, 'communityInfo');
    assert.equal(typeof fields.timestamp, 'number');
    const boundary = /^multipart\/form-data;\s*boundary=([^;]+)$/i.exec(doorPost.headers['Content-Type']);
    assert.ok(boundary, '门列表应使用 multipart/form-data');
    assert.ok(doorPost.body.includes('--' + boundary[1] + '\r\nContent-Disposition: form-data; name="communityId"\r\n\r\n71\r\n'));
  }

  let replies = 0;
  const partial = await sync({ code: 0, data: { list: JSON.stringify([{ communityId: '71' }, { communityId: '72' }]) } }, cb => {
    const result = replies++ === 0 ? { code: 0, data: doors } : { code: 503, msg: '服务不可用' };
    cb(null, { status: 200 }, JSON.stringify(result));
  });
  assert.equal(partial.data.ok, true);
  assert.match(partial.data.msg, /部分小区.*服务不可用/);
  assert.deepEqual(partial.data.doors.map(d => d.communityId), ['71', '71']);
  assert.deepEqual((await state()).doors, partial.data.doors);

  for (const [community, door] of [[{ code: 0, data: [] }], [{ code: 0, data: communities }, { code: 0, data: [] }]]) {
    const { data } = await sync(community, door);
    assert.equal(data.ok, true, '授权小区或门为空不是请求失败：' + data.msg);
    assert.deepEqual(data.doors, []);
    assert.deepEqual((await state()).doors, []);
  }

  const granted = { code: 0, data: communities };
  const offline = cb => cb({ error: 'fixture offline' }, null, '');
  for (const [community, door, stage] of [
    [{ success: false, code: 200, data: communities }, undefined, /小区|社区|communityInfo/i],
    [offline, undefined, /小区|社区|communityInfo/i],
    [granted, { success: false, code: 0, data: doors }, /门|queryUserDoorByCacheNew/i],
    [granted, { success: true, code: 403, data: doors }, /门|queryUserDoorByCacheNew/i],
    [granted, offline, /门|queryUserDoorByCacheNew/i]
  ]) {
    const { data } = await sync(community, door);
    assert.equal(data.ok, false, '被拒或请求失败不能读取该响应中的数据');
    assert.match(data.msg, stage, '应说明出错的请求阶段');
    assert.deepEqual((await state()).doors, []);
  }

  // 单独复制已登录存储，两个 401 场景都从有效授权开始，不影响之后的显式退出测试。
  for (const [community, door] of [
    [{ success: true, code: '401', data: communities }],
    [granted, cb => cb(null, { status: 401 }, JSON.stringify({ success: true, data: doors }))]
  ]) {
    const expired = { ...options, store: { ...options.store } };
    const upstream = { [communityPath]: community, ...(door === undefined ? {} : { [doorPath]: door }) };
    const { data } = await api(plugin, 'sync', {}, { ...expired, upstream });
    assert.equal(data.ok, false);
    assert.equal(data.code, 'NO_SESSION');
    const after = (await api(plugin, 'state', undefined, expired)).data;
    assert.equal(after.session, '');
    assert.deepEqual(after.doors, []);
    assert.equal((await api(plugin, 'sync', {}, expired)).calls.length, 0, '失效后重试不能联网');
  }
}

async function liveFlow(plugin, demoBuild) {
  const legacyDoor = { id: 'old-door', communityId: 'old-community' };
  const options = { store: { 'qinlin.session': 'app:' + 'f'.repeat(32), 'qinlin.doors': JSON.stringify([legacyDoor]) }, argument: { demo: false } };
  const state = async () => (await api(plugin, 'state', undefined, options)).data;
  const initial = await state();
  assert.equal(initial.mode, 'live');
  assert.deepEqual(initial.doors, []);
  assert.equal(initial.session, '', '不能采用旧插件曾捕获的会话');
  const unbound = await api(plugin, 'sync', {}, options);
  assert.equal(unbound.data.ok, false);
  assert.equal(unbound.data.code, 'NO_SESSION');
  assert.equal(unbound.calls.length, 0, '未登录时手动同步不能联网');
  const smsBody = { mobile };
  const loginBody = { mobile, code: '739281' };
  if (demoBuild) {
    for (const [a, body] of [['sms', smsBody], ['login', loginBody]]) {
      const { data } = await api(plugin, a, body, options);
      assert.equal(data.ok, false, '缺常量时必须明确失败：' + a);
      assert.doesNotMatch(data.msg, /call stack|递归|栈溢出/i);
    }
  }
  const cfg = demoBuild ? testConfig : releaseConfig;
  const invoke = (action, body, upstream) => api(plugin, action, body, {
    ...options, upstream, ...(demoBuild ? { code: fixtureBundle(action) } : {})
  });
  const smsPath = 'https://gateway2.qinlinkeji.com/member/sms/sendSecurityCode';
  const sms = await invoke('sms', smsBody, { [smsPath]: { code: 0 } });
  assert.equal(sms.data.ok, true, '短信：' + sms.data.msg);
  assert.equal(sms.calls.length, 1);
  const s = new URL(sms.calls[0].url).searchParams;
  const appId = cfg.appId || 'ql';
  assert.equal(s.get('appid'), appId);
  assert.equal(s.get('mobile'), mobile);
  assert.match(s.get('nonce') || '', /^\d{4}$/);
  assert.match(s.get('timestamp') || '', /^\d+$/);
  assert.equal(s.get('version'), 'v2');
  const smsSign = md5(`appid=${appId}&mobile=${mobile}&nonce=${s.get('nonce')}&timestamp=${s.get('timestamp')}&version=v2&appsecret=${cfg.appSecret}`);
  assert.equal(s.get('sign'), smsSign, '短信签名应与独立 MD5 一致');
  assert.equal(sms.calls[0].headers.sign, smsSign);

  const loginPath = 'https://mobileapi3.qinlinkeji.com/api/app/v1/login';
  const failure = await invoke('login', loginBody, { [loginPath]: { code: 401, message: '验证码无效' } });
  assert.equal(failure.calls.length, 1, '真正进入登录 HTTP 分支后才能判定登录失败');
  assert.equal(failure.data.ok, false);
  assert.equal((await state()).session, '');
  const login = await invoke('login', loginBody, {
    [loginPath]: { code: 0, data: { sessionId: fakeSession } }
  });
  assert.equal(login.data.ok, true, '登录：' + login.data.msg);
  assert.equal(login.calls.length, 1);
  const post = login.calls[0], b = JSON.parse(post.body), q = new URL(post.url).searchParams;
  assert.equal(q.get('sessionId'), '');
  assert.equal(b.smsCode, loginBody.code);
  assert.match(b.mobile, /^[0-9A-F]{32}$/);
  const loginSign = md5(`appChannel=1&nonce=${b.nonce}&timestamp=${b.timestamp}&token=&version=${b.version}&key=qiAnlPinP`);
  assert.equal(b.sign, loginSign, '登录签名应与独立 MD5 一致');
  assert.equal(q.get('sign'), loginSign);
  const bound = await state();
  assert.equal(bound.session, 'bound');
  assert.ok(!JSON.stringify([login.data, bound]).includes(fakeSession.slice(4)), '页面响应不得包含完整会话凭据');
  const demoState = (await api(plugin, 'state', undefined, { ...options, argument: { demo: true } })).data;
  assert.equal(demoState.session, 'demo', '正式登录不会改变另一个模式的登录状态');
  const denied = (await api(plugin, 'open', { doorId: legacyDoor.id, communityId: legacyDoor.communityId }, options)).data;
  assert.equal(denied.ok, false, '旧缓存条目不授予新会话开门权限');
  assert.equal(denied.code, 'NO_DOOR');
  await liveSync(plugin, options);

  const communitiesPath = 'https://mobileapi3.qinlinkeji.com/api/app/user/v2/communityInfo';
  const listPath = 'https://mobileapi3.qinlinkeji.com/api/app/user/v2/queryUserDoorByCacheNew';
  const pair = { doorId: '81', communityId: '71' }, favorite = [{ id: '81', communityId: '71' }];
  const sync = rows => invoke('sync', {}, {
    [communitiesPath]: { code: 0, data: [{ communityId: 71 }] }, [listPath]: { code: 0, data: rows }
  });
  const populate = () => sync([{ doorControlId: 81 }]);
  const signIn = async (phone, token) => assert.equal((await invoke('login', { ...loginBody, mobile: phone }, {
    [loginPath]: { code: 0, data: { sessionId: token } }
  })).data.ok, true);
  await populate();
  assert.equal((await invoke('fav', { ...pair, on: true })).data.ok, true);
  assert.deepEqual((await state()).favorites, favorite);
  await sync([]);
  assert.deepEqual((await state()).favorites, []);
  await populate();
  assert.deepEqual((await state()).favorites, favorite, '恢复授权后星标恢复');
  await invoke('sync', {}, { [communitiesPath]: { code: 503 } });
  assert.equal((await state()).session, 'bound', '临时同步失败不退出');
  options.store['qinlin.smsAuth.doorsAt'] = '0';
  await run(plugin.background[0], { ...options, upstream: { [communitiesPath]: { code: 401 } } });
  const signedOut = await state();
  assert.equal(signedOut.session, '');
  assert.equal(signedOut.sessionExpired, true, '重新打开时可区分上游 401 和无本地记录');
  assert.deepEqual(signedOut.favorites, []);
  await signIn('13900000000', 'app:account-B');
  await populate();
  assert.deepEqual((await state()).favorites, [], '其他账号即便有同一扇门也不能读取收藏');
  await signIn(mobile, 'app:new-session-A');
  assert.deepEqual((await state()).doors, [], '重新验证前不能复用旧门列表');
  await populate();
  assert.deepEqual((await state()).favorites, favorite, '同账号换 token 后仍能恢复收藏');
  const broken = { ...options, store: new Proxy(options.store, { get() { throw Error('read failed'); } }) };
  const unreadable = (await api(plugin, 'state', undefined, broken)).data;
  assert.equal(unreadable.ok, false);
  assert.equal(unreadable.session, undefined, '读取异常不能伪装成未登录');
  assert.deepEqual((await state()).favorites, favorite);
  const readOnly = { ...options, store: new Proxy(options.store, { set() { throw Error('write failed'); } }) };
  assert.equal((await api(plugin, 'fav', { ...pair, on: false }, readOnly)).data.ok, false);
  assert.equal((await api(plugin, 'login', loginBody, { ...readOnly, upstream: { [loginPath]: { code: 0, data: { sessionId: fakeSession } } }, ...(demoBuild ? { code: fixtureBundle('login') } : {}) })).data.ok, false);
  assert.equal((await api(plugin, 'logout', {}, options)).data.ok, true);
  assert.equal((await state()).session, '');
  assert.equal((await state()).sessionExpired, false);
}

(async () => {
  const plugins = ['qinlin-door.lpx', 'qinlin-test.lpx'].map(loadPlugin);
  for (const plugin of plugins) {
    await staticAndBackground(plugin);
    await demoFlow(plugin);
    await liveFlow(plugin, plugins[0].defaultDemo);
    console.log(`${plugin.file}: 路由、静态资源、演示、短信登录及手动同步已通过（离线）`);
  }
  if (plugins[0].defaultDemo) console.log('演示构建未含真实常量：签名回归使用相同入口与内存测试常量。');
})().catch(err => { console.error(err); process.exitCode = 1; });
