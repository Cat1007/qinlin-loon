/*
 * 亲邻开门 · Loon 接口层
 * ------------------------------------------------------------------
 * 所有 HTTP 交互都在这里完成。核心规则只有两条：
 *   1. 开门请求绝不直接发给亲邻，而是先由前端 POST 到 http://door.test/api/open，
 *      再由这里按协议重新签名后发出 —— 页面永远看不到 sessionId。
 *   2. Loon 生成的内存响应必须带 no-store，并且 SW 只缓存壳、不碰 /api/。
 */
var core = require('./qinlin-core.js');
/* 官方客户端内置的 AES-128 密钥（32 位 hex），由构建脚本 _inject 注入 */
var AES_KEY = '';

function pageData() {
  var tpl = core.TEMPLATE;
  if (!tpl) return null;
  return { shell: tpl.shell, icon: tpl.icon, manifest: {}, sw: '' };
}

var K = {
  session: 'qinlin.session',
  keep: 'qinlin.aliveAt',
  born: 'qinlin.since',
  doors: 'qinlin.doors',
  doorsAt: 'qinlin.doorsAt',
  def: 'qinlin.def',
  hist: 'qinlin.history',
  nick: 'qinlin.nick',
  mock: 'qinlin.mock',
  mockDoors: 'qinlin.mockDoors',
  fav: 'qinlin.favs'
};

var LOCK_MS = 1600;          // 同一扇门 1.6 秒内只发一次，防手抖连击
var APP_ID = 'ql';
var APP_SECRET = '';   // 构建时注入
var OS_SOURCE = 'iOS';
var SYNC_GAP = 1000 * 60 * 30;
var KEEP_GAP = 1000 * 60 * 60 * 6;

/* ---------------- 底层 ---------------- */

function md5hex(text) {
  var H = null;
  try { H = typeof $utils !== 'undefined' && $utils && $utils.md5 ? $utils.md5 : null; } catch (e) {}
  if (!H) throw new Error('当前 Loon 不支持 $utils.md5');
  var out = H(text);
  if (out && typeof out === 'object' && out.toHexString) return out.toHexString();
  return String(out);
}

function clip(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object' && v.toHexString) return v.toHexString();
  return String(v);
}

function rand(len) {
  var s = '';
  while (s.length < len) s += Math.random().toString(16).slice(2);
  return s.slice(0, len);
}

function read(key, fallback) {
  try {
    var v = $persistentStore.read(key);
    return v === undefined || v === null || v === '' ? fallback : v;
  } catch (e) { return fallback; }
}

function write(key, value) {
  try { $persistentStore.write(String(value), key); } catch (e) {}
}

function readJSON(key, fallback) {
  try {
    var t = read(key, '');
    if (!t) return fallback;
    var v = JSON.parse(t);
    return v === null || v === undefined ? fallback : v;
  } catch (e) { return fallback; }
}

function writeJSON(key, value) {
  try { write(key, JSON.stringify(value)); } catch (e) {}
}

function getSession() { return core.normalizeSession(read(K.session, '')); }

/**
 * 演示模式由插件参数 demo 决定（旧语法 argument=demo 传进来的是一个字符串 "true"/"false"）。
 * 没传参时默认演示，避免误碰真实门锁。
 */
var _demo = null;
function isMock() {
  if (_demo === null) {
    var v = null;
    try { v = typeof $argument === 'undefined' ? null : $argument; } catch (e) { v = null; }
    if (v === null || v === undefined) v = read(K.mock, 'false');
    // 兼容 "true" / "demo=true" / 模板未被替换的 {demo} 等情况
    var raw = String(v).toLowerCase();
    _demo = raw === 'true' || /(^|[&,;\s])demo\s*=\s*true/.test(raw);
  }
  return _demo;
}

