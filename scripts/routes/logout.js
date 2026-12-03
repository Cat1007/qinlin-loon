(() => {
  // scripts/qinlin-core.mjs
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

  // <stdin>
  runAction(logout);
})();
