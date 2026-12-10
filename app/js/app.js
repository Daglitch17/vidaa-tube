/* VidaaTube — screens, the remote's keys, and the start. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  var box = document.getElementById('app');
  var stack = [];                 // [{name, screen, layer, scroll}]
  var lastBackKey = 0;
  var lastMove = 0;
  var downAt = {};                // keyCode -> time of its keydown (for engines that only send keyup)
  var logged = 0;
  var keyTester = null;

  function isScreenLayer(layer) {
    for (var i = 0; i < stack.length; i++) if (stack[i].layer === layer) return true;
    return false;
  }

  function lockForPlayer() {
    var top = stack[stack.length - 1];
    document.documentElement.classList[top && top.name === 'player' ? 'add' : 'remove']('locked');
  }

  function create(name, params) {
    var screen = VT.screens[name](params || {});
    box.appendChild(screen.el);
    var layer = VT.nav.push(screen.el, { onKey: screen.onKey, onFocus: screen.onFocus, onClick: screen.onClick });
    var entry = { name: name, screen: screen, layer: layer, scroll: 0 };
    stack.push(entry);
    lockForPlayer();
    if (name !== 'player') window.scrollTo(0, 0);
    if (screen.onShow) screen.onShow(true);
    return entry;
  }

  function destroy(entry) {
    if (entry.screen.destroy) { try { entry.screen.destroy(); } catch (e) { VT.log.error(e); } }
    u.remove(entry.screen.el);
    VT.nav.pop(entry.layer);
  }

  function closeOverlays() {
    var layer = VT.nav.top();
    while (layer && !isScreenLayer(layer) && layer.onBack) {
      layer.onBack();
      if (VT.nav.top() === layer) break;
      layer = VT.nav.top();
    }
  }

  function splash(text) {
    var s = document.getElementById('splash');
    if (text === null) { s.className = 'gone'; return; }
    s.className = '';
    document.getElementById('splash-msg').textContent = text;
  }

  var app = VT.app = {
    presses: 0,
    /* a screen over the current one (channel, player) */
    open: function (name, params) {
      closeOverlays();
      var cur = stack[stack.length - 1];
      if (cur) {
        cur.scroll = window.pageYOffset || 0;
        if (cur.screen.onHide) cur.screen.onHide();
        if (name !== 'player') cur.screen.el.classList.add('hidden');   // the player covers it; keeps its scroll
      }
      create(name, params);
    },
    /* the current screen swapped for another (the next video) */
    replace: function (name, params) {
      closeOverlays();
      var cur = stack.pop();
      if (cur) destroy(cur);
      create(name, params);
    },
    /* one of the rail's screens, alone */
    go: function (name, params) {
      closeOverlays();
      while (stack.length) destroy(stack.pop());
      create(name, params);
    },
    back: function () {
      var layer = VT.nav.top();
      if (layer && !isScreenLayer(layer)) {          // a panel or a dialog
        if (layer.onBack) layer.onBack();
        return;
      }
      var top = stack[stack.length - 1];
      if (!top) return;
      if (top.screen.onBack && top.screen.onBack()) return;
      if (stack.length > 1) {
        destroy(stack.pop());
        var prev = stack[stack.length - 1];
        prev.screen.el.classList.remove('hidden');
        lockForPlayer();
        window.scrollTo(0, prev.scroll || 0);
        if (prev.screen.onShow) prev.screen.onShow(false);
        return;
      }
      // a rail screen: Back goes to the rail first, then home, then asks to leave
      var item = document.getElementById('menu-' + top.name);
      var cur = VT.nav.current();
      var inRail = cur && u.closest(cur, function (n) { return n.classList && n.classList.contains('rail'); });
      if (item && !inRail) { VT.nav.focus(item); return; }
      if (top.name !== 'home') { app.go('home'); return; }
      VT.ui.confirm('¿Salir de VidaaTube?', null, 'Salir').then(function (yes) { if (yes) VT.device.exit(); });
    },
    restart: function () {
      closeOverlays();
      while (stack.length) destroy(stack.pop());
      start();
    },
    current: function () { return stack[stack.length - 1] || null; },

    /* a box that shows each key's codes, to learn a new remote */
    keyTest: function () {
      var lines = el('div', { style: 'font-family:monospace;font-size:2.4rem;line-height:3.6rem;min-height:30rem' });
      var dialog = el('div.dialog.wide', null, [el('h2', { text: 'Probar el control' }),
        el('p', { text: 'Presiona teclas del control. Atrás dos veces seguidas para salir.' }), lines]);
      var lastBack = 0;
      var h = VT.ui.overlay(dialog, {
        onKey: function (name, e) {
          var row = e.type + '  keyCode=' + (e.keyCode || e.which) + '  key=' + (e.key || '-') + '  code=' + (e.code || '-') +
            '  →  ' + (name || '(sin uso)');
          lines.insertBefore(el('div', { text: row }), lines.firstChild);
          while (lines.childNodes.length > 8) lines.removeChild(lines.lastChild);
          if (name === 'back') {
            if (Date.now() - lastBack < 1200) { keyTester = null; h.close(); }
            lastBack = Date.now();
          }
          return true;
        },
        onClose: function () { keyTester = null; }
      });
      keyTester = h;
    }
  };

  /* ---- the remote --------------------------------------------------------------------------------------------- */
  function handle(e, name) {
    var layer = VT.nav.top();
    if (!layer) return;
    if (layer.onKey && layer.onKey(name, e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (!name) return;
    e.preventDefault();
    if (name === 'back') { lastBackKey = Date.now(); app.back(); return; }
    if (VT.keys.isDirection(name)) {
      var now = Date.now();
      if (e.repeat && now - lastMove < 90) return;   // a held arrow should not race away
      lastMove = now;
      VT.nav.move(name);
      return;
    }
    if (name === 'enter') VT.nav.activate();
  }

  function logKey(e, name) {
    // every key goes to the bridge's terminal for a while (to learn the remote); unknown ones always
    if (logged < 40 || !name) {
      logged++;
      VT.log.info('tecla', e.type, 'keyCode=' + (e.keyCode || e.which), 'key=' + (e.key || '-'), 'code=' + (e.code || '-'), '->', name || '?');
    }
  }

  document.addEventListener('keydown', function (e) {
    var name = VT.keys.name(e);
    app.presses++;
    downAt[e.keyCode || e.which || 0] = Date.now();
    logKey(e, name);
    handle(e, name);
  });

  // Some engines send only keyup for some keys (OK on a few remotes): act on those too.
  document.addEventListener('keyup', function (e) {
    var code = e.keyCode || e.which || 0;
    var seen = downAt[code];
    delete downAt[code];
    if (seen && Date.now() - seen < 3000) return;
    var name = VT.keys.name(e);
    if (!name && !keyTester) return;
    logKey(e, name);
    app.presses++;
    handle(e, name);
  });

  // VIDAA's browser turns Back into history.back(): keep one entry to catch it.
  try {
    history.replaceState({ vt: 0 }, '');
    history.pushState({ vt: 1 }, '');
    window.addEventListener('popstate', function () {
      if (Date.now() - lastBackKey > 400) app.back();
      history.pushState({ vt: 1 }, '');
    });
  } catch (e) { /* file:// and old engines */ }

  // the page must hold the keyboard focus for the keys to reach it
  document.body.setAttribute('tabindex', '-1');
  function grabFocus() { try { if (document.activeElement !== document.body) document.body.focus(); window.focus(); } catch (e) {} }
  window.addEventListener('load', grabFocus);
  document.addEventListener('mousedown', grabFocus);

  /* ---- the start ---------------------------------------------------------------------------------------------- */
  function start() {
    splash('Buscando el puente…');
    VT.api.init().then(function (backend) {
      if (backend && backend.logUrl && backend.logUrl() && !VT.log._remoteOn) {
        VT.log._remoteOn = true;
        VT.log.remote(backend.logUrl(), VT.device.info());
      }
      if (backend && typeof window.MediaSource === 'function') VT.Engine.preload();
      splash(null);
      grabFocus();
      var q = u.query();
      if (backend && q.q) app.go('search', { q: q.q });
      else app.go('home');
      if (backend && q.list && /^[A-Za-z0-9_-]{2,64}$/.test(q.list) && !q.v) app.open('playlist', { id: q.list });
      VT.install.offer();   // on a VIDAA TV that allows it: "Instalar VidaaTube en tu TV"
      try { VT.install.tidy(); } catch (e) { /* never in the way of the app */ }
      if (backend && q.v && /^[A-Za-z0-9_-]{11}$/.test(q.v)) app.open('player', { id: q.v, t: +q.t || 0 });
    });
  }

  VT.log.info('VidaaTube 0.6.1', navigator.userAgent, window.innerWidth + 'x' + window.innerHeight);
  start();
})();
