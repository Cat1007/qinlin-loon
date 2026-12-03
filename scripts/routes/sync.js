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
  function recordId(value) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    var id = String(value).trim();
    return id && id !== "0" && id !== "null" ? id : "";
  }
  function normDoor(d, fallbackGroup, scopedId) {
    var doorId = recordId(d.doorControlId || d.doorControlID || d.doorcontrolid);
    if (!scopedId && fallbackGroup && !doorId) doorId = recordId(d.doorId || d.id);
    var declaredId = firstString(d, ["communityId", "communityID", "communityid", "community.id"]);
    var commId = scopedId || recordId(declaredId);
    if (!doorId || !commId || scopedId && declaredId && declaredId !== scopedId) return null;
    var name = firstString(d, ["doorControlName", "doorName", "name", "deviceName", "remarkName", "doorAlias", "alias", "remark"]) || "门 " + doorId;
    var usefor = firstString(d, ["doorControlUsefor", "useFor", "type"]);
    var group = firstString(d, ["_group"]) || fallbackGroup;
    var type = "other";
    if (usefor === "01") type = "gate";
    else if (usefor === "04" || usefor === "02") type = "building";
    else if (!usefor && (group === "gate" || group === "building" || group === "custom")) type = group;
    return {
      id: doorId,
      communityId: commId,
      name,
      type,
      community: firstString(d, ["communityName", "projectName", "community.name"]),
      sub: firstString(d, ["buildingName", "unitName", "address"])
    };
  }
  var doorGroups = /* @__PURE__ */ new Map([
    ["commonlyUsedDoor", "common"],
    ["userDoorDTOS", "common"],
    ["userDoorDTOs", "common"],
    ["userDoorList", "common"],
    ["gateDoorList", "gate"],
    ["buildingDoorList", "building"],
    ["customDoorList", "custom"]
  ]);
  function visitRecords(data, visit, groups) {
    var stack = [[data, ""]];
    while (stack.length) {
      var [node, group] = stack.pop();
      if (typeof node === "string" && /^\s*(?:\{|\[)/.test(node)) node = parseBody(node);
      if (!node || typeof node !== "object") continue;
      if (!Array.isArray(node)) visit(node, group);
      var keys = Object.keys(node);
      for (var i = keys.length - 1; i >= 0; i--) {
        var key = keys[i];
        stack.push([node[key], groups && groups.get(key) || group]);
      }
    }
  }
  function readCommunities(root) {
    var ids = /* @__PURE__ */ new Set();
    visitRecords(root, function(item) {
      var id = recordId(item.communityId || item.communityID);
      if (id) ids.add(id);
    });
    return Array.from(ids);
  }
  function normalizeDoors(data, communityId) {
    var scopedId = recordId(communityId), seen = /* @__PURE__ */ new Set(), doors = [];
    visitRecords(data, function(item, group) {
      var door = normDoor(item, group, scopedId);
      if (!door) return;
      var key = door.communityId + "/" + door.id;
      if (seen.has(key)) return;
      seen.add(key);
      doors.push(door);
    }, doorGroups);
    return doors;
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
    if (!opt.listQuery) {
      for (var k in signed) q[k] = signed[k];
    }
    var url = GW + path + "?" + toQuery(q);
    var headers = commonHeaders(opt.listQuery ? "" : token);
    var body = "";
    if (mode === "json") {
      headers["Content-Type"] = "application/json; charset=utf-8";
      body = JSON.stringify(opt.listQuery ? Object.assign({}, signed, { timestamp: nowMs }) : signed);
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
          if (err) return resolve({ code: -1, ok: false, msg: opt.listQuery ? "网络请求失败" : "网络错误：" + (err.error || err.message || err) });
          var text = clip(data);
          var parsed = parseBody(text);
          var code = parsed && parsed.code !== void 0 ? parsed.code : -3;
          var status = resp && Number(resp.status);
          if (typeof code === "string" && /^\d+$/.test(code)) code = Number(code);
          if (status === 401) code = 401;
          var ok = code === 0 && (!status || status >= 200 && status < 300);
          if (opt.listQuery) {
            ok = !!parsed && parsed.success !== false && (parsed.success === true || code === 0 || code >= 200 && code < 300);
            if (code >= 400 || status && (status < 200 || status >= 300)) ok = false;
          }
          resolve({
            code,
            ok,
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
    function query(path, fields, mode) {
      return signedPost("/app/user/v2/" + path, fields, { sessionId: sid, mode, listQuery: true, timeout: 8e3 });
    }
    function failure(stage, r) {
      return stage + "失败：" + (r.msg || "HTTP " + (r.status || "未知") + "，业务码 " + r.code);
    }
    return query("communityInfo", { method: "communityInfo" }, "json").then(function(r) {
      if (getSession() !== sid || r.code === 401) return { fail: "NO_SESSION" };
      if (!r.ok) return { fail: failure("查询小区", r) };
      return Promise.all(readCommunities(r.data).map(function(cid) {
        return query("queryUserDoorByCacheNew", { communityId: cid }, "multipart").then(function(d) {
          if (d.code === 401) return { auth: true };
          if (!d.ok) return { err: failure("查询门列表", d) };
          return { doors: normalizeDoors(d.data, cid) };
        });
      })).then(function(list) {
        if (list.some(function(x) {
          return x.auth;
        })) return { fail: "NO_SESSION" };
        var doors = [], failed = list.filter(function(x) {
          return x.err;
        });
        list.forEach(function(x) {
          (x.doors || []).forEach(function(d) {
            doors.push(d);
          });
        });
        if (failed.length && !doors.length) return { fail: failed[0].err };
        return { doors, msg: failed.length ? "部分小区未同步：" + failed[0].err : "" };
      });
    }).then(function(res) {
      if (res.fail === "NO_SESSION" || getSession() !== sid) {
        if (getSession() === sid) logout(true);
        return { ok: false, code: "NO_SESSION", msg: "会话失效，请重新绑定", doors: [] };
      }
      if (res.fail) {
        write(K.doors, "");
        write(K.doorsAt, "");
        return { ok: false, msg: res.fail, doors: [] };
      }
      writeJSON(K.doors, { owner: md5hex(sid), doors: res.doors });
      write(K.doorsAt, String(Date.now()));
      if (!res.msg) {
        var alive = new Set(res.doors.map(function(d) {
          return d.communityId + "/" + d.id;
        }));
        var oldDef = readJSON(K.def, null), first = res.doors[0];
        if (!oldDef || !alive.has(oldDef.communityId + "/" + oldDef.id)) {
          writeJSON(K.def, first ? { id: first.id, communityId: first.communityId } : null);
        }
      }
      return { ok: true, doors: res.doors, msg: res.msg };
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
