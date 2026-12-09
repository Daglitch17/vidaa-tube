/* VidaaTube — what is kept on the TV: the channels you follow and your history. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  function frame(active, titleText) {
    var s = VT.ui.mainScreen(active, 'top');
    s.page.appendChild(el('div.page-head', null, [el('h1', { text: titleText })]));
    return {
      side: s.side, inner: s.page, root: s.root,
      /* the first thing in the page, else the rail's entry for it */
      focusStart: function () {
        var first = s.page.querySelector('[data-f]');
        if (VT.nav.pointer) { VT.nav.focus(document.getElementById('menu-' + active), { noScroll: true }); s.side.vtClose(); return; }
        VT.nav.focus(first || document.getElementById('menu-' + active));
        if (!first) s.side.vtClose();
      }
    };
  }

  VT.screens.follows = function () {
    var f = frame('follows', 'Siguiendo');
    var alive = true;

    function build() {
      var follows = VT.lib.follows();
      if (!follows.length) {
        f.inner.appendChild(el('div.empty', {
          text: 'Todavía no sigues ningún canal. Abre un canal y elige “Seguir”: sus videos nuevos aparecerán aquí y en Inicio, sin cuenta de Google.'
        }));
        return;
      }
      var chans = VT.ui.row('Canales', { empty: '' });
      f.inner.appendChild(chans.el);
      chans.set(follows.map(function (c) { return { type: 'channel', id: c.id, title: c.title, thumb: c.thumb }; }));
      f.inner.appendChild(el('div.row-title', { style: 'padding-top:3.2rem', text: 'Novedades' }));
      var status = el('div', null, [VT.ui.spinner(true)]);
      f.inner.appendChild(status);
      var grid = VT.ui.grid();
      f.inner.appendChild(grid.el);
      VT.api.feed(follows.map(function (c) { return c.id; })).then(function (items) {
        if (!alive) return;
        u.remove(status);
        grid.append(items.filter(function (v) { return !v.short || !VT.settings.get('hideShorts'); }));
        if (!VT.nav.pointer && VT.nav.current() && f.side.contains(VT.nav.current())) f.focusStart();
      }, function (err) {
        if (!alive) return;
        u.empty(status);
        status.appendChild(el('div.empty', { text: 'No se pudieron cargar las novedades: ' + err.message }));
      });
    }

    return {
      el: f.root,
      onShow: function (first) { if (first) { build(); f.focusStart(); } else VT.nav.restore(); },
      onFocus: function (node) { if (!f.side.contains(node)) f.side.vtClose(); },
      destroy: function () { alive = false; }
    };
  };

  VT.screens.history = function () {
    var f = frame('history', 'Historial');

    function build() {
      var list = VT.lib.history();
      if (!list.length) {
        f.inner.appendChild(el('div.empty', { text: 'Aquí aparecerán los videos que veas (se guarda solo en esta TV).' }));
        return;
      }
      var clear = VT.ui.button('Borrar historial', null);
      clear.style.margin = '1.6rem 0 1.6rem 4.8rem';
      clear.vtActivate = function () {
        VT.ui.confirm('¿Borrar el historial?', 'Se borra solo de esta TV.', 'Borrar').then(function (yes) {
          if (!yes) return;
          VT.lib.clearHistory();
          VT.app.go('history');
        });
      };
      f.inner.appendChild(clear);
      var grid = VT.ui.grid();
      f.inner.appendChild(grid.el);
      grid.append(list.slice(0, 120).map(function (h) {
        var pct = h.duration ? Math.round(h.t / h.duration * 100) : 0;
        return { type: 'video', id: h.id, title: h.title, channel: h.channel, channelId: h.channelId,
                 duration: h.duration, durationText: h.duration ? u.time(h.duration) : '',
                 published: pct >= 95 ? 'Visto' : (pct ? 'Visto ' + pct + ' %' : ''),
                 thumb: 'https://i.ytimg.com/vi/' + h.id + '/mqdefault.jpg' };
      }));
    }

    return {
      el: f.root,
      onShow: function (first) { if (first) { build(); f.focusStart(); } else VT.nav.restore(); },
      onFocus: function (node) { if (!f.side.contains(node)) f.side.vtClose(); }
    };
  };
})();
