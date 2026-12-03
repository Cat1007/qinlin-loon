(() => {
  // scripts/qinlin-core.mjs
  function normalizeSession(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (s.toLowerCase().indexOf("app:") !== 0) s = "app:" + s;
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
  function readJSON(key, fallback) {
    var t = read(key, "");
    if (!t) return fallback;
    try {
      var v = JSON.parse(t);
      return v === null || v === void 0 ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }
  function getSession() {
    return normalizeSession(read(K.session, ""));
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
  function favoriteKey(sid) {
    if (isMock()) return K.fav;
    if (!sid) return "";
    var profile = read("profile", "");
    return profile ? "favs." + profile : K.fav;
  }
  function favorites(key) {
    var f = key ? readJSON(key, []) : [];
    return Array.isArray(f) ? f.filter(function(x) {
      return x && x.id && x.communityId;
    }) : [];
  }
  function visibleFavorites(prefs, doors) {
    var allowed = new Set(doors.map(function(d) {
      return d.communityId + "/" + d.id;
    }));
    return prefs.filter(function(d) {
      return allowed.has(d.communityId + "/" + d.id);
    });
  }
  function toggleFavorite(doorId, communityId, on) {
    var sid = getSession(), prefKey = favoriteKey(sid);
    if (!prefKey) return { ok: false, code: "NO_SESSION", msg: "请先登录" };
    var doors = cachedDoors(sid);
    if (on && !doors.some(function(d) {
      return d.id === doorId && d.communityId === communityId;
    })) return { ok: false, msg: "不在当前门列表，请重新同步" };
    var f = favorites(prefKey);
    var key = communityId + "/" + doorId;
    var idx = f.map(function(x) {
      return x.communityId + "/" + x.id;
    }).indexOf(key);
    if (on && idx < 0) {
      if (f.length >= 12) {
        var visible = visibleFavorites(f, doors);
        if (visible.length >= 12) return { ok: false, msg: "收藏上限 12 个" };
        f.splice(f.findIndex(function(item) {
          return visible.indexOf(item) < 0;
        }), 1);
      }
      f.push({ id: String(doorId), communityId: String(communityId) });
    } else if (!on && idx >= 0) {
      f.splice(idx, 1);
    }
    if (!writeVerified(prefKey, JSON.stringify(f))) return { ok: false, msg: "收藏未保存，请检查 Loon 持久存储。" };
    return { ok: true, favorites: visibleFavorites(f, doors) };
  }
  function mockDoors() {
    return [
      { id: "1000001", communityId: "1234", name: "小区北门", type: "gate", community: "演示花园", sub: "主入口" },
      { id: "1000002", communityId: "1234", name: "小区南门", type: "gate", community: "演示花园", sub: "车库侧" },
      { id: "1000003", communityId: "1234", name: "3 栋 2 单元", type: "building", community: "演示花园", sub: "本层入户" },
      { id: "1000004", communityId: "1234", name: "地下车库门", type: "custom", community: "演示花园", sub: "" }
    ];
  }
  function cachedDoors(sid) {
    if (isMock()) return mockDoors();
    if (!sid) return [];
    var cache = readJSON(K.doors, null);
    return cache && cache.owner === md5hex(sid) && Array.isArray(cache.doors) ? cache.doors : [];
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
  function fav(body) {
    return toggleFavorite(String(body.doorId || ""), String(body.communityId || ""), !!body.on);
  }

  // <stdin>
  runAction(fav);
})();
