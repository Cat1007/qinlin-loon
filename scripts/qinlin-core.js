/*
 * 亲邻开门 · Loon 核心（纯函数层，无 Loon API 依赖）
 * ------------------------------------------------------------------
 * 这一层把"签名 / 组包 / 解析"全部做完，并且不碰任何 $xxx 全局对象，
 * 这样同一份代码既能被 Loon 的脚本运行时 require，也能在 Node 里跑单元测试。
 *
 * 协议来源：吾爱破解 2137300 记要 + 客户端 libapp.so 字符串表
 *   gw       : mobileapi3.qinlinkeji.com   prefix = /api
 *   open     : POST /api/open/doorcontrol/v2/open   （全部参数在 query，body 空）
 *   sign     : MD5( k=v 升序拼接 + "&key=qiAnlPinP" ).toUpperCase()
 *              token 就是完整 sessionId（含 "app:" 前缀）
 *   login    : POST /api/app/v1/login  （token 签名值为空串，mobile 为 AES-128-ECB hex）
 *   sms      : POST gateway2.qinlinkeji.com/member/sms/sendSecurityCode
 *   info     : POST /api/app/v1/personal/info   （滑动续期，每 6h 一次）
 */

var SALT = 'qiAnlPinP';
var GW = 'https://mobileapi3.qinlinkeji.com/api';
var GATEWAY2 = 'https://gateway2.qinlinkeji.com/member';
var VERSION = '5.2.6';
var APP_CHANNEL = '1';
var PRIMITIVE_NAME = 'qinlin-door';

/* 构建时注入：{ shell, icon, manifest, sw }；单独放脚本里跑时为空 */
var TEMPLATE = null;

/* ---------------- 工具 ---------------- */

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

function nowStamp(ms) {
  var d = new Date(ms);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function isDigits(s, len) {
  if (typeof s !== 'string' || (len && s.length !== len)) return false;
  for (var i = 0; i < s.length; i++) if (s.charCodeAt(i) < 48 || s.charCodeAt(i) > 57) return false;
  return true;
}

function safetyDigit() {
  var n = (Math.random() * 10) | 0;
  if (n === 1) n = 2;               // 4 位验证码 nonce 里避开 1，防止被当成"1 次"读错
  return '' + n;
}

function randomDigits(len) {
  var s = '';
  for (var i = 0; i < len - 1; i++) s += safetyDigit();
  s += '' + ((Math.random() * 10) | 0);
  return s;
}

function normalizeSession(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  if (s.toLowerCase().indexOf('app:') !== 0) s = 'app:' + s;
  return s;
}

function sessionToMasked(sessionId) {
  if (!sessionId) return '';
  return sessionId.slice(0, 8) + '…' + sessionId.slice(-4);
}

/* ---------------- 签名 ---------------- */

/**
 * 生成一组非敏感动态参数：nonce / timestamp / sign
 * @param {Object} biz 业务参数，如 {appChannel, communityId, doorControlId}
 * @param {String} token sessionId（登录时为空串）
 */
function signParams(biz, token, md5, nowMs, nonce) {
  var params = {};
  for (var k in biz) if (Object.prototype.hasOwnProperty.call(biz, k)) params[k] = String(biz[k]);
  params.nonce = nonce || randomDigits(5);
  params.timestamp = String(nowMs);
  params.token = token || '';
  params.version = VERSION;

  var keys = Object.keys(params).sort();
  var raw = keys.map(function (k) { return k + '=' + params[k]; }).join('&') + '&key=' + SALT;
  var result = {};
  for (var k2 in params) if (k2 !== 'token') result[k2] = params[k2];
  result.sign = md5(raw).toUpperCase();
  return result;
}

/* ---------------- 组包 ---------------- */

/**
 * 开门请求：body 为空，参数全部在 query（包括 sessionId）
 */
function buildOpenParams(sessionId, communityId, doorControlId, md5, nowMs, nonce) {
  var sid = normalizeSession(sessionId);
  var biz = {
    appChannel: APP_CHANNEL,
    communityId: String(communityId),
    doorControlId: String(doorControlId)
  };
  var signed = signParams(biz, sid, md5, nowMs, nonce);
  var q = {};
  q.sessionId = sid;
  for (var k in signed) q[k] = signed[k];
  return q;
}

function openUrl(sessionId, communityId, doorControlId, md5, nowMs) {
  var q = buildOpenParams(sessionId, communityId, doorControlId, md5, nowMs);
  return GW + '/open/doorcontrol/v2/open?' + toQuery(q);
}

/**
 * 短信登录：会话还不存在，token 参与签名但值为空串；sessionId 在 query 里留空。
 * @param {String} keyHex 客户端内置的 AES-128 密钥（32 位 hex）
 */
function loginRequest(mobile, smsCode, md5, nowMs, keyHex) {
  if (!keyHex) throw new Error('缺少 AES 密钥，无法加密手机号');
  var encMobile = aesEcbEncryptHex(mobile, hexToBytes(keyHex));
  var signed = signParams({ appChannel: APP_CHANNEL }, '', md5, nowMs);
  var body = {
    smsCode: String(smsCode),
    appChannel: Number(APP_CHANNEL),
    nonce: signed.nonce,
    timestamp: Number(signed.timestamp),
    version: VERSION,
    sign: signed.sign,
    mobile: encMobile
  };
  var q = { sessionId: '' };
  for (var k in signed) q[k] = signed[k];
  return { query: q, body: body };
}

/* ---------------- MD5（纯 JS，Loon 没有内置哈希） ---------------- */
var MD5_K = null, MD5_S = null;
function initMd5() {
  if (MD5_K) return;
  MD5_K = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391
  ];
  MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ];
}

