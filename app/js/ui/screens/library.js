/* VidaaTube — your things: the channels you follow (on the TV, or your YouTube subscriptions when signed in),
   your library (Watch later, your lists, YouTube history, lists saved on the TV) and the TV's history. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var t = VT.t;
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

  /* a grid that asks for more as the focus nears its end */
  function pagedGrid(holder, load, alive) {
    var cont = null, loading = false;
    var status = el('div', null, [VT.ui.spinner(true)]);
    var grid = VT.ui.grid({ onFocusIndex: function (i) { if (i >= grid.count - 8) more(); } });
    holder.appendChild(status);
    holder.appendChild(grid.el);
    function take(p) {
      cont = p.cont;
      grid.append(p.items.filter(function (v) { return !v.short; }));
    }
    function more() {
      if (!cont || loading || !alive()) return;
      loading = true;
      load(cont).then(function (p) { loading = false; if (alive()) take(p); }, function () { loading = false; });
    }
    return load(null).then(function (p) {
      if (!alive()) return;
      u.remove(status);
      if (!p.items.length) holder.appendChild(el('div.empty', { text: t('Nada por aquí todavía.') }));
      take(p);
    }, function (err) {
      if (!alive()) return;
      u.empty(status);
      status.appendChild(el('div.empty', { text: t('No se pudo cargar.') + ' ' + u.errorText(err) }));
    });
  }

  VT.screens.follows = function () {
    var f = frame('follows', t('Siguiendo'));
    var alive = true;

    function build() {
      var follows = VT.lib.follows();
      if (VT.api.signedIn()) {
        if (follows.length) {
          var mine = VT.ui.row(t('Canales que sigues en esta TV'), { empty: '' });
          f.inner.appendChild(mine.el);
          mine.set(follows.map(function (c) { return { type: 'channel', id: c.id, title: c.title, thumb: c.thumb }; }));
        }
        f.inner.appendChild(el('div.row-title', { style: 'padding-top:3.2rem', text: t('Tus suscripciones de YouTube') }));
        var holder = el('div');
        f.inner.appendChild(holder);
        pagedGrid(holder, function (cont) { return VT.api.accountFeed('FEsubscriptions', cont); },
          function () { return alive; }).then(function () {
          if (!VT.nav.pointer && VT.nav.current() && f.side.contains(VT.nav.current())) f.focusStart();
        });
        return;
      }
      if (!follows.length) {
        f.inner.appendChild(el('div.empty', {
          text: t('Todavía no sigues ningún canal. Abre un canal y elige “Seguir”: sus videos nuevos aparecerán aquí y en Inicio, sin cuenta de Google.')
        }));
        return;
      }
      var chans = VT.ui.row(t('Canales'), { empty: '' });
      f.inner.appendChild(chans.el);
      chans.set(follows.map(function (c) { return { type: 'channel', id: c.id, title: c.title, thumb: c.thumb }; }));
      f.inner.appendChild(el('div.row-title', { style: 'padding-top:3.2rem', text: t('Novedades') }));
      var status = el('div', null, [VT.ui.spinner(true)]);
      f.inner.appendChild(status);
      var grid = VT.ui.grid();
      f.inner.appendChild(grid.el);
      VT.api.feed(follows.map(function (c) { return c.id; })).then(function (items) {
        if (!alive) return;
        u.remove(status);
        grid.append(items.filter(function (v) { return !v.short; }));
        if (!VT.nav.pointer && VT.nav.current() && f.side.contains(VT.nav.current())) f.focusStart();
      }, function (err) {
        if (!alive) return;
        u.empty(status);
        status.appendChild(el('div.empty', { text: t('No se pudieron cargar las novedades.') + ' ' + u.errorText(err) }));
      });
    }

    return {
      el: f.root,
      onShow: function (first) { if (first) { build(); f.focusStart(); } else VT.nav.restore(); },
      onFocus: function (node) { if (!f.side.contains(node)) f.side.vtClose(); },
      destroy: function () { alive = false; }
    };
  };

  /* plays a list's video, and the rest after it */
  function playFrom(title, id, items) {
    return function (v) {
      var list = items().filter(function (x) { return x.type === 'video'; });
      var index = 0;
      list.forEach(function (x, i) { if (x.id === v.id) index = i; });
      VT.ui.openVideo(v, { queue: { id: id, title: title, items: list, index: index } });
    };
  }

  VT.screens.library = function () {
    var f = frame('library', t('Biblioteca'));
    var alive = true;

    function feedRow(title, feed, isList) {
      var row = VT.ui.row(title, { empty: t('Vacía por ahora.'),
        card: isList ? { onSelect: playFrom(title, feed.replace(/^VL/, ''), function () { return row.items; }) } : null });
      f.inner.appendChild(row.el);
      row.loading();
      return VT.api.accountFeed(feed).then(function (p) {
        if (alive) row.set(p.items.slice(0, 40));
      }, function (err) { if (alive) row.message(t('No se pudo cargar.') + ' ' + u.errorText(err)); });
    }

    function build() {
      var jobs = [];
      if (VT.api.signedIn()) {
        jobs.push(feedRow(t('Ver más tarde'), 'VLWL', true));
        jobs.push(feedRow(t('Tus listas'), 'FEplaylist_aggregation'));
        jobs.push(feedRow(t('Historial de YouTube'), 'FEhistory'));
      }
      var saved = VT.lib.lists();
      var local = VT.ui.row(t('Listas guardadas en esta TV'), {
        empty: t('Abre una lista y elige "Guardar en esta TV" para tenerla aquí, sin cuenta.') });
      f.inner.appendChild(local.el);
      local.set(saved);
      if (!VT.api.signedIn()) {
        var box = el('div.empty', null, [
          el('div', { text: VT.api.canAccount()
            ? t('Inicia sesión con tu cuenta de YouTube para ver aquí Ver más tarde, tus listas y tu historial de YouTube.')
            : t('Con el puente puedes iniciar sesión en YouTube y ver aquí Ver más tarde, tus listas y tu historial.') })
        ]);
        if (VT.api.canAccount()) {
          var go = VT.ui.button(t('Iniciar sesión'), function () {
            VT.ui.signIn().then(function (a) { if (a) VT.app.go('library'); });
          }, true);
          go.style.marginTop = '2.4rem';
          box.appendChild(go);
        }
        f.inner.appendChild(box);
      }
      Promise.all(jobs).then(function () {
        if (alive && !VT.nav.pointer && VT.nav.current() && f.side.contains(VT.nav.current())) f.focusStart();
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
    var f = frame('history', t('Historial'));

    function build() {
      var list = VT.lib.history();
      if (!list.length) {
        f.inner.appendChild(el('div.empty', { text: t('Aquí aparecerán los videos que veas (se guarda solo en esta TV).') }));
        return;
      }
      var clear = VT.ui.button(t('Borrar historial'), null);
      clear.style.margin = '1.6rem 0 1.6rem 4.8rem';
      clear.vtActivate = function () {
        VT.ui.confirm(t('¿Borrar el historial?'), t('Se borra solo de esta TV.'), t('Borrar')).then(function (yes) {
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
                 published: pct >= 95 ? t('Visto') : (pct ? t('Visto {n} %', { n: pct }) : ''),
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
