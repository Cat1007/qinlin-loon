/*
 * 亲邻开门 · Loon 接口层
 * ------------------------------------------------------------------
 * 所有 HTTP 交互都在这里完成。核心规则只有两条：
 *   1. 开门请求绝不直接发给亲邻，而是先由前端 POST 到 http://door.test/api/open，
 *      再由这里按协议重新签名后发出 —— 页面永远看不到 sessionId。
 *   2. Loon 生成的内存响应必须带 no-store，并且 SW 只缓存壳、不碰 /api/。
 */
import * as core from './qinlin-core.mjs';

const AES_KEY = typeof __QINLIN_AES_KEY__ === 'undefined' ? '' : __QINLIN_AES_KEY__;

// 只使用本站短信授权后的新命名空间；演示数据另存，两者都不迁移旧缓存。
var K = {
  session: 'session', keep: 'aliveAt', born: 'since', doors: 'doors', doorsAt: 'doorsAt',
  def: 'def', hist: 'history', nick: 'nick', fav: 'favs'
};

var LOCK_MS = 1600;          // 同一扇门 1.6 秒内只发一次，防手抖连击
const APP_ID = typeof __QINLIN_APP_ID__ === 'undefined' ? 'ql' : __QINLIN_APP_ID__;
const APP_SECRET = typeof __QINLIN_APP_SECRET__ === 'undefined' ? '' : __QINLIN_APP_SECRET__;
var SYNC_GAP = 1000 * 60 * 30;
var KEEP_GAP = 1000 * 60 * 60 * 6;

/* ---------------- 底层 ---------------- */

function clip(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object' && v.toHexString) return v.toHexString();
  return String(v);
}

function storageKey(key) { return (isMock() ? 'qinlin.demo.' : 'qinlin.smsAuth.') + key; }

function read(key, fallback) {
  var v;
  try { v = $persistentStore.read(storageKey(key)); }
  catch (e) { throw new Error('无法读取 Loon 持久存储，请重新加载。'); }
  return v === undefined || v === null || v === '' ? fallback : v;
}

function write(key, value) {
  try { return $persistentStore.write(String(value), storageKey(key)) !== false; } catch (e) { return false; }
}

function writeVerified(key, value) {
  try { return write(key, value) && read(key, '') === value; } catch (e) { return false; }
}

function readJSON(key, fallback) {
  var t = read(key, '');
  if (!t) return fallback;
  try {
    var v = JSON.parse(t);
    return v === null || v === undefined ? fallback : v;
  } catch (e) { return fallback; }
}

function writeJSON(key, value) {
  try { write(key, JSON.stringify(value)); } catch (e) {}
}

function getSession() { return core.normalizeSession(read(K.session, '')); }