/* 收藏的门：[{id, communityId}]，存在 Loon 持久存储，最多 12 个 */
function favorites() {
  var f = readJSON(K.fav, []);
  return Array.isArray(f) ? f.filter(function (x) { return x && x.id && x.communityId; }) : [];
}

function toggleFavorite(doorId, communityId, on) {
  var f = favorites();
  var key = communityId + '/' + doorId;
  var idx = f.map(function (x) { return x.communityId + '/' + x.id; }).indexOf(key);
  if (on && idx < 0) {
    if (f.length >= 12) return { ok: false, msg: '收藏上限 12 个' };
    f.push({ id: String(doorId), communityId: String(communityId) });
  } else if (!on && idx >= 0) {
    f.splice(idx, 1);
  }
  writeJSON(K.fav, f);
  return { ok: true, favorites: f };
}

function mockDoors() {
  return readJSON(K.mockDoors, [
    { id: '1000001', communityId: '1234', name: '小区北门', type: 'gate', community: '演示花园', sub: '主入口' },
    { id: '1000002', communityId: '1234', name: '小区南门', type: 'gate', community: '演示花园', sub: '车库侧' },
    { id: '1000003', communityId: '1234', name: '3 栋 2 单元', type: 'building', community: '演示花园', sub: '本层入户' },
    { id: '1000004', communityId: '1234', name: '地下车库门', type: 'custom', community: '演示花园', sub: '' }
  ]);
}

/* ---------------- 请求 ---------------- */

/**
 * 发一个带签名的 POST（主业务网关：sessionId 在 query 里）。
 * @param {String} path 业务路径，如 /open/doorcontrol/v2/open
 * @param {Object} biz  参与签名的业务参数
 * @param {Object} opt  { sessionId, signedToken, body, timeout, headers }
 */
/* 官方客户端通用头（QinlinOpen QinlinApi.commonHeaders，开源 MIT，协议常量非凭据） */
function commonHeaders(token) {
  var h = {
    'User-Agent': 'Dart/3.8 (dart:io)',
    'qversioncode': '3146',
    'qchannel': 'google',
    'qplatform': '0',
    'qvendor': 'xiaomi'
  };
  if (token) h.sessionId = token;
  return h;
}

function multipartBody(fields, boundary) {
  var out = '';
  Object.keys(fields).forEach(function (name) {
    out += '--' + boundary + '\r\n';
    out += 'Content-Disposition: form-data; name="' + name + '"\r\n\r\n';
    out += String(fields[name]) + '\r\n';
  });
  out += '--' + boundary + '--\r\n';
  return out;
}

/**
 * 发一个带签名的 POST。
 * @param {String} path   业务路径，如 /open/doorcontrol/v2/open
 * @param {Object} biz    参与签名的业务参数
 * @param {Object} opt    { sessionId, mode: 'json'|'multipart'|'none', timeout }
 */
function signedPost(path, biz, opt) {
  opt = opt || {};
  var nowMs = Date.now();
  var noSession = opt.sessionId === '';
  var token = noSession ? '' : core.normalizeSession(opt.sessionId || getSession());
  var signed = core.signParams(biz || {}, token, md5hex, nowMs);
  var mode = opt.mode || 'json';

  var q = { sessionId: token };
  for (var k in signed) q[k] = signed[k];
  var url = core.GW + path + '?' + core.toQuery(q);

  var headers = commonHeaders(token);
  var body = '';
  if (mode === 'json') {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    body = JSON.stringify(signed);
  } else if (mode === 'multipart') {
    var boundary = 'qinlin-open-' + core.randomDigits(6) + Date.now().toString(36);
    headers['Content-Type'] = 'multipart/form-data; boundary=' + boundary;
    body = multipartBody(signed, boundary);
  }
  if (opt.body !== undefined) body = opt.body;

  return new Promise(function (resolve) {
    var timer = setTimeout(function () { resolve({ code: -2, ok: false, msg: '网络超时' }); }, opt.timeout || 15000);
    try {
      $httpClient.post({ url: url, headers: headers, body: body }, function (err, resp, data) {
        clearTimeout(timer);
        if (err) return resolve({ code: -1, ok: false, msg: '网络错误：' + (err.error || err.message || err) });
        var text = clip(data);
        var parsed = core.parseBody(text);
        var code = parsed && parsed.code !== undefined ? parsed.code : -3;
        resolve({
          code: code,
          ok: code === 0,
          data: parsed ? parsed.data : null,
          msg: (parsed && (parsed.message || parsed.msg)) || '',
          raw: text,
          status: resp && resp.status
        });
      });
    } catch (e) {
      clearTimeout(timer);
      resolve({ code: -4, ok: false, msg: '请求构造失败：' + e.message });
    }
  });
}