function hexLE(x) {
  var s = '';
  for (var i = 0; i < 4; i++) {
    var b = (x >>> (i * 8)) & 0xff;
    s += (b < 16 ? '0' : '') + b.toString(16);
  }
  return s;
}

function md5hex(input) {
  initMd5();
  var bytes = stringToUtf8Bytes(String(input));
  var bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  var lo = bitLen >>> 0;
  var hi = Math.floor(bitLen / 4294967296) >>> 0;
  bytes.push(lo & 0xff, (lo >>> 8) & 0xff, (lo >>> 16) & 0xff, (lo >>> 24) & 0xff);
  bytes.push(hi & 0xff, (hi >>> 8) & 0xff, (hi >>> 16) & 0xff, (hi >>> 24) & 0xff);

  var a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  var rotl = function (x, n) { return ((x << n) | (x >>> (32 - n))) | 0; };

  for (var off = 0; off < bytes.length; off += 64) {
    var M = [];
    for (var j = 0; j < 16; j++) {
      M[j] = bytes[off + j * 4] | (bytes[off + j * 4 + 1] << 8) |
        (bytes[off + j * 4 + 2] << 16) | (bytes[off + j * 4 + 3] << 24);
    }
    var A = a0, B = b0, C = c0, D = d0;
    for (var i = 0; i < 64; i++) {
      var F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + MD5_K[i] + M[g]) | 0;
      A = D; D = C; C = B;
      B = (B + rotl(F, MD5_S[i])) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  return hexLE(a0) + hexLE(b0) + hexLE(c0) + hexLE(d0);
}

/* ---------------- AES-128-ECB / PKCS5（纯 JS，无依赖） ---------------- */
var SBOX = null;
function initAes() {
  if (SBOX) return;
  // 用 GF(2^8) 乘法现场生成 S 盒，避免 256 个硬编码常量出错
  var sbox = new Array(256), inv = new Array(256), p = 1, q = 1;
  var rotl = function (x, s) { return ((x << s) | (x >>> (8 - s))) & 0xff; };
  var mul = function (a, b) {
    var r = 0;
    while (b) { if (b & 1) r ^= a; a <<= 1; if (a & 0x100) a ^= 0x11b; b >>= 1; }
    return r & 0xff;
  };
  do {
    p = (p ^ (p << 1) ^ ((p & 0x80) ? 0x1b : 0)) & 0xff;
    q = (q ^ (q << 1)) & 0xff;
    q = (q ^ (q << 2)) & 0xff;
    q = (q ^ (q << 4)) & 0xff;
    if (q & 0x80) q ^= 0x09;
    var x = q ^ rotl(q, 1) ^ rotl(q, 2) ^ rotl(q, 3) ^ rotl(q, 4);
    sbox[p] = (x ^ 0x63) & 0xff;
    inv[sbox[p]] = p;
  } while (p !== 1);
  sbox[0] = 0x63; inv[0x63] = 0;
  SBOX = sbox;
}

function hexToBytes(hex) {
  hex = String(hex).replace(/[^0-9a-fA-F]/g, '');
  var out = [];
  for (var i = 0; i < hex.length; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
  return out;
}
function bytesToHex(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s.toUpperCase();
}
function stringToUtf8Bytes(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
    else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  return out;
}

function aesExpandKey(key) {
  initAes();
  if (key.length !== 16) throw new Error('AES-128 key 必须是 16 字节');
  var w = key.slice();
  var rcon = 1;
  for (var i = 16; i < 176; i += 4) {
    var t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 16 === 0) {
      t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
      rcon = ((rcon << 1) ^ ((rcon & 0x80) ? 0x1b : 0)) & 0xff;
    }
    for (var j = 0; j < 4; j++) w.push(w[i - 16 + j] ^ t[j]);
  }
  return w;
}

function aesEncryptBlock(block, w) {
  var st = block.slice();
  var addRoundKey = function (round) {
    for (var i = 0; i < 16; i++) st[i] ^= w[round * 16 + i];
  };
  var subBytes = function () { for (var i = 0; i < 16; i++) st[i] = SBOX[st[i]]; };
  var shiftRows = function () {
    var t = st.slice();
    // state 按列存储：st[c*4 + r]
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) st[c * 4 + r] = t[((c + r) % 4) * 4 + r];
  };
  var mixColumns = function () {
    for (var c = 0; c < 4; c++) {
      var a0 = st[c * 4], a1 = st[c * 4 + 1], a2 = st[c * 4 + 2], a3 = st[c * 4 + 3];
      var m = function (x) { var y = (x << 1) & 0xff; return (y ^ ((x & 0x80) ? 0x1b : 0)) & 0xff; };
      st[c * 4] = m(a0) ^ (m(a1) ^ a1) ^ a2 ^ a3;
      st[c * 4 + 1] = a0 ^ m(a1) ^ (m(a2) ^ a2) ^ a3;
      st[c * 4 + 2] = a0 ^ a1 ^ m(a2) ^ (m(a3) ^ a3);
      st[c * 4 + 3] = (m(a0) ^ a0) ^ a1 ^ a2 ^ m(a3);
    }
  };
  addRoundKey(0);
  for (var round = 1; round <= 10; round++) {
    subBytes(); shiftRows(); if (round !== 10) mixColumns(); addRoundKey(round);
  }
  return st;
}