// 只有明确关闭 demo 才允许访问网络；兼容 Loon 的字符串和对象参数。
function isMock() {
  var v = typeof $argument === 'undefined' ? null : $argument;
  if (typeof v === 'string' && /^[\[{]/.test(v.trim())) {
    try { v = JSON.parse(v); } catch (e) { /* 未替换的模板按演示处理 */ }
  }
  if (Array.isArray(v)) v = v[0];
  if (v && typeof v === 'object') v = v.demo;
  var raw = String(v).trim().toLowerCase();
  return !(raw === 'false' || /(^|[&,;\s])demo\s*=\s*false(?:$|[&,;\s])/.test(raw));
}

/* 收藏的门：[{id, communityId}]，存在 Loon 持久存储，最多 12 个 */
function favoriteKey(sid) {
  if (isMock()) return K.fav;
  if (!sid) return '';
  var profile = read('profile', '');
  return profile ? 'favs.' + profile : K.fav;
}

function favorites(key) {
  var f = key ? readJSON(key, []) : [];
  return Array.isArray(f) ? f.filter(function (x) { return x && x.id && x.communityId; }) : [];
}

function visibleFavorites(prefs, doors) {
  var allowed = new Set(doors.map(function (d) { return d.communityId + '/' + d.id; }));
  return prefs.filter(function (d) { return allowed.has(d.communityId + '/' + d.id); });
}

function toggleFavorite(doorId, communityId, on) {
  var sid = getSession(), prefKey = favoriteKey(sid);
  if (!prefKey) return { ok: false, code: 'NO_SESSION', msg: '请先登录' };
  var doors = cachedDoors(sid);
  if (on && !doors.some(function (d) { return d.id === doorId && d.communityId === communityId; })) return { ok: false, msg: '不在当前门列表，请重新同步' };
  var f = favorites(prefKey);
  var key = communityId + '/' + doorId;
  var idx = f.map(function (x) { return x.communityId + '/' + x.id; }).indexOf(key);
  if (on && idx < 0) {
    if (f.length >= 12) {
      var visible = visibleFavorites(f, doors);
      if (visible.length >= 12) return { ok: false, msg: '收藏上限 12 个' };
      f.splice(f.findIndex(function (item) { return visible.indexOf(item) < 0; }), 1);
    }
    f.push({ id: String(doorId), communityId: String(communityId) });
  } else if (!on && idx >= 0) {
    f.splice(idx, 1);
  }
  if (!writeVerified(prefKey, JSON.stringify(f))) return { ok: false, msg: '收藏未保存，请检查 Loon 持久存储。' };
  return { ok: true, favorites: visibleFavorites(f, doors) };
}

function mockDoors() {
  return [
    { id: '1000001', communityId: '1234', name: '小区北门', type: 'gate', community: '演示花园', sub: '主入口' },
    { id: '1000002', communityId: '1234', name: '小区南门', type: 'gate', community: '演示花园', sub: '车库侧' },
    { id: '1000003', communityId: '1234', name: '3 栋 2 单元', type: 'building', community: '演示花园', sub: '本层入户' },
    { id: '1000004', communityId: '1234', name: '地下车库门', type: 'custom', community: '演示花园', sub: '' }
  ];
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
  var signed = core.signParams(biz || {}, token, core.md5hex, nowMs);
  var mode = opt.mode || 'json';

  var q = { sessionId: token };
  if (!opt.listQuery) {
    for (var k in signed) q[k] = signed[k];
  }
  var url = core.GW + path + '?' + core.toQuery(q);

  var headers = commonHeaders(opt.listQuery ? '' : token);
  var body = '';
  if (mode === 'json') {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    body = JSON.stringify(opt.listQuery ? Object.assign({}, signed, { timestamp: nowMs }) : signed);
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
        if (err) return resolve({ code: -1, ok: false, msg: opt.listQuery ? '网络请求失败' : '网络错误：' + (err.error || err.message || err) });
        var text = clip(data);
        var parsed = core.parseBody(text);
        var code = parsed && parsed.code !== undefined ? parsed.code : -3;
        var status = resp && Number(resp.status);
        if (typeof code === 'string' && /^\d+$/.test(code)) code = Number(code);
        if (status === 401) code = 401;
        var ok = code === 0 && (!status || (status >= 200 && status < 300));
        if (opt.listQuery) {
          ok = !!parsed && parsed.success !== false && (parsed.success === true || code === 0 || (code >= 200 && code < 300));
          if (code >= 400 || (status && (status < 200 || status >= 300))) ok = false;
        }
        resolve({
          code: code,
          ok: ok,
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

function saveSession(sid, nickname, mobile) {
  if (!logout().ok) return false;
  if (!isMock() && (!mobile || !writeVerified('profile', core.md5hex('qinlin.favs:' + mobile)))) return false;
  write(K.keep, String(Date.now()));
  write(K.born, String(Date.now()));
  if (nickname) write(K.nick, String(nickname));
  return writeVerified(K.session, core.normalizeSession(sid));
}

function cachedDoors(sid) {
  if (isMock()) return mockDoors();
  if (!sid) return [];
  var cache = readJSON(K.doors, null);
  return cache && cache.owner === core.md5hex(sid) && Array.isArray(cache.doors) ? cache.doors : [];
}

/* ---------------- 业务 ---------------- */

function openDoor(sid, doorId, communityId) {
  if (isMock() || !sid || sid !== getSession()) return Promise.resolve({ code: 'NO_SESSION', ok: false, msg: '会话已失效，请重新绑定' });
  if (!cachedDoors(sid).some(function (d) { return d.id === doorId && d.communityId === communityId; })) {
    return Promise.resolve({ code: 'NO_DOOR', ok: false, msg: '不在当前授权门列表，请重新同步' });
  }

  var lockKey = 'lock.' + communityId + '.' + doorId;
  var last = Number(read(lockKey, '0')) || 0;
  var now = Date.now();
  if (now - last < LOCK_MS) return Promise.resolve({ code: 'LOCKED', ok: false, msg: '别急，刚发过一单' });
  write(lockKey, String(now));

  return signedPost('/open/doorcontrol/v2/open', {
    appChannel: core.APP_CHANNEL,
    communityId: String(communityId),
    doorControlId: String(doorId)
  }, { sessionId: sid, mode: 'none' });
}

function fetchDoors() {
  var sid = getSession();
  if (!sid) return Promise.resolve({ ok: false, code: 'NO_SESSION', msg: '未绑定会话', doors: [] });

  function query(path, fields, mode) {
    return signedPost('/app/user/v2/' + path, fields, { sessionId: sid, mode: mode, listQuery: true, timeout: 8000 });
  }
  function failure(stage, r) {
    return stage + '失败：' + (r.msg || ('HTTP ' + (r.status || '未知') + '，业务码 ' + r.code));
  }
  return query('communityInfo', { method: 'communityInfo' }, 'json')
    .then(function (r) {
      if (getSession() !== sid || r.code === 401) return { fail: 'NO_SESSION' };
      if (!r.ok) return { fail: failure('查询小区', r) };
      return Promise.all(core.readCommunities(r.data).map(function (cid) {
        return query('queryUserDoorByCacheNew', { communityId: cid }, 'multipart').then(function (d) {
          if (d.code === 401) return { auth: true };
          if (!d.ok) return { err: failure('查询门列表', d) };
          return { doors: core.normalizeDoors(d.data, cid) };
        });
      })).then(function (list) {
        if (list.some(function (x) { return x.auth; })) return { fail: 'NO_SESSION' };
        var doors = [], failed = list.filter(function (x) { return x.err; });
        list.forEach(function (x) { (x.doors || []).forEach(function (d) { doors.push(d); }); });
        if (failed.length && !doors.length) return { fail: failed[0].err };
        return { doors: doors, msg: failed.length ? '部分小区未同步：' + failed[0].err : '' };
      });
    })
    .then(function (res) {
      if (res.fail === 'NO_SESSION' || getSession() !== sid) {
        if (getSession() === sid) logout(true);
        return { ok: false, code: 'NO_SESSION', msg: '会话失效，请重新绑定', doors: [] };
      }
      if (res.fail) {
        write(K.doors, '');
        write(K.doorsAt, '');
        return { ok: false, msg: res.fail, doors: [] };
      }
      writeJSON(K.doors, { owner: core.md5hex(sid), doors: res.doors });
      write(K.doorsAt, String(Date.now()));
      if (!res.msg) {
        var alive = new Set(res.doors.map(function (d) { return d.communityId + '/' + d.id; }));
        var oldDef = readJSON(K.def, null), first = res.doors[0];
        if (!oldDef || !alive.has(oldDef.communityId + '/' + oldDef.id)) {
          writeJSON(K.def, first ? { id: first.id, communityId: first.communityId } : null);
        }
      }
      return { ok: true, doors: res.doors, msg: res.msg };
    });
}

function keepAlive() {
  var sid = getSession();
  if (!sid || isMock()) return Promise.resolve({ ok: false, code: 'NO_SESSION' });
  return signedPost('/app/v1/personal/info', {}, { sessionId: sid, body: '' })
    .then(function (r) {
      if (r.code === 401) return { ok: false, code: 'NO_SESSION', msg: '会话失效' };
      if (r.ok && getSession() === sid) write(K.keep, String(Date.now()));
      return { ok: r.ok, code: r.code, msg: r.msg };
    });
}

function sendSms(mobile) {
  mobile = String(mobile || '').trim();
  if (!/^\d{11}$/.test(mobile)) return Promise.resolve({ ok: false, msg: '手机号格式不对' });
  if (!APP_SECRET) return Promise.resolve({ ok: false, msg: '缺少短信签名密钥，请在插件设置里填入后重新安装' });
  var nowMs = Date.now();
  var nonce = core.randomDigits(4);
  var sign = core.md5hex('appid=' + APP_ID + '&mobile=' + mobile + '&nonce=' + nonce + '&timestamp=' + nowMs +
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
  try { req = core.loginRequest(mobile, code, core.md5hex, Date.now(), AES_KEY); }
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
        var sid = parsed.code === 0 ? core.readSession(parsed.data) : '';
        if (sid) {
          if (!saveSession(sid, parsed.data.nickName || parsed.data.nickname, mobile)) {
            return resolve({ ok: false, msg: '无法保存登录状态，请检查 Loon 持久存储。' });
          }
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
  var doors = cachedDoors(sid);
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
    session: sid ? 'bound' : (isMock() ? 'demo' : ''),
    demoSession: !sid && isMock(),
    maskedSession: sid ? '已绑定' : (isMock() ? '演示会话' : ''),
    nickname: read(K.nick, ''),
    sessionAgeDays: Math.max(0, Math.floor((Date.now() - born) / 86400000)),
    keepAliveAt: keep,
    doors: doors,
    doorsFetchedAt: Number(read(K.doorsAt, '0')) || 0,
    defaultDoorId: def ? def.id : '',
    defaultCommunityId: def ? def.communityId : '',
    sessionExpired: !sid && read('sessionExpired', '') === '401',
    favorites: visibleFavorites(favorites(favoriteKey(sid)), doors),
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
  var doors = cachedDoors(getSession());
  var hit = doors.filter(function (d) { return d.id === doorId && d.communityId === communityId; })[0];
  writeJSON(K.def, { id: doorId, communityId: communityId });
  return { ok: true, door: hit ? hit.name : doorId };
}

function logout(expired) {
  if (!writeVerified(K.session, '')) return { ok: false, msg: '无法清除本地登录状态' };
  [K.keep, K.born, K.doors, K.doorsAt, K.def, K.hist, K.nick, 'profile'].forEach(function (key) { write(key, ''); });
  // 升级前的收藏没有账号归属，不能把它迁给下一位登录者。
  if (!isMock()) write(K.fav, '');
  write('sessionExpired', expired === true ? '401' : '');
  return { ok: true };
}

/* ---------------- 定时任务 ---------------- */

/**
 * 后台静默任务（由插件里的 cron 触发）：
 *   1. 会话还在 → 访问 personal/info 续期（滑动过期，访问即延期）。
 *   2. 门列表超过 30 分钟没动 → 顺手重拉一次，新加的门下次打开就在列表里。
 *   3. 结果写进存储，页面下次打开直接读缓存，不用等网络。
 */
function cronHandler() {
  var sid = getSession();
  if (isMock() || !sid) return $done();
  var lastKeep = Number(read(K.keep, '0')) || 0;
  var lastDoors = Number(read(K.doorsAt, '0')) || 0;
  var jobs = [];
  if (Date.now() - lastKeep > KEEP_GAP) jobs.push(keepAlive());
  if (Date.now() - lastDoors > SYNC_GAP) jobs.push(fetchDoors());
  if (!jobs.length) return $done();
  return Promise.all(jobs).then(function (rs) {
    var bad = rs.some(function (r) { return r && r.code === 'NO_SESSION'; });
    if (bad && getSession() === sid) logout(true);
    $done();
  }, function () { $done(); });
}

function syncDemo() {
  write(K.doorsAt, String(Date.now()));
  return { ok: true, doors: mockDoors() };
}

export {
  isMock, getSession, saveSession, logout, openDoor, fetchDoors, sendSms, loginWithSms,
  state, cachedDoors, pushHistory, toggleFavorite, setDefault, syncDemo, cronHandler
};