function sessionOf() { return core.normalizeSession(getSession()); }

function saveSession(sid, nickname) {
  sid = core.normalizeSession(sid);
  if (!sid) return;
  var old = getSession();
  write(K.session, sid);
  write(K.keep, String(Date.now()));
  if (!old) write(K.born, String(Date.now()));
  if (nickname) write(K.nick, String(nickname));
}

/* ---------------- 业务 ---------------- */

function openDoor(doorId, communityId) {
  if (!sessionOf()) return Promise.resolve({ code: 'NO_SESSION', ok: false, msg: '会话已失效，请重新绑定' });
  if (!communityId) return Promise.resolve({ code: 'NO_DOOR', ok: false, msg: '缺少社区编号' });

  var lockKey = 'qinlin.lock.' + communityId + '.' + doorId;
  var last = Number(read(lockKey, '0')) || 0;
  var now = Date.now();
  if (now - last < LOCK_MS) return Promise.resolve({ code: 'LOCKED', ok: false, msg: '别急，刚发过一单' });
  write(lockKey, String(now));

  return signedPost('/open/doorcontrol/v2/open', {
    appChannel: core.APP_CHANNEL,
    communityId: String(communityId),
    doorControlId: String(doorId)
  }, { mode: 'none' });
}

function fetchDoors() {
  var sid = sessionOf();
  if (!sid) return Promise.resolve({ ok: false, code: 'NO_SESSION', msg: '未绑定会话', doors: [] });

  return signedPost('/app/user/v2/communityInfo', { method: 'communityInfo' }, { mode: 'json', timeout: 18000 })
    .then(function (r) {
      if (r.code === 401 || /登录/.test(r.msg || '')) return { fail: 'NO_SESSION' };
      var communities = core.readCommunities(r.data);
      if (!communities.length) return { fail: r.msg || '没有查到小区列表' };
      return Promise.all(communities.map(function (cid) {
        return signedPost('/app/user/v2/queryAllUserDoorByCache', { communityId: String(cid) }, { mode: 'multipart', timeout: 18000 })
          .then(function (d) {
            if (d.code === 401) return { auth: true };
            if (!d.ok) return { err: d.msg, doors: [] };
            return { doors: core.normalizeDoors(d.data).map(function (x) {
              if (!x.communityId) x.communityId = String(cid);
              return x;
            }) };
          });
      })).then(function (list) {
        if (list.some(function (x) { return x.auth; })) return { fail: 'NO_SESSION' };
        var seen = {}, doors = [];
        list.forEach(function (x) { (x.doors || []).forEach(function (d) {
          var k = d.communityId + '/' + d.id;
          if (!seen[k]) { seen[k] = 1; doors.push(d); }
        }); });
        if (!doors.length) return { fail: (list[0] && list[0].err) || '门列表为空' };
        return { doors: doors };
      });
    })
    .then(function (res) {
      if (res.fail === 'NO_SESSION') return { ok: false, code: 'NO_SESSION', msg: '会话失效，请重新绑定', doors: [] };
      if (res.fail) return { ok: false, msg: res.fail, doors: [] };
      writeJSON(K.doors, res.doors);
      write(K.doorsAt, String(Date.now()));
      var alive = {};
      res.doors.forEach(function (d) { alive[d.communityId + '/' + d.id] = 1; });
      var fv = favorites().filter(function (x) { return alive[x.communityId + '/' + x.id]; });
      writeJSON(K.fav, fv);
      var oldDef = readJSON(K.def, null);
      if (!oldDef) writeJSON(K.def, { id: res.doors[0].id, communityId: res.doors[0].communityId });
      return { ok: true, doors: res.doors, msg: '' };
    });
}

