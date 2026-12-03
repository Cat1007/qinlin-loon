/* 亲邻开门 · 极简版
 * 只有一个页面：门列表 + 一套按钮。多出来的东西全部砍掉。
 * 后端一律走本机虚拟域名 http://door.test/api/*，由 Loon 脚本在本地接管：
 *   GET  /api/state  → { session, doors, defaultDoorId }
 *   POST /api/open   → { doorId, communityId }
 *   POST /api/sms    → { mobile }
 *   POST /api/login  → { mobile, code }
 *   POST /api/default→ { doorId, communityId }
 *   POST /api/sync   → 重新拉门列表
 */
(function () {
  'use strict';

  var API = '/api/';   // 所有接口均由当前源的 Loon 规则接管。

  var app = document.getElementById('app');

  var S = {
    loading: true,
    state: null,
    doors: [],
    busy: '',
    syncStatus: '',
    syncNote: '',
    sheet: false,
    step: 'mobile',
    mobile: '',
    code: '',
    err: '',
    submitting: false,
    toast: null
  };

  /* 收藏 = 本机偏好，存在 Loon 持久存储里（不是 localStorage，
     这样换设备只要还是同一个 Loon 配置就还在） */
  function favSet(list) {
    var m = {};
    (list || []).forEach(function (d) { m[d.communityId + '/' + d.id] = 1; });
    return m;
  }
  function keyOf(d) { return d.communityId + '/' + d.id; }

  var TYPE = { gate: '小区大门', building: '单元门', custom: '自定义', common: '常用', other: '门禁' };

  var ICO = Object.create(null);
  ['gate', 'building', 'custom', 'common', 'power', 'key', 'star', 'refresh', 'swap'].forEach(function (name) {
    ICO[name] = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="/ui.svg#' + name + '"></use></svg>';
  });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 手机号和验证码只放在发往本地接口的 POST 请求体中。 */
  function api(path, payload) {
    var opt = {
      method: payload ? 'POST' : 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: { 'Accept': 'application/json' }
    };
    if (payload) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(payload);
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;
    if (ctrl) { opt.signal = ctrl.signal; timer = setTimeout(function () { ctrl.abort(); }, path === 'sync' ? 29000 : 16000); }
    return fetch(API + path, opt)
      .then(function (r) { return r.text(); })
      .then(function (t) {
        if (timer) clearTimeout(timer);
        try { return JSON.parse(t); }
        catch (e) { return { ok: false, msg: '返回不是 JSON（' + String(t).slice(0, 60) + '）' }; }
      })
      .catch(function (e) {
        if (timer) clearTimeout(timer);
        return { ok: false, msg: '请求失败：' + ((e && e.message) || '网络错误') };
      });
  }

  /* ---------- 提示 ---------- */
  var toastTimer = null;
  function toast(text, kind) {
    S.toast = { text: text, kind: kind || '' };
    paint();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { S.toast = null; paint(); }, kind === 'bad' ? 3000 : 1600);
  }

  function buzz(p) {
    if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} }
  }

  /* ---------- 视图 ---------- */
  function header(state) {
    var ok = !!state.session;
    return (
      '<header class="head">' +
        '<div>' +
          '<div class="brand"><span class="led' + (ok ? ' on' : '') + '"></span>' + (state.mode === 'mock' ? '演示' : '亲邻开门') + '</div>' +
          '<h1>开门</h1>' +
        '</div>' +
        (ok
          ? '<button class="mini" id="btn-account" aria-label="账号"><span class="mask mono">' + esc(state.maskedSession || '已绑定') + '</span>' + ICO.swap + '</button>'
          : '<button class="mini accent" id="btn-bind">登录</button>') +
      '</header>'
    );
  }

  /* 列表行：整行都是开门热区，星标浮在右上角（不占独立列） */
  function doorRow(d, state) {
    var on = S.busy === d.id;
    var fav = !!favSet(state.favorites)[keyOf(d)];
    var meta = [TYPE[d.type] || '', d.sub || ''].filter(Boolean).join(' · ') || '点按开门';
    return (
      '<button class="door' + (on ? ' busy' : '') + '" data-open="' + esc(d.id) + '" data-comm="' + esc(d.communityId) + '"' +
        ' aria-disabled="' + (on || !!S.busy ? 'true' : 'false') + '">' +
        '<span class="ico" aria-hidden="true">' + (ICO[d.type] || ICO.common) + '</span>' +
        '<span class="txt">' +
          '<span class="n">' + esc(d.name) + '</span>' +
          '<span class="m">' + esc(meta) + '</span>' +
        '</span>' +
        '<span class="go" aria-hidden="true">' + (on ? '<span class="spin"></span>' : ICO.power) + '</span>' +
        starBtn(d, fav, 'corner') +
      '</button>'
    );
  }

  /* 宫格瓦片：大图标 + 名称，整块都是热区 */
  function doorTile(d, state) {
    var on = S.busy === d.id;
    var fav = !!favSet(state.favorites)[keyOf(d)];
    return (
      '<button class="tilehit' + (on ? ' busy' : '') + '" data-open="' + esc(d.id) + '" data-comm="' + esc(d.communityId) + '"' +
        ' aria-disabled="' + (on || !!S.busy ? 'true' : 'false') + '">' +
        '<span class="tileico" aria-hidden="true">' + (on ? '<span class="spin lg"></span>' : (ICO[d.type] || ICO.common)) + '</span>' +
        '<span class="tilename">' + esc(d.name) + '</span>' +
        '<span class="tilesub">' + esc(TYPE[d.type] || '') + '</span>' +
        starBtn(d, fav, 'corner') +
      '</button>'
    );
  }

  /* 星标：叠在卡片右上角，44×44 的隐形热区；未收藏=空心灰，已收藏=实心金 */
  function starBtn(d, fav, where) {
    return '<span class="star' + (fav ? ' on' : '') + ' ' + (where === 'corner' ? 'corner' : '') + '"' +
      ' data-fav="' + esc(d.id) + '" data-comm="' + esc(d.communityId) + '"' +
      ' role="button" tabindex="0"' +
      ' aria-pressed="' + (fav ? 'true' : 'false') + '"' +
      ' aria-label="' + (fav ? '取消常用' : '设为常用') + '">' +
      '<span class="starbg" aria-hidden="true">' + ICO.star + '</span></span>';
  }

  function body(state) {
    if (!state.session) {
      return (
        '<div class="empty">' +
          '<span class="emptyico">' + ICO.key + '</span>' +
          (S.syncStatus === 'expired'
            ? '<p class="big">需要重新登录</p><p class="sub" role="alert">' + esc(S.syncNote) + '</p>'
            : '<p class="big">登录一次，从此点开就走</p><p class="sub">用本人手机号验证，登录会话保存在本机 Loon，不会返回给网页。</p>') +
          '<button class="primary" id="btn-bind">用手机号登录</button>' +
        '</div>'
      );
    }
    if (S.loading) {
      return '<div class="grid"><div class="sk tile"></div><div class="sk tile"></div><div class="sk tile"></div><div class="sk tile"></div></div>';
    }
    var list = state.doors || [];
    var pending = S.syncStatus === 'pending';
    var failed = S.syncStatus === 'failed';
    var synced = S.syncStatus === 'done' || state.doorsFetchedAt;
    var retry = failed || !!S.syncNote;
    var syncButton = '<button class="' + (list.length ? 'mini' : 'primary') + '" id="btn-sync"' + (pending ? ' disabled' : '') + '>' +
      (pending ? '同步中…' : retry ? '重试同步' : synced ? '重新同步' : '同步门列表') + '</button>';
    if (!list.length) {
      var title = pending ? '正在同步门列表' : failed ? '门列表同步失败' : S.syncNote ? '门列表未完全同步' : synced ? '暂无已授权的门' : '尚未同步门列表';
      var detail = S.syncNote || (pending ? '正在查询此账号已授权的门。' : synced ? '本次同步未找到此账号已授权的门。' : '从云端同步一次门列表。');
      return '<div class="empty"><p class="big">' + title + '</p><p class="sub" role="status">' + esc(detail) + '</p>' + syncButton + '</div>';
    }
    var favs = favSet(state.favorites);
    var mine = list.filter(function (d) { return favs[keyOf(d)]; });
    var rest = list.filter(function (d) { return !favs[keyOf(d)]; });
    var html = S.syncNote ? '<p class="err" role="status">' + (failed ? '门列表同步失败：' : '') + esc(S.syncNote) + '</p>' : '';

    if (mine.length) {
      html += '<div class="split"><span>常用</span><span>' + mine.length + (rest.length ? '' : ' · 全部门') + '</span></div>';
      html += '<div class="grid">' + mine.map(function (d) { return doorTile(d, state); }).join('') + '</div>';
    } else if (rest.length) {
      html += '<div class="split"><span>全部门</span><span>' + rest.length + '</span></div>';
    }

    if (rest.length) {
      if (mine.length) html += '<div class="split"><span>其他门</span><span>' + rest.length + '</span></div>';
      html += '<div class="list">' + rest.map(function (d) { return doorRow(d, state); }).join('') + '</div>';
    }

    return html + '<p class="foot"><span class="led on"></span>点星星设为常用 · 每 6 小时后台续期 ' + syncButton + '</p>';
  }

  function loginSheet() {
    if (!S.sheet) return '';
    var code = S.step === 'code';
    return (
      '<div class="sheet" id="sheet"><div class="card" role="dialog" aria-modal="true">' +
        '<h2>' + (code ? '输入验证码' : '手机号登录') + '</h2>' +
        '<p class="hint">' + (code ? '短信验证码已发到 ' + esc(S.mobile.slice(0, 3)) + '****' + esc(S.mobile.slice(7)) : '请输入本人亲邻账号绑定的手机号。') + '</p>' +
        (code ? '' : '<input id="f-mobile" class="input" type="tel" inputmode="numeric" maxlength="11" placeholder="11 位手机号" value="' + esc(S.mobile) + '">') +
        (code ? '<input id="f-code" class="input" type="tel" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="验证码" value="' + esc(S.code) + '">' : '') +
        '<p class="err">' + esc(S.err) + '</p>' +
        '<button class="primary" id="btn-submit"' + (S.submitting ? ' disabled' : '') + '>' + (S.submitting ? '请稍候…' : (code ? '登录' : '获取验证码')) + '</button>' +
        '<button class="text" id="btn-cancel">取消</button>' +
      '</div></div>'
    );
  }

  function paint() {
    var state = S.state || {};
    app.innerHTML = header(state) + body(state) + loginSheet() +
      (S.toast ? '<div class="toast ' + S.toast.kind + '">' + esc(S.toast.text) + '</div>' : '');
    var f = document.getElementById('f-mobile') || document.getElementById('f-code');
    if (f) setTimeout(function () { f.focus(); }, 80);
  }

  /* ---------- 动作 ---------- */
  function refresh() {
    var version = syncVersion;
    return api('state').then(function (r) {
      if (version !== syncVersion) return r;
      if (r && r.session !== undefined) {
        S.state = r;
        S.doors = r.doors || [];
        S.loading = false;
      } else {
        S.loading = false;
        if (r && r.msg) toast(r.msg, 'bad');
        S.state = S.state || { session: '' };
      }
      paint();
      return r;
    });
  }

  // 换号后仍在途的旧同步不能覆盖新会话；同一会话连点只发一个请求。
  var syncVersion = 0;
  function syncDoors(newSession) {
    if (!newSession && S.syncStatus === 'pending') return;
    var version = ++syncVersion;
    S.syncStatus = 'pending'; S.syncNote = '';
    paint();
    function fail(r) {
      if (r && r.code === 'NO_SESSION') {
        S.syncStatus = 'expired'; S.syncNote = '会话已失效，请用本人手机号重新登录。';
        S.state = { mode: S.state && S.state.mode, session: '' }; S.doors = [];
        showLogin();
        toast(S.syncNote, 'bad');
      } else {
        S.syncStatus = 'failed'; S.syncNote = (r && r.msg) || '未能取得门列表，请重试。';
        paint();
      }
    }
    return api('sync', {}).then(function (r) {
      if (version !== syncVersion) return;
      if (!r || !r.ok) return fail(r);
      return refresh().then(function (state) {
        if (version !== syncVersion) return;
        if (!state || state.session === undefined) return fail(state);
        if (!state.session) return fail({ code: 'NO_SESSION' });
        S.syncStatus = 'done'; S.syncNote = r.msg || '';
        paint();
      });
    });
  }

  function open(doorId, communityId) {
    if (S.busy) return;
    var d = (S.doors || []).filter(function (x) { return x.id === doorId; })[0] || { name: '门' };
    S.busy = doorId;
    paint();
    buzz(12);
    api('open', { doorId: doorId, communityId: communityId }).then(function (r) {
      S.busy = '';
      if (r.ok) { buzz([16, 40, 16]); toast('已开门 · ' + (r.door || d.name), 'ok'); }
      else if (r.code === 'NO_SESSION') { toast('会话失效，请重新登录', 'bad'); showLogin(); }
      else toast(r.msg || '开门失败', 'bad');
      paint();
    });
  }

  function showLogin() {
    S.sheet = true; S.step = 'mobile'; S.mobile = ''; S.code = ''; S.err = ''; S.submitting = false;
    paint();
  }

  function closeLogin() { S.sheet = false; paint(); }

  function submit() {
    if (S.submitting) return;
    S.err = '';
    if (S.step === 'mobile') {
      if (!/^\d{11}$/.test(S.mobile)) { S.err = '请输入 11 位手机号'; return paint(); }
      S.submitting = true; paint();
      api('sms', { mobile: S.mobile }).then(function (r) {
        S.submitting = false;
        if (r.ok) { S.step = 'code'; toast('验证码已发送', 'ok'); }
        else S.err = r.msg || '发送失败';
        paint();
      });
      return;
    }
    if (!/^\d{4,8}$/.test(S.code)) { S.err = '请输入验证码'; return paint(); }
    S.submitting = true; paint();
    api('login', { mobile: S.mobile, code: S.code }).then(function (r) {
      S.submitting = false;
      if (r.ok) {
        S.sheet = false;
        // 切换账号后不沿用上一账号的门；读取新状态前只显示同步进度。
        S.state = { mode: S.state && S.state.mode, session: 'bound', doors: [] }; S.doors = [];
        S.loading = false;
        toast('登录成功', 'ok');
        syncDoors(true);
      } else {
        S.err = r.msg || '登录失败';
        paint();
      }
    });
  }

  function toggleFav(id, comm) {
    var d = (S.doors || []).filter(function (x) { return x.id === id && x.communityId === comm; })[0];
    if (!d) return;
    var key = comm + '/' + id;
    var cur = (S.state.favorites || []).slice();
    var idx = cur.map(keyOf).indexOf(key);
    if (idx >= 0) cur.splice(idx, 1);
    else cur.push({ id: id, communityId: comm });
    S.state.favorites = cur;      // 先本地生效，手感不卡
    buzz(14);
    paint();
    api('fav', { doorId: id, communityId: comm, on: idx < 0 }).then(function (r) {
      if (!r || !r.ok) { toast((r && r.msg) || '收藏失败', 'bad'); refresh(); }
    });
  }

  /* ---------- 事件 ---------- */
  app.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-fav], [data-open], [id]') : null;
    if (!t) return;
    if (longPressed) { longPressed = false; ev.preventDefault(); ev.stopPropagation(); return; }
    if (t.dataset && t.dataset.fav) {
      ev.preventDefault(); ev.stopPropagation();
      return toggleFav(t.dataset.fav, t.dataset.comm);
    }
    if (t.dataset && t.dataset.open) { ev.preventDefault(); return open(t.dataset.open, t.dataset.comm); }
    switch (t.id) {
      case 'btn-bind': case 'btn-account': showLogin(); break;
      case 'btn-cancel': closeLogin(); break;
      case 'btn-submit': submit(); break;
      case 'btn-sync': syncDoors(); break;
    }
  });

  /* 收藏点按自带反馈，不再需要长按手势 */
  var longPressed = false;

  app.addEventListener('input', function (ev) {
    var t = ev.target;
    if (!t || !t.id) return;
    if (t.id === 'f-mobile') S.mobile = t.value.replace(/\D/g, '').slice(0, 11);
    if (t.id === 'f-code') S.code = t.value.replace(/\D/g, '').slice(0, 8);
  });

  app.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && (ev.target.id === 'f-mobile' || ev.target.id === 'f-code')) { ev.preventDefault(); submit(); }
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.dataset && ev.target.dataset.fav) {
      ev.preventDefault();
      toggleFav(ev.target.dataset.fav, ev.target.dataset.comm);
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && S.state && S.state.session && S.syncStatus !== 'pending') refresh();
  });

  refresh();
  paint();
})();
