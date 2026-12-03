(() => {
  // scripts/qinlin-core.mjs
  var SALT = "qiAnlPinP";
  var GW = "https://mobileapi3.qinlinkeji.com/api";
  var VERSION = "5.2.6";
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
  function firstString(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = keys[i].split(".").reduce(function(o, k) {
        return o == null ? o : o[k];
      }, obj);
      if (v !== void 0 && v !== null && String(v).trim() !== "") return String(v).trim();
    }
    return "";
  }
  function normDoor(d, fallbackGroup) {
    if (!d || typeof d !== "object") return null;
    var doorId = firstString(d, ["doorControlId", "doorId", "id", "doorControlID", "doorcontrolid"]);
    var commId = firstString(d, ["communityId", "communityID", "communityid", "community.id"]);
    if (!doorId || !commId) return null;
    var name = firstString(d, ["doorName", "doorControlName", "name", "doorAlias", "alias", "remark"]) || "门 " + doorId;
    var usefor = firstString(d, ["doorControlUsefor", "useFor", "type"]);
    var group = firstString(d, ["_group"]) || fallbackGroup;
    var type = "";
    if (usefor === "01" || group === "gate") type = "gate";
    else if (usefor === "02" || group === "building") type = "building";
    else if (group === "custom") type = "custom";
    else type = "other";
    return {
      id: doorId,
      communityId: commId,
      name,
      type,
      community: firstString(d, ["communityName", "community.name"]),
      sub: firstString(d, ["buildingName", "unitName", "address"])
    };
  }
  function readCommunities(root) {
    var out = [], seen = {};
    function visit(v, depth) {
      if (!v || depth > 6) return;
      if (Array.isArray(v)) {
        v.forEach(function(x) {
          visit(x, depth + 1);
        });
        return;
      }
      if (typeof v !== "object") return;
      var id = v.communityId !== void 0 ? v.communityId : v.communityID;
      if (id !== void 0 && id !== null && String(id).trim() !== "" && String(id) !== "0") {
        var k = String(id);
        if (!seen[k]) {
          seen[k] = 1;
          out.push(k);
        }
      }
      Object.keys(v).forEach(function(k2) {
        visit(v[k2], depth + 1);
      });
    }
    var node = root;
    if (typeof node === "string") node = parseBody(node);
    visit(node, 0);
    return out;
  }
  function normalizeDoors(data) {
    var root = data && data.data !== void 0 ? data.data : data;
    if (!root || typeof root !== "object") return [];
    var groups = [
      ["common", ["commonlyUsedDoor", "userDoorDTOS", "userDoorDTOs", "userDoorList"]],
      ["gate", ["gateDoorList"]],
      ["building", ["buildingDoorList"]],
      ["custom", ["customDoorList"]]
    ];
    var seen = {};
    var out = [];
    groups.forEach(function(g) {
      g[1].forEach(function(key) {
        var arr = root[key];
        if (!Array.isArray(arr)) return;
        arr.forEach(function(d) {
          var n = normDoor(d, g[0]);
          if (!n) return;
          var k = n.communityId + "/" + n.id;
          if (seen[k]) return;
          seen[k] = 1;
          if (n.type === "other" && g[0] === "common") {
            var u = String(d.doorControlUsefor || d.useFor || "");
            n.type = u === "01" ? "gate" : u === "02" ? "building" : "common";
          }
          if (n.sub) n.name = n.name;
          out.push(n);
        });
      });
    });
    return out;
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
  function clip(v) {
    if (v === void 0 || v === null) return "";
    if (typeof v === "object" && v.toHexString) return v.toHexString();
    return String(v);
  }
  function storageKey(key) {
    return (isMock() ? "qinlin.demo." : "qinlin.smsAuth.") + key;
  }
  function read(key, fallback) {
    try {
      var v = $persistentStore.read(storageKey(key));
      return v === void 0 || v === null || v === "" ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }
  function write(key, value) {
    try {
      $persistentStore.write(String(value), storageKey(key));
    } catch (e) {
    }
  }
  function readJSON(key, fallback) {
    try {
      var t = read(key, "");
      if (!t) return fallback;
      var v = JSON.parse(t);
      return v === null || v === void 0 ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try {
      write(key, JSON.stringify(value));
    } catch (e) {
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
  function favorites() {
    var f = readJSON(K.fav, []);
    return Array.isArray(f) ? f.filter(function(x) {
      return x && x.id && x.communityId;
    }) : [];
  }
  function mockDoors() {
    return [
      { id: "1000001", communityId: "1234", name: "小区北门", type: "gate", community: "演示花园", sub: "主入口" },
      { id: "1000002", communityId: "1234", name: "小区南门", type: "gate", community: "演示花园", sub: "车库侧" },
      { id: "1000003", communityId: "1234", name: "3 栋 2 单元", type: "building", community: "演示花园", sub: "本层入户" },
      { id: "1000004", communityId: "1234", name: "地下车库门", type: "custom", community: "演示花园", sub: "" }
    ];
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
  function multipartBody(fields, boundary) {
    var out = "";
    Object.keys(fields).forEach(function(name) {
      out += "--" + boundary + "\r\n";
      out += 'Content-Disposition: form-data; name="' + name + '"\r\n\r\n';
      out += String(fields[name]) + "\r\n";
    });
    out += "--" + boundary + "--\r\n";
    return out;
  }
  function signedPost(path, biz, opt) {
    opt = opt || {};
    var nowMs = Date.now();
    var noSession = opt.sessionId === "";
    var token = noSession ? "" : normalizeSession(opt.sessionId || getSession());
    var signed = signParams(biz || {}, token, md5hex, nowMs);
    var mode = opt.mode || "json";
    var q = { sessionId: token };
    for (var k in signed) q[k] = signed[k];
    var url = GW + path + "?" + toQuery(q);
    var headers = commonHeaders(token);
    var body = "";
    if (mode === "json") {
      headers["Content-Type"] = "application/json; charset=utf-8";
      body = JSON.stringify(signed);
    } else if (mode === "multipart") {
      var boundary = "qinlin-open-" + randomDigits(6) + Date.now().toString(36);
      headers["Content-Type"] = "multipart/form-data; boundary=" + boundary;
      body = multipartBody(signed, boundary);
    }
    if (opt.body !== void 0) body = opt.body;
    return new Promise(function(resolve) {
      var timer = setTimeout(function() {
        resolve({ code: -2, ok: false, msg: "网络超时" });
      }, opt.timeout || 15e3);
      try {
        $httpClient.post({ url, headers, body }, function(err, resp, data) {
          clearTimeout(timer);
          if (err) return resolve({ code: -1, ok: false, msg: "网络错误：" + (err.error || err.message || err) });
          var text = clip(data);
          var parsed = parseBody(text);
          var code = parsed && parsed.code !== void 0 ? parsed.code : -3;
          resolve({
            code,
            ok: code === 0,
            data: parsed ? parsed.data : null,
            msg: parsed && (parsed.message || parsed.msg) || "",
            raw: text,
            status: resp && resp.status
          });
        });
      } catch (e) {
        clearTimeout(timer);
        resolve({ code: -4, ok: false, msg: "请求构造失败：" + e.message });
      }
    });
  }
  function fetchDoors() {
    var sid = getSession();
    if (!sid) return Promise.resolve({ ok: false, code: "NO_SESSION", msg: "未绑定会话", doors: [] });
    return signedPost("/app/user/v2/communityInfo", { method: "communityInfo" }, { sessionId: sid, mode: "json", timeout: 18e3 }).then(function(r) {
      if (getSession() !== sid || r.code === 401 || /登录/.test(r.msg || "")) return { fail: "NO_SESSION" };
      if (!r.ok) return { fail: r.msg || "小区列表请求失败" };
      var communities = readCommunities(r.data);
      if (!communities.length) return { fail: r.msg || "没有查到小区列表" };
      return Promise.all(communities.map(function(cid) {
        return signedPost("/app/user/v2/queryAllUserDoorByCache", { communityId: String(cid) }, { sessionId: sid, mode: "multipart", timeout: 18e3 }).then(function(d) {
          if (d.code === 401) return { auth: true };
          if (!d.ok) return { err: d.msg, doors: [] };
          return { doors: normalizeDoors(d.data).map(function(x) {
            if (!x.communityId) x.communityId = String(cid);
            return x;
          }) };
        });
      })).then(function(list) {
        if (list.some(function(x) {
          return x.auth;
        })) return { fail: "NO_SESSION" };
        var seen = {}, doors = [];
        list.forEach(function(x) {
          (x.doors || []).forEach(function(d) {
            var k = d.communityId + "/" + d.id;
            if (!seen[k]) {
              seen[k] = 1;
              doors.push(d);
            }
          });
        });
        if (!doors.length) return { fail: list[0] && list[0].err || "门列表为空" };
        return { doors };
      });
    }).then(function(res) {
      if (res.fail === "NO_SESSION" || getSession() !== sid) {
        if (getSession() === sid) logout();
        return { ok: false, code: "NO_SESSION", msg: "会话失效，请重新绑定", doors: [] };
      }
      if (res.fail) {
        write(K.doors, "");
        write(K.doorsAt, "");
        return { ok: false, msg: res.fail, doors: [] };
      }
      writeJSON(K.doors, { owner: md5hex(sid), doors: res.doors });
      write(K.doorsAt, String(Date.now()));
      var alive = {};
      res.doors.forEach(function(d) {
        alive[d.communityId + "/" + d.id] = 1;
      });
      var fv = favorites().filter(function(x) {
        return alive[x.communityId + "/" + x.id];
      });
      writeJSON(K.fav, fv);
      var oldDef = readJSON(K.def, null);
      if (!oldDef) writeJSON(K.def, { id: res.doors[0].id, communityId: res.doors[0].communityId });
      return { ok: true, doors: res.doors, msg: "" };
    });
  }
  function logout() {
    Object.keys(K).forEach(function(k) {
      write(K[k], "");
    });
    return { ok: true };
  }
  function syncDemo() {
    write(K.doorsAt, String(Date.now()));
    return { ok: true, doors: mockDoors() };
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
  function sync() {
    return isMock() ? syncDemo() : fetchDoors();
  }

  // <stdin>
  runAction(sync);
})();