function keepAlive() {
  if (!sessionOf()) return Promise.resolve({ ok: false, code: 'NO_SESSION' });
  return signedPost('/app/v1/personal/info', {}, { body: '' })
    .then(function (r) {
      if (r.code === 401) return { ok: false, code: 'NO_SESSION', msg: '会话失效' };
      if (r.ok) write(K.keep, String(Date.now()));
      return { ok: r.ok, code: r.code, msg: r.msg };
    });
}

function sendSms(mobile) {
  mobile = String(mobile || '').trim();
  if (!/^\d{11}$/.test(mobile)) return Promise.resolve({ ok: false, msg: '手机号格式不对' });
  if (!APP_SECRET) return Promise.resolve({ ok: false, msg: '缺少短信签名密钥，请在插件设置里填入后重新安装' });
  var nowMs = Date.now();
  var nonce = core.randomDigits(4);
  var sign = md5hex('appid=' + APP_ID + '&mobile=' + mobile + '&nonce=' + nonce + '&timestamp=' + nowMs +
    '&version=v2&appsecret=' + APP_SECRET).toUpperCase();
  var q = {
    appid: APP_ID, mobile: mobile, nonce: nonce, timestamp: String(nowMs), version: 'v2', sign: sign
  };
  var url = core.GATEWAY2 + '/sms/sendSecurityCode?' + core.toQuery(q);
  return new Promise(function (resolve) {
    var timer = setTimeout(function () { resolve({ ok: false, msg: '发送超时' }); }, 15000);
    var headers = { 'Content-Type': 'application/json; charset=utf-8' };
    for (var k in q) headers[k] = q[k];   // 实测：这些字段必须在 header 且键名小写
    $httpClient.post({ url: url, headers: headers, body: JSON.stringify({ mobile: mobile }) }, function (err, resp, data) {
      clearTimeout(timer);
      if (err) return resolve({ ok: false, msg: '网络错误' });
      var p = core.parseBody(clip(data)) || {};
      var code = p.code;
      resolve({ ok: code === 0 || p.success === true, code: code, msg: p.message || p.msg || '' });
    });
  });
}

function loginWithSms(mobile, code) {
  mobile = String(mobile || '').trim();
  code = String(code || '').trim();
  if (!/^\d{11}$/.test(mobile)) return Promise.resolve({ ok: false, msg: '手机号格式不对' });
  if (!/^\d{4,8}$/.test(code)) return Promise.resolve({ ok: false, msg: '验证码不完整' });
  if (!AES_KEY) return Promise.resolve({ ok: false, msg: '缺少 AES 密钥，无法加密手机号' });

  var req;
  try { req = core.loginRequest(mobile, code, md5hex, Date.now(), AES_KEY); }
  catch (e) { return Promise.resolve({ ok: false, msg: '加密失败：' + e.message }); }

  // query: sessionId 留空 + mobile（网关拼签名原文时会从请求参数取值）
  var q = { sessionId: '', mobile: mobile };
  for (var k in req.query) if (k !== 'sessionId') q[k] = req.query[k];
  var url = core.GW + '/app/v1/login?' + core.toQuery(q);
  var headers = commonHeaders('');
  headers['Content-Type'] = 'application/json; charset=utf-8';
  headers.appChannel = String(core.APP_CHANNEL);

  return new Promise(function (resolve) {
    var timer = setTimeout(function () { resolve({ ok: false, msg: '登录超时' }); }, 15000);
    try {
      $httpClient.post({ url: url, headers: headers, body: JSON.stringify(req.body) }, function (err, resp, data) {
        clearTimeout(timer);
        if (err) return resolve({ ok: false, msg: '网络错误：' + (err.error || err.message || err) });
        var text = clip(data);
        var parsed = core.parseBody(text) || {};
        var sid = core.readSession(parsed.data) || core.sniffSession(text);
        if (sid) {
          saveSession(sid, parsed.data && (parsed.data.nickName || parsed.data.nickname));
          write('qinlin.phone', mobile);
          return resolve({ ok: true, msg: '绑定成功' });
        }
        resolve({
          ok: false,
          code: parsed.code,
          msg: parsed.message || (parsed.code === 401 ? '验证码错误或已过期' : '登录失败')
        });
      });
    } catch (e) {
      clearTimeout(timer);
      resolve({ ok: false, msg: '请求构造失败：' + e.message });
    }
  });
}

