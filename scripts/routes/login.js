(() => {
  // scripts/qinlin-core.mjs
  var SALT = "qiAnlPinP";
  var GW = "https://mobileapi3.qinlinkeji.com/api";
  var VERSION = "5.2.6";
  var APP_CHANNEL = "1";
  function safetyDigit() {
    var n = Math.random() * 10 | 0;
    if (n === 1) n = 2;
    return "" + n;
  }
  function randomDigits(len) {
    var s = "";
    for (var i = 0; i < len - 1; i++) s += safetyDigit();
    s += "" + (Math.random() * 10 | 0);
    return s;
  }
  function normalizeSession(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (s.toLowerCase().indexOf("app:") !== 0) s = "app:" + s;
    return s;
  }
  function signParams(biz, token, md5, nowMs, nonce) {
    var params = {};
    for (var k in biz) if (Object.prototype.hasOwnProperty.call(biz, k)) params[k] = String(biz[k]);
    params.nonce = nonce || randomDigits(5);
    params.timestamp = String(nowMs);
    params.token = token || "";
    params.version = VERSION;
    var keys = Object.keys(params).sort();
    var raw = keys.map(function(k3) {
      return k3 + "=" + params[k3];
    }).join("&") + "&key=" + SALT;
    var result = {};
    for (var k2 in params) if (k2 !== "token") result[k2] = params[k2];
    result.sign = md5(raw).toUpperCase();
    return result;
  }
  function loginRequest(mobile, smsCode, md5, nowMs, keyHex) {
    if (!keyHex) throw new Error("缺少 AES 密钥，无法加密手机号");
    var encMobile = aesEcbEncryptHex(mobile, hexToBytes(keyHex));
    var signed = signParams({ appChannel: APP_CHANNEL }, "", md5, nowMs);
    var body = {
      smsCode: String(smsCode),
      appChannel: Number(APP_CHANNEL),
      nonce: signed.nonce,
      timestamp: Number(signed.timestamp),
      version: VERSION,
      sign: signed.sign,
      mobile: encMobile
    };
    var q = { sessionId: "" };
    for (var k in signed) q[k] = signed[k];
    return { query: q, body };
  }
  var MD5_K = null;
  var MD5_S = null;
  function initMd5() {
    if (MD5_K) return;
    MD5_K = [
      3614090360,
      3905402710,
      606105819,
      3250441966,
      4118548399,
      1200080426,
      2821735955,
      4249261313,
      1770035416,
      2336552879,
      4294925233,
      2304563134,
      1804603682,
      4254626195,
      2792965006,
      1236535329,
      4129170786,
      3225465664,
      643717713,
      3921069994,
      3593408605,
      38016083,
      3634488961,
      3889429448,
      568446438,
      3275163606,
      4107603335,
      1163531501,
      2850285829,
      4243563512,
      1735328473,
      2368359562,
      4294588738,
      2272392833,
      1839030562,
      4259657740,
      2763975236,
      1272893353,
      4139469664,
      3200236656,
      681279174,
      3936430074,
      3572445317,
      76029189,
      3654602809,
      3873151461,
      530742520,
      3299628645,
      4096336452,
      1126891415,
      2878612391,
      4237533241,
      1700485571,
      2399980690,
      4293915773,
      2240044497,
      1873313359,
      4264355552,
      2734768916,
      1309151649,
      4149444226,
      3174756917,
      718787259,
      3951481745
    ];
    MD5_S = [
      7,
      12,
      17,
      22,
      7,
      12,
      17,
      22,
      7,
      12,
      17,
      22,
      7,
      12,
      17,
      22,
      5,
      9,
      14,
      20,
      5,
      9,
      14,
      20,
      5,
      9,
      14,
      20,
      5,
      9,
      14,
      20,
      4,
      11,
      16,
      23,
      4,
      11,
      16,
      23,
      4,
      11,
      16,
      23,
      4,
      11,
      16,
      23,
      6,
      10,
      15,
      21,
      6,
      10,
      15,
      21,
      6,
      10,
      15,
      21,
      6,
      10,
      15,
      21
    ];
  }
  function hexLE(x) {
    var s = "";
    for (var i = 0; i < 4; i++) {
      var b = x >>> i * 8 & 255;
      s += (b < 16 ? "0" : "") + b.toString(16);
    }
    return s;
  }
  function md5hex(input) {
    initMd5();
    var bytes = stringToUtf8Bytes(String(input));
    var bitLen = bytes.length * 8;
    bytes.push(128);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var lo = bitLen >>> 0;
    var hi = Math.floor(bitLen / 4294967296) >>> 0;
    bytes.push(lo & 255, lo >>> 8 & 255, lo >>> 16 & 255, lo >>> 24 & 255);
    bytes.push(hi & 255, hi >>> 8 & 255, hi >>> 16 & 255, hi >>> 24 & 255);
    var a0 = 1732584193, b0 = 4023233417 | 0, c0 = 2562383102 | 0, d0 = 271733878;
    var rotl = function(x, n) {
      return x << n | x >>> 32 - n | 0;
    };
    for (var off = 0; off < bytes.length; off += 64) {
      var M = [];
      for (var j = 0; j < 16; j++) {
        M[j] = bytes[off + j * 4] | bytes[off + j * 4 + 1] << 8 | bytes[off + j * 4 + 2] << 16 | bytes[off + j * 4 + 3] << 24;
      }
      var A = a0, B = b0, C = c0, D = d0;
      for (var i = 0; i < 64; i++) {
        var F, g;
        if (i < 16) {
          F = B & C | ~B & D;
          g = i;
        } else if (i < 32) {
          F = D & B | ~D & C;
          g = (5 * i + 1) % 16;
        } else if (i < 48) {
          F = B ^ C ^ D;
          g = (3 * i + 5) % 16;
        } else {
          F = C ^ (B | ~D);
          g = 7 * i % 16;
        }
        F = F + A + MD5_K[i] + M[g] | 0;
        A = D;
        D = C;
        C = B;
        B = B + rotl(F, MD5_S[i]) | 0;
      }
      a0 = a0 + A | 0;
      b0 = b0 + B | 0;
      c0 = c0 + C | 0;
      d0 = d0 + D | 0;
    }
    return hexLE(a0) + hexLE(b0) + hexLE(c0) + hexLE(d0);
  }
  var SBOX = null;
  function initAes() {
    if (SBOX) return;
    var sbox = new Array(256), inv = new Array(256), p = 1, q = 1;
    var rotl = function(x2, s) {
      return (x2 << s | x2 >>> 8 - s) & 255;
    };
    var mul = function(a, b) {
      var r = 0;
      while (b) {
        if (b & 1) r ^= a;
        a <<= 1;
        if (a & 256) a ^= 283;
        b >>= 1;
      }
      return r & 255;
    };
    do {
      p = (p ^ p << 1 ^ (p & 128 ? 27 : 0)) & 255;
      q = (q ^ q << 1) & 255;
      q = (q ^ q << 2) & 255;
      q = (q ^ q << 4) & 255;
      if (q & 128) q ^= 9;
      var x = q ^ rotl(q, 1) ^ rotl(q, 2) ^ rotl(q, 3) ^ rotl(q, 4);
      sbox[p] = (x ^ 99) & 255;
      inv[sbox[p]] = p;
    } while (p !== 1);
    sbox[0] = 99;
    inv[99] = 0;
    SBOX = sbox;
  }
  function hexToBytes(hex) {
    hex = String(hex).replace(/[^0-9a-fA-F]/g, "");
    var out = [];
    for (var i = 0; i < hex.length; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
    return out;
  }
  function bytesToHex(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
    return s.toUpperCase();
  }
  function stringToUtf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 128) out.push(c);
      else if (c < 2048) {
        out.push(192 | c >> 6, 128 | c & 63);
      } else {
        out.push(224 | c >> 12, 128 | c >> 6 & 63, 128 | c & 63);
      }
    }
    return out;
  }
  function aesExpandKey(key) {
    initAes();
    if (key.length !== 16) throw new Error("AES-128 key 必须是 16 字节");
    var w = key.slice();
    var rcon = 1;
    for (var i = 16; i < 176; i += 4) {
      var t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
      if (i % 16 === 0) {
        t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
        rcon = (rcon << 1 ^ (rcon & 128 ? 27 : 0)) & 255;
      }
      for (var j = 0; j < 4; j++) w.push(w[i - 16 + j] ^ t[j]);
    }
    return w;
  }
  function aesEncryptBlock(block, w) {
    var st = block.slice();
    var addRoundKey = function(round2) {
      for (var i = 0; i < 16; i++) st[i] ^= w[round2 * 16 + i];
    };
    var subBytes = function() {
      for (var i = 0; i < 16; i++) st[i] = SBOX[st[i]];
    };
    var shiftRows = function() {
      var t = st.slice();
      for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) st[c * 4 + r] = t[(c + r) % 4 * 4 + r];
    };
    var mixColumns = function() {
      for (var c = 0; c < 4; c++) {
        var a0 = st[c * 4], a1 = st[c * 4 + 1], a2 = st[c * 4 + 2], a3 = st[c * 4 + 3];
        var m = function(x) {
          var y = x << 1 & 255;
          return (y ^ (x & 128 ? 27 : 0)) & 255;
        };
        st[c * 4] = m(a0) ^ (m(a1) ^ a1) ^ a2 ^ a3;
        st[c * 4 + 1] = a0 ^ m(a1) ^ (m(a2) ^ a2) ^ a3;
        st[c * 4 + 2] = a0 ^ a1 ^ m(a2) ^ (m(a3) ^ a3);
        st[c * 4 + 3] = m(a0) ^ a0 ^ a1 ^ a2 ^ m(a3);
      }
    };
    addRoundKey(0);
    for (var round = 1; round <= 10; round++) {
      subBytes();
      shiftRows();
      if (round !== 10) mixColumns();
      addRoundKey(round);
    }
    return st;
  }
  function aesEcbEncryptHex(plain, keyBytes, noPad) {
    var bytes = typeof plain === "string" ? stringToUtf8Bytes(plain) : plain.slice();
    if (!noPad || bytes.length % 16) {
      var pad = 16 - bytes.length % 16;
      for (var i = 0; i < pad; i++) bytes.push(pad);
    }
    var w = aesExpandKey(keyBytes);
    var out = [];
    for (var off = 0; off < bytes.length; off += 16) {
      out = out.concat(aesEncryptBlock(bytes.slice(off, off + 16), w));
    }
    return bytesToHex(out);
  }
  function toQuery(obj) {
    return Object.keys(obj).map(function(k) {
      return k + "=" + obj[k];
    }).join("&");
  }
  function parseBody(body) {
    if (body === void 0 || body === null) return null;
    if (typeof body === "object") return body;
    try {
      return JSON.parse(String(body));
    } catch (e) {
      return null;
    }
  }
  function readSession(data) {
    if (!data || typeof data !== "object") return "";
    var v = data.sessionId || data.sessionID || data.token || "";
    return normalizeSession(v);
  }

  // scripts/qinlin-api.mjs
  var AES_KEY = false ? "" : "FBC213C4C7BEEBD2AA4EDBF0F681C41B";
  var K = {
    session: "session",
    keep: "aliveAt",
    born: "since",
    doors: "doors",
    doorsAt: "doorsAt",
    def: "def",
    hist: "history",
    nick: "nick",
    fav: "favs"
  };
  var SYNC_GAP = 1e3 * 60 * 30;
  var KEEP_GAP = 1e3 * 60 * 60 * 6;
  function clip(v) {
    if (v === void 0 || v === null) return "";
    if (typeof v === "object" && v.toHexString) return v.toHexString();
    return String(v);
  }
  function storageKey(key) {
    return (isMock() ? "qinlin.demo." : "qinlin.smsAuth.") + key;
  }
  function read(key, fallback) {
    var v;
    try {
      v = $persistentStore.read(storageKey(key));
    } catch (e) {
      throw new Error("无法读取 Loon 持久存储，请重新加载。");
    }
    return v === void 0 || v === null || v === "" ? fallback : v;
  }
  function write(key, value) {
    try {
      return $persistentStore.write(String(value), storageKey(key)) !== false;
    } catch (e) {
      return false;
    }
  }
  function writeVerified(key, value) {
    try {
      return write(key, value) && read(key, "") === value;
    } catch (e) {
      return false;
    }
  }
  function isMock() {
    var v = typeof $argument === "undefined" ? null : $argument;
    if (typeof v === "string" && /^[\[{]/.test(v.trim())) {
      try {
        v = JSON.parse(v);
      } catch (e) {
      }
    }
    if (Array.isArray(v)) v = v[0];
    if (v && typeof v === "object") v = v.demo;
    var raw = String(v).trim().toLowerCase();
    return !(raw === "false" || /(^|[&,;\s])demo\s*=\s*false(?:$|[&,;\s])/.test(raw));
  }
  function commonHeaders(token) {
    var h = {
      "User-Agent": "Dart/3.8 (dart:io)",
      "qversioncode": "3146",
      "qchannel": "google",
      "qplatform": "0",
      "qvendor": "xiaomi"
    };
    if (token) h.sessionId = token;
    return h;
  }
  function saveSession(sid, nickname, mobile) {
    if (!logout().ok) return false;
    if (!isMock() && (!mobile || !writeVerified("profile", md5hex("qinlin.favs:" + mobile)))) return false;
    write(K.keep, String(Date.now()));
    write(K.born, String(Date.now()));
    if (nickname) write(K.nick, String(nickname));
    return writeVerified(K.session, normalizeSession(sid));
  }
  function loginWithSms(mobile, code) {
    mobile = String(mobile || "").trim();
    code = String(code || "").trim();
    if (!/^\d{11}$/.test(mobile)) return Promise.resolve({ ok: false, msg: "手机号格式不对" });
    if (!/^\d{4,8}$/.test(code)) return Promise.resolve({ ok: false, msg: "验证码不完整" });
    if (!AES_KEY) return Promise.resolve({ ok: false, msg: "缺少 AES 密钥，无法加密手机号" });
    var req;
    try {
      req = loginRequest(mobile, code, md5hex, Date.now(), AES_KEY);
    } catch (e) {
      return Promise.resolve({ ok: false, msg: "加密失败：" + e.message });
    }
    var q = { sessionId: "", mobile };
    for (var k in req.query) if (k !== "sessionId") q[k] = req.query[k];
    var url = GW + "/app/v1/login?" + toQuery(q);
    var headers = commonHeaders("");
    headers["Content-Type"] = "application/json; charset=utf-8";
    headers.appChannel = String(APP_CHANNEL);
    return new Promise(function(resolve) {
      var timer = setTimeout(function() {
        resolve({ ok: false, msg: "登录超时" });
      }, 15e3);
      try {
        $httpClient.post({ url, headers, body: JSON.stringify(req.body) }, function(err, resp, data) {
          clearTimeout(timer);
          if (err) return resolve({ ok: false, msg: "网络错误：" + (err.error || err.message || err) });
          var text = clip(data);
          var parsed = parseBody(text) || {};
          var sid = parsed.code === 0 ? readSession(parsed.data) : "";
          if (sid) {
            if (!saveSession(sid, parsed.data.nickName || parsed.data.nickname, mobile)) {
              return resolve({ ok: false, msg: "无法保存登录状态，请检查 Loon 持久存储。" });
            }
            return resolve({ ok: true, msg: "绑定成功" });
          }
          resolve({
            ok: false,
            code: parsed.code,
            msg: parsed.message || (parsed.code === 401 ? "验证码错误或已过期" : "登录失败")
          });
        });
      } catch (e) {
        clearTimeout(timer);
        resolve({ ok: false, msg: "请求构造失败：" + e.message });
      }
    });
  }
  function logout(expired) {
    if (!writeVerified(K.session, "")) return { ok: false, msg: "无法清除本地登录状态" };
    [K.keep, K.born, K.doors, K.doorsAt, K.def, K.hist, K.nick, "profile"].forEach(function(key) {
      write(key, "");
    });
    if (!isMock()) write(K.fav, "");
    write("sessionExpired", expired === true ? "401" : "");
    return { ok: true };
  }

  // src/actions.mjs
  function queryParams(url) {
    var body = /* @__PURE__ */ Object.create(null);
    var i = url.indexOf("?");
    if (i === -1) return body;
    url.slice(i + 1).split("&").forEach(function(pair) {
      if (!pair) return;
      var key = pair.split("=")[0], value = pair.slice(key.length + 1);
      try {
        body[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, " "));
      } catch (e) {
        body[key] = value;
      }
    });
    return body;
  }
  function reply(status, payload) {
    $done({ response: {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff"
      },
      body: JSON.stringify(payload)
    } });
  }
  function runAction(handler) {
    function failed(e) {
      return reply(200, { ok: false, msg: "脚本异常：" + (e && e.message ? e.message : e) });
    }
    try {
      var req = $request, url = String(req.url || "");
      var pluginHost = false ? "door.test" : "door.test";
      var target = /^(https?:\/\/[^/?#]+)(\/api\/[a-z]+)(?:\?.*)?$/.exec(url);
      var headers = /* @__PURE__ */ Object.create(null);
      Object.keys(req.headers || {}).forEach(function(k) {
        headers[k.toLowerCase()] = req.headers[k];
      });
      var origin = headers.origin, method = String(req.method || "GET").toUpperCase();
      if (!target || target[1].split("//")[1] !== pluginHost || origin !== void 0 && origin !== target[1] || headers["sec-fetch-site"] === "cross-site") {
        return reply(403, { ok: false, msg: "仅允许本插件页面访问" });
      }
      if (!(method === "GET" && target[2] === "/api/state")) {
        if (method !== "POST") return reply(405, { ok: false, msg: "请使用 POST" });
        if (origin !== target[1]) return reply(403, { ok: false, msg: "缺少同源页面来源" });
        if (!/^application\/json(?:\s*;|$)/i.test(headers["content-type"] || "")) {
          return reply(415, { ok: false, msg: "请使用 JSON 请求" });
        }
      }
      var body = queryParams(url), posted = parseBody(req.body);
      if (posted && typeof posted === "object") Object.keys(posted).forEach(function(k) {
        if (body[k] === void 0) body[k] = posted[k];
      });
      var result = handler(body);
      if (result && typeof result.then === "function") {
        return result.then(function(data) {
          return reply(200, data);
        }, failed);
      }
      return reply(200, result);
    } catch (e) {
      return failed(e);
    }
  }
  function login(body) {
    if (isMock()) {
      if (String(body.code) !== "123456") return { ok: false, msg: "演示模式验证码是 123456" };
      if (!saveSession("demo")) return { ok: false, msg: "无法保存登录状态，请检查 Loon 持久存储。" };
      return { ok: true, msg: "演示登录成功" };
    }
    return loginWithSms(body.mobile, body.code);
  }

  // <stdin>
  runAction(login);
})();
