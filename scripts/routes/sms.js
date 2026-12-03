(() => {
  // scripts/qinlin-core.mjs
  var GATEWAY2 = "https://gateway2.qinlinkeji.com/member";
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

  // scripts/qinlin-api.mjs
  var APP_ID = false ? "ql" : "gbDjIZQSOpCMX49P";
  var APP_SECRET = false ? "" : "OKFoQ9MmNXQtcyXROo4PnaFkfDPTHuDg";
  var SYNC_GAP = 1e3 * 60 * 30;
  var KEEP_GAP = 1e3 * 60 * 60 * 6;
  function clip(v) {
    if (v === void 0 || v === null) return "";
    if (typeof v === "object" && v.toHexString) return v.toHexString();
    return String(v);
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
  function sendSms(mobile) {
    mobile = String(mobile || "").trim();
    if (!/^\d{11}$/.test(mobile)) return Promise.resolve({ ok: false, msg: "手机号格式不对" });
    if (!APP_SECRET) return Promise.resolve({ ok: false, msg: "缺少短信签名密钥，请在插件设置里填入后重新安装" });
    var nowMs = Date.now();
    var nonce = randomDigits(4);
    var sign = md5hex("appid=" + APP_ID + "&mobile=" + mobile + "&nonce=" + nonce + "&timestamp=" + nowMs + "&version=v2&appsecret=" + APP_SECRET).toUpperCase();
    var q = {
      appid: APP_ID,
      mobile,
      nonce,
      timestamp: String(nowMs),
      version: "v2",
      sign
    };
    var url = GATEWAY2 + "/sms/sendSecurityCode?" + toQuery(q);
    return new Promise(function(resolve) {
      var timer = setTimeout(function() {
        resolve({ ok: false, msg: "发送超时" });
      }, 15e3);
      var headers = { "Content-Type": "application/json; charset=utf-8" };
      for (var k in q) headers[k] = q[k];
      $httpClient.post({ url, headers, body: JSON.stringify({ mobile }) }, function(err, resp, data) {
        clearTimeout(timer);
        if (err) return resolve({ ok: false, msg: "网络错误" });
        var p = parseBody(clip(data)) || {};
        var code = p.code;
        resolve({ ok: code === 0 || p.success === true, code, msg: p.message || p.msg || "" });
      });
    });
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
  function sms(body) {
    return isMock() ? { ok: true, msg: "演示模式：验证码填 123456" } : sendSms(body.mobile);
  }

  // <stdin>
  runAction(sms);
})();