/* ---------------- 状态 ---------------- */

function state() {
  var sid = getSession();
  if (!sid && isMock()) sid = 'app:' + '0'.repeat(32);
  var doors = readJSON(K.doors, []);
  if (isMock() && !doors.length) doors = mockDoors();
  var def = readJSON(K.def, null);
  if (!def && doors.length) def = { id: doors[0].id, communityId: doors[0].communityId };
  if (def && doors.length && !doors.some(function (d) { return d.id === def.id && d.communityId === def.communityId; })) {
    def = { id: doors[0].id, communityId: doors[0].communityId };
  }
  var born = Number(read(K.born, '0')) || Date.now();
  var keep = Number(read(K.keep, '0')) || Date.now();
  return {
    ok: true,
    mode: isMock() ? 'mock' : 'live',
    session: isMock() ? (getSession() ? sid : 'demo') : sid,
    demoSession: !getSession() && isMock(),
    maskedSession: getSession() ? core.sessionToMasked(getSession()) : (isMock() ? '演示会话' : ''),
    nickname: read(K.nick, ''),
    sessionAgeDays: Math.max(0, Math.floor((Date.now() - born) / 86400000)),
    keepAliveAt: keep,
    doors: doors,
    doorsFetchedAt: Number(read(K.doorsAt, '0')) || 0,
    defaultDoorId: def ? def.id : '',
    defaultCommunityId: def ? def.communityId : '',
    favorites: favorites(),
    history: readJSON(K.hist, []).slice(-30)
  };
}

function pushHistory(entry) {
  var h = readJSON(K.hist, []);
  h.push(entry);
  if (h.length > 40) h = h.slice(-40);
  writeJSON(K.hist, h);
}

function setDefault(doorId, communityId) {
  var doors = readJSON(K.doors, []);
  var hit = doors.filter(function (d) { return d.id === doorId && d.communityId === communityId; })[0];
  writeJSON(K.def, { id: doorId, communityId: communityId });
  return { ok: true, door: hit ? hit.name : doorId };
}

function logout() {
  write(K.session, '');
  write(K.keep, '');
  write(K.born, '');
  return { ok: true };
}

/* ---------------- HTTP 出口 ---------------- */

function corsHeaders(extra) {
  var h = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    'X-Content-Type-Options': 'nosniff'
  };
  for (var k in (extra || {})) h[k] = extra[k];
  return h;
}

function reply(status, obj) {
  $done({
    response: {
      status: status,
      headers: corsHeaders(),
      body: typeof obj === 'string' ? obj : JSON.stringify(obj)
    }
  });
}

function bodyJSON(text) {
  if (!text) return {};
  var v = core.parseBody(text);
  return v && typeof v === 'object' ? v : {};
}

function queryParams(url) {
  var out = {};
  var i = String(url || '').indexOf('?');
  if (i < 0) return out;
  String(url).slice(i + 1).split('&').forEach(function (pair) {
    if (!pair) return;
    var k = pair.split('=')[0];
    var v = pair.slice(k.length + 1);
    try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); }
    catch (e) { out[k] = v; }
  });
  return out;
}