function aesEcbEncryptHex(plain, keyBytes, noPad) {
  var bytes = typeof plain === 'string' ? stringToUtf8Bytes(plain) : plain.slice();
  if (!noPad || bytes.length % 16) {
    var pad = 16 - (bytes.length % 16);
    for (var i = 0; i < pad; i++) bytes.push(pad);
  }
  var w = aesExpandKey(keyBytes);
  var out = [];
  for (var off = 0; off < bytes.length; off += 16) {
    out = out.concat(aesEncryptBlock(bytes.slice(off, off + 16), w));
  }
  return bytesToHex(out);
}

function toUpperHex(s) {
  return bytesToHex(stringToUtf8Bytes(String(s)));
}

function toQuery(obj) {
  return Object.keys(obj).map(function (k) {
    return k + '=' + obj[k];
  }).join('&');
}

/* ---------------- 静态页渲染（模板由构建时注入） ---------------- */

function pagePath(url) {
  var m = String(url || '').match(/^https?:\/\/[^\/]+(\/[^?#]*)?/);
  var p = (m && m[1]) || '/';
  return p === '' ? '/' : p;
}

/**
 * @param {String} path 路径
 * @param {Object} data { shell: html, icon: dataURI, manifest: object, sw: js }
 * @returns {Object|null} { h: headers, b: body }
 */
function page(path, data) {
  if (!data) return null;
  var p = path || '/';
  if (p === '/' || p === '/index.html') {
    var html = data.shell
      .replace('__ICON_180__', data.icon)
      .replace('__MANIFEST__', data.manifestHref || '/manifest.webmanifest');
    return {
      h: {
        'Content-Type': 'text/html; charset=utf-8',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        /* 单一源字面量：iOS 不支持 script-src-elem 的双重写法时也不会白屏 */
        'Content-Security-Policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
      },
      b: html,
      csp: true
    };
  }
  if (p === '/manifest.webmanifest') {
    return { h: { 'Content-Type': 'application/manifest+json; charset=utf-8' }, b: JSON.stringify(data.manifest) };
  }
  if (p === '/sw.js') {
    return { h: { 'Content-Type': 'application/javascript; charset=utf-8' }, b: data.sw };
  }
  if (p === '/favicon.ico' || p === '/apple-touch-icon.png' || p === '/icon-180.png') {
    var b64 = String(data.icon || '').replace(/^data:image\/png;base64,/, '');
    return { h: { 'Content-Type': 'image/png' }, b: b64, base64: true };
  }
  return null;
}

/* ---------------- 响应解析 ---------------- */

function parseBody(body) {
  if (body === undefined || body === null) return null;
  if (typeof body === 'object') return body;
  try { return JSON.parse(String(body)); } catch (e) { return null; }
}

function hasSession(data) {
  return !!(data && typeof data === 'object' && (data.sessionId || data.sessionID || data.token));
}

function readSession(data) {
  if (!data || typeof data !== 'object') return '';
  var v = data.sessionId || data.sessionID || data.token || '';
  return normalizeSession(v);
}

/**
 * 从"任意接口"的响应里捞出 sessionId，做兜底捕获。
 * 例：用户偶尔用官方 App 打开一次，personal/info 的新会话就能被我们截下。
 */
function sniffSession(bodyText) {
  var m = String(bodyText || '').match(/app:[0-9a-fA-F]{32}/);
  return m ? m[0].toLowerCase() : '';
}

/* ---------------- 门列表归一化 ---------------- */

function firstString(obj, keys) {
  for (var i = 0; i < keys.length; i++) {
    var v = keys[i].split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, obj);
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function normDoor(d, fallbackGroup) {
  if (!d || typeof d !== 'object') return null;
  var doorId = firstString(d, ['doorControlId', 'doorId', 'id', 'doorControlID', 'doorcontrolid']);
  var commId = firstString(d, ['communityId', 'communityID', 'communityid', 'community.id']);
  if (!doorId || !commId) return null;
  var name = firstString(d, ['doorName', 'doorControlName', 'name', 'doorAlias', 'alias', 'remark']) || ('门 ' + doorId);
  var usefor = firstString(d, ['doorControlUsefor', 'useFor', 'type']);
  var group = firstString(d, ['_group']) || fallbackGroup;
  var type = '';
  if (usefor === '01' || group === 'gate') type = 'gate';
  else if (usefor === '02' || group === 'building') type = 'building';
  else if (group === 'custom') type = 'custom';
  else type = 'other';
  return {
    id: doorId,
    communityId: commId,
    name: name,
    type: type,
    community: firstString(d, ['communityName', 'community.name']),
    sub: firstString(d, ['buildingName', 'unitName', 'address'])
  };
}

/**
 * 从 communityInfo 响应里捞出所有 communityId（结构可能嵌套，逐层扫）
 */
function readCommunities(root) {
  var out = [], seen = {};
  function visit(v, depth) {
    if (!v || depth > 6) return;
    if (Array.isArray(v)) { v.forEach(function (x) { visit(x, depth + 1); }); return; }
    if (typeof v !== 'object') return;
    var id = v.communityId !== undefined ? v.communityId : v.communityID;
    if (id !== undefined && id !== null && String(id).trim() !== '' && String(id) !== '0') {
      var k = String(id);
      if (!seen[k]) { seen[k] = 1; out.push(k); }
    }
    Object.keys(v).forEach(function (k2) { visit(v[k2], depth + 1); });
  }
  // data 可能是字符串化 JSON
  var node = root;
  if (typeof node === 'string') node = parseBody(node);
  visit(node, 0);
  return out;
}

/**
 * 把 queryAllUserDoorByCache（或 queryUserDoorByCache）的 data 折叠成扁平门列表
 * 顺序：常用 → 小区大门 → 楼栋单元门 → 自定义门，去重。
 */
function normalizeDoors(data) {
  var root = data && data.data !== undefined ? data.data : data;
  if (!root || typeof root !== 'object') return [];
  var groups = [
    ['common', ['commonlyUsedDoor', 'userDoorDTOS', 'userDoorDTOs', 'userDoorList']],
    ['gate', ['gateDoorList']],
    ['building', ['buildingDoorList']],
    ['custom', ['customDoorList']]
  ];
  var seen = {};
  var out = [];
  groups.forEach(function (g) {
    g[1].forEach(function (key) {
      var arr = root[key];
      if (!Array.isArray(arr)) return;
      arr.forEach(function (d) {
        var n = normDoor(d, g[0]);
        if (!n) return;
        var k = n.communityId + '/' + n.id;
        if (seen[k]) return;
        seen[k] = 1;
        if (n.type === 'other' && g[0] === 'common') {
          var u = String(d.doorControlUsefor || d.useFor || '');
          n.type = u === '01' ? 'gate' : u === '02' ? 'building' : 'common';
        }
        if (n.sub) n.name = n.name;
        out.push(n);
      });
    });
  });
  return out;
}

function typeLabel(t) {
  return t === 'gate' ? '小区大门' : t === 'building' ? '单元门' : t === 'custom' ? '自定义' : t === 'common' ? '常用' : '门禁';
}

function maskMobile(m) {
  var s = String(m || '').trim();
  if (s.length !== 11) return s;
  return s.slice(0, 3) + '****' + s.slice(7);
}

module.exports = {
  SALT: SALT,
  GW: GW,
  GATEWAY2: GATEWAY2,
  VERSION: VERSION,
  APP_CHANNEL: APP_CHANNEL,
  PRIMITIVE_NAME: PRIMITIVE_NAME,
  nowStamp: nowStamp,
  isDigits: isDigits,
  randomDigits: randomDigits,
  normalizeSession: normalizeSession,
  sessionToMasked: sessionToMasked,
  signParams: signParams,
  buildOpenParams: buildOpenParams,
  openUrl: openUrl,
  toQuery: toQuery,
  parseBody: parseBody,
  hasSession: hasSession,
  readSession: readSession,
  sniffSession: sniffSession,
  normalizeDoors: normalizeDoors,
  readCommunities: readCommunities,
  typeLabel: typeLabel,
  maskMobile: maskMobile,
  loginRequest: loginRequest,
  aesEcbEncryptHex: aesEcbEncryptHex,
  hexToBytes: hexToBytes,
  bytesToHex: bytesToHex,
  toUpperHex: toUpperHex,
  md5hex: md5hex,
  pagePath: pagePath,
  page: page,
  TEMPLATE: TEMPLATE
};
