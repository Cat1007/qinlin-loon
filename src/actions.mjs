import {
  isMock, getSession, saveSession, logout, openDoor, fetchDoors, sendSms, loginWithSms,
  state, cachedDoors, pushHistory, toggleFavorite, setDefault, syncDemo
} from '../scripts/qinlin-api.mjs';
import { parseBody } from '../scripts/qinlin-core.mjs';

export { state, logout };

function queryParams(url) {
  var body = Object.create(null);
  var i = url.indexOf('?');
  if (i === -1) return body;
  url.slice(i + 1).split('&').forEach(function (pair) {
    if (!pair) return;
    var key = pair.split('=')[0], value = pair.slice(key.length + 1);
    try { body[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' ')); }
    catch (e) { body[key] = value; }
  });
  return body;
}

function reply(status, payload) {
  $done({ response: {
    status: status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff'
    },
    body: JSON.stringify(payload)
  } });
}

// 路由由 Loon 在加载脚本前匹配。这里只做入口检查，不按 action 查表分派。
export function runAction(handler) {
  function failed(e) { return reply(200, { ok: false, msg: '脚本异常：' + (e && e.message ? e.message : e) }); }
  try {
    var req = $request, url = String(req.url || '');
    var pluginHost = typeof __QINLIN_HOST__ === 'undefined' ? 'door.test' : __QINLIN_HOST__;
    var target = /^(https?:\/\/[^/?#]+)(\/api\/[a-z]+)(?:\?.*)?$/.exec(url);
    var headers = Object.create(null);
    Object.keys(req.headers || {}).forEach(function (k) { headers[k.toLowerCase()] = req.headers[k]; });
    var origin = headers.origin, method = String(req.method || 'GET').toUpperCase();
    if (!target || target[1].split('//')[1] !== pluginHost || (origin !== undefined && origin !== target[1]) || headers['sec-fetch-site'] === 'cross-site') {
      return reply(403, { ok: false, msg: '仅允许本插件页面访问' });
    }
    if (!(method === 'GET' && target[2] === '/api/state')) {
      if (method !== 'POST') return reply(405, { ok: false, msg: '请使用 POST' });
      if (origin !== target[1]) return reply(403, { ok: false, msg: '缺少同源页面来源' });
      if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')) {
        return reply(415, { ok: false, msg: '请使用 JSON 请求' });
      }
    }
    var body = queryParams(url), posted = parseBody(req.body);
    if (posted && typeof posted === 'object') Object.keys(posted).forEach(function (k) {
      if (body[k] === undefined) body[k] = posted[k];
    });
    var result = handler(body);
    if (result && typeof result.then === 'function') {
      return result.then(function (data) { return reply(200, data); }, failed);
    }
    return reply(200, result);
  } catch (e) { return failed(e); }
}

export function open(body) {
  var doorId = String(body.doorId || ''), communityId = String(body.communityId || '');
  var sid = getSession();
  var hit = cachedDoors(sid).find(function (d) { return d.id === doorId && d.communityId === communityId; });
  var label = hit ? hit.name : doorId;
  if (isMock()) {
    pushHistory({ t: Date.now(), door: label, ok: true, note: '演示回包 · 未操作真实门锁' });
    return { ok: true, msg: '演示回包成功（未操作真实门锁）', door: label };
  }
  if (!sid) return { ok: false, code: 'NO_SESSION', msg: '会话已失效，请重新绑定' };
  if (!hit) return { ok: false, code: 'NO_DOOR', msg: '不在当前授权门列表，请重新同步' };
  return openDoor(sid, hit.id, hit.communityId).then(function (r) {
    if (sid === getSession()) {
      pushHistory({ t: Date.now(), door: label, ok: !!r.ok, note: r.ok ? '成功' : (r.code === 401 ? '会话过期' : r.msg) });
      if (r.code === 401) logout(true);
    }
    return {
      ok: !!r.ok, code: r.code === 401 ? 'NO_SESSION' : r.code,
      msg: r.ok ? '已开门' : (r.code === 401 ? '会话已失效，请重新绑定' : r.msg || '开门失败'),
      upstream: r.code
    };
  });
}

export function sms(body) {
  return isMock() ? { ok: true, msg: '演示模式：验证码填 123456' } : sendSms(body.mobile);
}

export function login(body) {
  if (isMock()) {
    if (String(body.code) !== '123456') return { ok: false, msg: '演示模式验证码是 123456' };
    if (!saveSession('demo')) return { ok: false, msg: '无法保存登录状态，请检查 Loon 持久存储。' };
    return { ok: true, msg: '演示登录成功' };
  }
  return loginWithSms(body.mobile, body.code); // 页面在绑定成功后单独请求 /api/sync。
}

export function fav(body) {
  return toggleFavorite(String(body.doorId || ''), String(body.communityId || ''), !!body.on);
}

export function defaultDoor(body) {
  return setDefault(String(body.doorId || ''), String(body.communityId || ''));
}

export function sync() { return isMock() ? syncDemo() : fetchDoors(); }