function routeApi(req) {
  try { return routeApiInner(req); }
  catch (e) { return reply(200, { ok: false, msg: '脚本异常：' + (e && e.message ? e.message : e) }); }
}

function routeApiInner(req) {
  var m = String(req.url || '').match(/\/api\/([a-z]+)(?:\?.*)?$/i);
  if (!m) return reply(404, { ok: false, msg: 'unknown api' });
  var action = m[1].toLowerCase();
  var body = queryParams(req.url);
  var posted = bodyJSON(req.body);
  for (var bk in posted) if (body[bk] === undefined) body[bk] = posted[bk];

  if (action === 'state') {
    return reply(200, state());
  }

  if (action === 'open') {
    var doorId = String(body.doorId || '');
    var communityId = String(body.communityId || '');
    if (isMock()) {
      var md = mockDoors().filter(function (d) { return d.id === doorId; })[0];
      pushHistory({ t: Date.now(), door: (md && md.name) || doorId, ok: true, note: '演示回包 · 未操作真实门锁' });
      return reply(200, { ok: true, msg: '演示回包成功（未操作真实门锁）', door: (md && md.name) || doorId });
    }
    return openDoor(doorId, communityId).then(function (r) {
      var doors = readJSON(K.doors, []);
      var hit = doors.filter(function (d) { return d.id === doorId; })[0];
      pushHistory({
        t: Date.now(),
        door: hit ? hit.name : doorId,
        ok: !!r.ok,
        note: r.ok ? '成功' : (r.code === 401 ? '会话过期' : (r.msg || ('code ' + r.code)))
      });
      if (r.code === 401) write(K.session, '');
      return reply(200, {
        ok: !!r.ok,
        code: r.code === 401 ? 'NO_SESSION' : r.code,
        msg: r.ok ? '已开门' : (r.code === 401 ? '会话已失效，请重新绑定' : (r.msg || '开门失败')),
        upstream: isMock() ? undefined : r.code
      });
    });
  }

  if (action === 'sms') {
    if (isMock()) return reply(200, { ok: true, msg: '演示模式：验证码填 123456' });
    return sendSms(body.mobile).then(function (r) { return reply(200, r); });
  }

  if (action === 'login') {
    if (isMock()) {
      if (String(body.code) === '123456') {
        saveSession('app:' + rand(32));
        return reply(200, { ok: true, msg: '演示登录成功' });
      }
      return reply(200, { ok: false, msg: '演示模式验证码是 123456' });
    }
    return loginWithSms(body.mobile, body.code).then(function (r) {
      if (r.ok) return fetchDoors().then(function () { return reply(200, r); });
      return reply(200, r);
    });
  }

  if (action === 'logout') return reply(200, logout());

  if (action === 'fav') {
    return reply(200, toggleFavorite(String(body.doorId || ''), String(body.communityId || ''), !!body.on));
  }

  if (action === 'default') {
    return reply(200, setDefault(String(body.doorId || ''), String(body.communityId || '')));
  }

  if (action === 'sync') {
    if (isMock()) {
      var d = mockDoors();
      writeJSON(K.doors, d);
      write(K.doorsAt, String(Date.now()));
      return reply(200, { ok: true, doors: d });
    }
    return fetchDoors().then(function (r) { return reply(200, r); });
  }

  return reply(404, { ok: false, msg: 'unknown action: ' + action });
}

/* ---------------- 被动嗅探 ---------------- */

/**
 * 官方 App 打开时顺手把新的 sessionId 存下来：这样你用官方 App 也不会把这里的会话弄丢。
 * 只读响应体，不改任何东西。
 */
