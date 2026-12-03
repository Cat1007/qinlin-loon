(function () {
  'use strict';

  var byId = function (id) { return document.getElementById(id); };
  var home = byId('home'), dialog = byId('login');
  var form = byId('login-form'), notice = byId('notice');
  var state = null, loading = true, loadError = '', busy = '', savingFav = '';
  var doorFeedback = new Map();
  var syncStatus = '', syncNote = '', syncVersion = 0, accountVersion = 0;
  var codeStep = false, submitting = false, opener = '', toastTimer, lastHome = '';
  var types = { gate: '小区大门', building: '单元门或楼栋门', custom: '自定义门', other: '其他' };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(name) {
    return '<svg class="ui-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/ui.svg#' + name + '"></use></svg>';
  }
  function keyOf(d) { return JSON.stringify([d.communityId, d.id]); }
  function api(path, payload) {
    var opt = { method: payload ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', headers: { Accept: 'application/json' } };
    if (payload) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(payload); }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer;
    if (ctrl) { opt.signal = ctrl.signal; timer = setTimeout(function () { ctrl.abort(); }, path === 'sync' ? 29000 : 16000); }
    return fetch('/api/' + path, opt).then(function (r) { return r.json(); }).catch(function () {
      return { ok: false, msg: '无法取得响应，请检查 Loon 连接后重试。' };
    }).finally(function () { clearTimeout(timer); });
  }
  function toast(text, bad) {
    clearTimeout(toastTimer);
    notice.className = bad ? 'bad' : '';
    notice.textContent = text;
    toastTimer = setTimeout(function () { notice.textContent = ''; }, bad ? 4200 : 2200);
  }
  function buzz() {
    if (typeof navigator.vibrate !== 'function' || !navigator.userActivation || !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate(12);
  }

  function door(d, fav) {
    var type = Object.prototype.hasOwnProperty.call(types, d.type) ? d.type : 'other';
    var attrs = ' data-key="' + esc(keyOf(d)) + '"';
    var meta = [types[type], d.community, d.sub].filter(Boolean).join(' · ');
    return '<div class="' + (fav ? 'tile' : 'row') + '" data-phase="idle"><button class="open" data-action="open"' + attrs + ' aria-label="开门：' + esc(d.name) + '" aria-disabled="false">' +
      '<span class="door-icon ' + type + '" aria-hidden="true">' + icon(type === 'other' ? 'key' : type) + '<span class="spin"></span><span class="check"></span></span>' +
      '<span class="door-copy"><span class="name">' + esc(d.name) + '</span><span class="meta">' + esc(meta) + '</span></span>' +
      '<span class="open-label">开门</span></button>' +
      '<button class="star" data-action="fav"' + attrs + ' aria-disabled="' + !!savingFav + '" aria-pressed="' + fav + '" aria-label="' + esc(d.name) + '，常用门禁">' + icon('star') + '</button></div>';
  }
  function group(title, doors, fav) {
    if (!doors.length) return '';
    return '<section class="group"><div class="section-head"><h2>' + title + '</h2><span class="count">' + doors.length + ' 个</span></div><div class="' + (fav ? 'tiles' : 'rows') + '">' +
      doors.map(function (d) { return door(d, fav); }).join('') + '</div></section>';
  }
  function button(action, text, style, disabled) {
    return '<button class="' + style + '" id="' + action + '"' + (disabled ? ' disabled' : '') + '>' + text + '</button>';
  }
  function empty(title, detail, action) {
    return '<section class="empty"><h2>' + title + '</h2><p>' + esc(detail) + '</p>' + action + '</section>';
  }
  function renderHome() {
    var html = '<header class="head"><div class="head-title"><h1>我的门禁</h1>' +
      (state && state.mode === 'mock' ? '<span class="badge">演示模式</span>' : '') + '</div>' +
      (state && state.session ? '<button id="account" class="account" aria-label="切换账号" title="切换账号">' + icon('account') + '</button>' : '') + '</header>';
    if (loading && !state) return html + '<p class="loading" role="status"><span class="spin"></span>正在读取门禁…</p>';
    if (!state) return html + empty('无法读取门禁', loadError, button('retry', '重新加载', 'primary'));
    var list = state.doors || [], pending = syncStatus === 'pending', failed = syncStatus === 'failed';
    if (!state.session) {
      var rejected = state.sessionExpired || syncStatus === 'expired';
      return html + empty(rejected ? '需要重新登录' : '连接你的门禁', state.sessionExpired ? '亲邻服务已拒绝上次登录（401），请重新验证手机号。' : syncNote || '使用亲邻账号绑定的手机号验证，登录信息只保存在本机 Loon。', button('bind', '用手机号登录', 'primary'));
    }
    var syncLabel = pending ? '正在同步…' : failed || syncNote ? '重试同步' : '同步门禁';
    if (!list.length) {
      var synced = syncStatus === 'done' || state.doorsFetchedAt;
      return html + empty(pending ? '正在同步门禁' : failed ? '同步失败' : syncNote ? '门禁未完全同步' : synced ? '暂无授权门禁' : '获取门禁列表',
        syncNote || (pending ? '正在查询此账号有权使用的门禁。' : synced ? '未找到此账号可使用的门禁，授权更新后可重新同步。' : '从亲邻同步此账号已获授权的门禁。'), button('sync', syncLabel, 'primary', pending));
    }
    var favorites = new Set((state.favorites || []).map(keyOf));
    var mine = [], rest = [];
    list.forEach(function (d) { (favorites.has(keyOf(d)) ? mine : rest).push(d); });
    var lastSync = state.doorsFetchedAt ? new Date(state.doorsFetchedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    return html + group('常用门禁', mine, true) + group(mine.length ? '其他门禁' : '全部门禁', rest, false) +
      '<p class="footnote">点星标' + (mine.length ? '可调整常用门禁。' : '，将常用的门放在最前面。') + '</p>' +
      '<div class="sync-bar"><span>' + (lastSync ? '上次同步 ' + esc(lastSync) : '门禁列表') + '</span>' + button('sync', icon('refresh') + syncLabel, 'link', pending) + '</div>' +
      (syncNote ? '<p class="error" role="status">' + esc(syncNote) + '</p>' : '');
  }
  function paint() {
    var html = renderHome();
    if (html === lastHome) return;
    var active = home.contains(document.activeElement) ? document.activeElement : null;
    home.innerHTML = lastHome = html;
    if (busy || doorFeedback.size) updateDoorButtons();
    if (!active) return;
    var next = active.id ? byId(active.id) : Array.from(home.querySelectorAll('[data-action]')).find(function (b) {
      return b.dataset.action === active.dataset.action && b.dataset.key === active.dataset.key;
    });
    if (next) next.focus({ preventScroll: true });
  }

  function refresh() {
    var version = syncVersion;
    return api('state').then(function (r) {
      if (version !== syncVersion) return r;
      loading = false;
      if (r && r.session !== undefined) { state = r; loadError = ''; }
      else { loadError = r && r.msg || '无法读取账号状态。'; if (state) toast(loadError, true); }
      paint();
      return r;
    });
  }
  function expired() {
    ++accountVersion; ++syncVersion;
    state = { mode: state && state.mode, session: '' }; busy = ''; doorFeedback.clear(); byId('door-status').textContent = ''; savingFav = '';
    syncStatus = 'expired'; syncNote = '会话已失效，请用本人手机号重新登录。';
    paint(); showLogin('bind');
  }
  function syncDoors() {
    if (syncStatus === 'pending') return;
    var version = ++syncVersion;
    syncStatus = 'pending'; syncNote = ''; paint();
    function fail(r) {
      if (r && r.code === 'NO_SESSION') return expired();
      syncStatus = 'failed'; syncNote = r && r.msg || '同步失败，请重试。'; paint();
    }
    api('sync', {}).then(function (r) {
      if (version !== syncVersion) return;
      if (!r || !r.ok) return fail(r);
      refresh().then(function (s) {
        if (version !== syncVersion) return;
        if (!s || s.session === undefined) return fail(s);
        if (!s.session) return expired();
        syncStatus = 'done'; syncNote = r.msg || ''; paint();
        if (!syncNote) toast('门禁列表已同步');
      });
    });
  }
  function updateDoorButtons() {
    home.querySelectorAll('[data-action="open"]').forEach(function (b) {
      var phase = doorFeedback.get(b.dataset.key) || 'idle';
      var locked = String(!!busy || phase !== 'idle');
      if (b.getAttribute('aria-disabled') !== locked) b.setAttribute('aria-disabled', locked);
      if (b.parentNode.dataset.phase === phase) return;
      b.parentNode.dataset.phase = phase;
      var label = phase === 'idle' ? '开门' : phase === 'loading' ? '开门中' : '已开门';
      b.querySelector('.open-label').textContent = label;
      b.setAttribute('aria-label', label + '：' + b.querySelector('.name').textContent);
    });
  }
  function openDoor(d) {
    var key = keyOf(d), version = accountVersion;
    if (busy || doorFeedback.has(key)) return;
    busy = key; doorFeedback.set(key, 'loading');
    var started = performance.now();
    var request = api('open', { doorId: d.id, communityId: d.communityId });
    updateDoorButtons(); buzz();
    byId('door-status').textContent = d.name + '，开门中';
    request.then(function (r) {
      if (version !== accountVersion) return;
      busy = '';
      if (!r || !r.ok) {
        doorFeedback.delete(key); updateDoorButtons(); byId('door-status').textContent = '';
        if (r && r.code === 'NO_SESSION') return expired();
        return toast((r && r.msg) || '开门失败', true);
      }
      updateDoorButtons();
      // 快速回包只补足图标的显示时间，不延迟请求，也不锁住下一扇门。
      setTimeout(function () {
        if (version !== accountVersion) return;
        doorFeedback.set(key, 'success'); updateDoorButtons();
        byId('door-status').textContent = d.name + (state.mode === 'mock' ? '，模拟开门成功' : '，已开门');
        setTimeout(function () {
          if (version !== accountVersion) return;
          doorFeedback.delete(key); updateDoorButtons();
        }, 1500);
      }, Math.max(0, 180 - (performance.now() - started)));
    });
  }
  function toggleFav(d) {
    if (savingFav) return;
    var version = accountVersion, key = keyOf(d), prev = state.favorites || [];
    var add = !prev.some(function (f) { return keyOf(f) === key; });
    savingFav = key;
    state.favorites = add ? prev.concat([{ id: d.id, communityId: d.communityId }]) : prev.filter(function (f) { return keyOf(f) !== key; });
    buzz(); paint();
    api('fav', { doorId: d.id, communityId: d.communityId, on: add }).then(function (r) {
      if (version !== accountVersion) return;
      savingFav = '';
      state.favorites = r.ok ? (r.favorites || state.favorites) : prev;
      paint(); toast(r.ok ? (add ? '已加入常用门禁' : '已移出常用门禁') : r.msg || '未能保存收藏', !r.ok);
    });
  }

  function sizeSheet() {
    var vp = window.visualViewport;
    if (!dialog.open || !vp) return;
    dialog.style.setProperty('--visible-height', vp.height + 'px');
    dialog.style.setProperty('--keyboard-bottom', Math.max(0, window.innerHeight - vp.height - vp.offsetTop) + 'px');
  }
  function updateForm(error) {
    var demo = state && state.mode === 'mock';
    byId('login-title').textContent = codeStep ? '输入验证码' : state && state.session ? '切换账号' : '手机号登录';
    byId('login-hint').textContent = codeStep ? (demo ? '演示模式不发送短信，请输入 123456。' : '验证码已发送至 ' + form.mobile.value.replace(/^(\d{3})\d{4}/, '$1****')) :
      (demo ? '演示模式不发送短信，可填写示例手机号。' : '请输入本人亲邻账号绑定的手机号。');
    byId('mobile-field').hidden = codeStep; byId('code-field').hidden = !codeStep; byId('back').hidden = !codeStep;
    form.mobile.disabled = codeStep || submitting; form.code.disabled = !codeStep || submitting;
    byId('submit').disabled = byId('back').disabled = byId('cancel').disabled = submitting;
    byId('submit').textContent = submitting ? '请稍候…' : codeStep ? '登录' : '获取验证码';
    byId('login-error').textContent = error || '';
    (codeStep ? form.code : form.mobile).setAttribute('aria-invalid', String(!!error));
  }
  function focusField() { (codeStep ? form.code : form.mobile).focus(); }
  function showLogin(id) {
    if (dialog.open) return;
    opener = id; codeStep = false; submitting = false; form.reset(); updateForm();
    dialog.showModal(); sizeSheet(); focusField();
  }
  function closeLogin() {
    if (submitting) return;
    dialog.close(); form.reset();
    var target = byId(opener) || byId('account');
    if (target) target.focus({ preventScroll: true });
  }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (submitting) return;
    var mobile = form.mobile.value, code = form.code.value;
    if (!codeStep && !/^\d{11}$/.test(mobile)) { updateForm('请输入 11 位手机号'); return focusField(); }
    if (codeStep && !/^\d{4,8}$/.test(code)) { updateForm('请输入 4 至 8 位数字验证码'); return focusField(); }
    submitting = true; updateForm();
    api(codeStep ? 'login' : 'sms', codeStep ? { mobile: mobile, code: code } : { mobile: mobile }).then(function (r) {
      submitting = false;
      if (!r.ok) { updateForm(r.msg || '请求失败，请重试。'); return focusField(); }
      if (!codeStep) { codeStep = true; updateForm(); return focusField(); }
      ++accountVersion; busy = ''; doorFeedback.clear(); byId('door-status').textContent = ''; savingFav = ''; syncStatus = ''; syncNote = '';
      state = { mode: state && state.mode, session: 'bound', doors: [] };
      paint(); closeLogin(); syncDoors();
    });
  });
  form.addEventListener('input', function (ev) {
    ev.target.value = ev.target.value.replace(/\D/g, '');
    if (byId('login-error').textContent) updateForm();
  });
  byId('back').onclick = function () { codeStep = false; form.code.value = ''; updateForm(); focusField(); };
  byId('cancel').onclick = closeLogin;
  dialog.addEventListener('cancel', function (ev) { ev.preventDefault(); closeLogin(); });
  dialog.addEventListener('click', function (ev) { if (ev.target === dialog) closeLogin(); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', sizeSheet);
    window.visualViewport.addEventListener('scroll', sizeSheet);
  }

  home.addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return;
    if (b.id === 'account' || b.id === 'bind') return showLogin(b.id);
    if (b.id === 'retry') { loading = true; paint(); return refresh(); }
    if (b.id === 'sync') return syncDoors();
    var d = (state.doors || []).find(function (item) { return keyOf(item) === b.dataset.key; });
    if (d && b.dataset.action === 'fav') toggleFav(d);
    if (d && b.dataset.action === 'open') openDoor(d);
  });
  // 旧 WebKit 不支持 overscroll-behavior，仅在单指纵向拖过边界时拦截。
  if (!window.CSS || !CSS.supports('overscroll-behavior', 'none')) {
    var x, y, scroller;
    document.addEventListener('touchstart', function (ev) {
      scroller = ev.touches.length === 1 && ev.target.closest('.scroller');
      x = ev.touches[0].clientX; y = ev.touches[0].clientY;
    }, { passive: true });
    document.addEventListener('touchmove', function (ev) {
      if (ev.touches.length !== 1 || !ev.cancelable) return;
      var t = ev.touches[0], dy = t.clientY - y, dx = t.clientX - x;
      x = t.clientX; y = t.clientY;
      if (Math.abs(dy) <= Math.abs(dx)) return;
      if (!scroller || (dy > 0 && scroller.scrollTop <= 0) || (dy < 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1)) ev.preventDefault();
    }, { passive: false });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state && state.session && !busy && !savingFav && syncStatus !== 'pending') refresh();
  });
  paint(); refresh();
})();