function sniffHandler() {
  var text = clip($response && $response.body);
  var sid = core.sniffSession(text);
  var old = getSession();
  if (sid && old !== sid) {
    var p = core.parseBody(text) || {};
    saveSession(sid, p.data && (p.data.nickName || p.data.nickname));
  }
  if (String(read(K.doors, '')) === '' && /queryAllUserDoorByCache|queryUserDoorByCache/.test($request.url || '')) {
    var parsed = core.parseBody(text);
    var doors = core.normalizeDoors(parsed);
    if (doors.length) {
      writeJSON(K.doors, doors);
      write(K.doorsAt, String(Date.now()));
    }
  }
  $done({});
}

/* ---------------- 定时任务 ---------------- */

/**
 * 后台静默任务（由插件里的 cron 触发）：
 *   1. 会话还在 → 访问 personal/info 续期（滑动过期，访问即延期）。
 *   2. 门列表超过 30 分钟没动 → 顺手重拉一次，新加的门下次打开就在列表里。
 *   3. 结果写进存储，页面下次打开直接读缓存，不用等网络。
 */
function cronHandler() {
  var sid = sessionOf();
  if (!sid) return $done();
  var lastKeep = Number(read(K.keep, '0')) || 0;
  var lastDoors = Number(read(K.doorsAt, '0')) || 0;
  var jobs = [];
  if (Date.now() - lastKeep > KEEP_GAP) jobs.push(keepAlive());
  if (Date.now() - lastDoors > SYNC_GAP) jobs.push(fetchDoors());
  if (!jobs.length) return $done();
  Promise.all(jobs).then(function (rs) {
    var bad = rs.some(function (r) { return r && r.code === 'NO_SESSION'; });
    if (bad) { write(K.session, ''); write('qinlin.cronNote', '会话失效，需要重新登录'); }
    else write('qinlin.cronNote', '');
    $done();
  }, function () { $done(); });
}

/* ---------------- 静态页（模板由构建脚本注入 core.TEMPLATE） ---------------- */

/* 同一套 [Script] 被 request / response / cron 三种时机触发，靠全局对象区分 */
function phase() {
  try {
    if (typeof $request !== 'undefined' && $request && $request.url) return 'request';
    if (typeof $response !== 'undefined' && $response) return 'response';
  } catch (e) {}
  return 'cron';
}

var _csp = null;
function cspSupported() {
  if (_csp !== null) return _csp;
  try {
    var m = /[(](\d+)[)]/.exec(String($loon || ''));
    _csp = m ? Number(m[1]) >= 1030 : false;
  } catch (e) { _csp = false; }
  return _csp;
}

function serveStatic(req) {
  try { return serveStaticInner(req); }
  catch (e) {
    return $done({ response: { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, body: '页面渲染失败：' + (e && e.message ? e.message : e) } });
  }
}

function serveStaticInner(req) {
  var p = core.pagePath(req.url);
  var pg = core.page(p, pageData());
  if (pg) {
    var h = {};
    for (var k in pg.h) h[k] = pg.h[k];
    /* Build 1030+ 才支持生成带 CSP 的记忆体响应；旧版直接不带，避免白屏 */
    if (!pg.csp || !cspSupported()) delete h['Content-Security-Policy'];
    h['Cache-Control'] = 'no-store';
    return $done({ response: { status: 200, headers: h, body: pg.b } });
  }
  return $done({
    response: {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      body: 'Not Found. 请在 Safari 打开 http://door.test/ 并添加到主屏幕。'
    }
  });
}

module.exports = {
  K: K,
  md5hex: md5hex,
  state: state,
  openDoor: openDoor,
  fetchDoors: fetchDoors,
  keepAlive: keepAlive,
  sendSms: sendSms,
  loginWithSms: loginWithSms,
  routeApi: routeApi,
  sniffHandler: sniffHandler,
  cronHandler: cronHandler,
  serveStatic: serveStatic,
  pushHistory: pushHistory,
  saveSession: saveSession,
  getSession: getSession,
  isMock: isMock
};
