/* VidaaTube — home: what you were watching, what your channels posted, and a shelf per topic (as Playtube's
   "home by topics", editable in the settings). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var t = VT.t;
  var el = u.el;
  VT.screens = VT.screens || {};

  VT.screens.home = function () {
    var s = VT.ui.mainScreen('home', 'top');
    var page = s.page, side = s.side;
    var alive = true;
    var waiting = false;                     // showing "no source" while the bridge may still be starting
    var presses = VT.app.presses;

    // until the viewer presses a key, the focus goes to the first card of the topmost shelf that has arrived
    function claimFocus() {
      if (!alive || VT.app.presses !== presses || VT.nav.pointer) return;
      var first = page.querySelector('.hscroll [data-f]');
      if (first && first !== VT.nav.current()) VT.nav.focus(first, { noScroll: true });
    }

    function setupMessage() {
      var actions = [];
      var bridge = VT.api.bridgeToOpen;
      if (bridge) {
        actions.push({ label: t('Abrir el puente'), fn: function () {
          window.location.href = bridge.replace(/\/+$/, '') + '/' + (VT.install.launched() ? '?launcher=1' : '');
        } });
      }
      actions.push({ label: t('Reintentar'), fn: function () { VT.app.restart(); } });
      actions.push({ label: t('Ajustes'), fn: function () { VT.app.go('settings'); } });
      var saved = VT.settings.get('bridgeUrl');
      var text = VT.api.hosted() && !bridge && !saved
        ? t('Para los videos, VidaaTube necesita tu puente: en Ajustes › Dirección del puente escribe {url} ' +
            '(la Raspberry con bridge/https.sh).', { url: 'https://TU-SUBDOMINIO.duckdns.org:8787' })
        : (VT.api.error ? VT.api.error + '. ' : '') +
          t('Si acabas de prender el puente (la Raspberry o tu computadora), espera: VidaaTube se conecta sola en ' +
            'cuanto responda.');
      var box = VT.ui.message(t('No hay una fuente de videos'), text, actions);
      page.appendChild(box);
      waiting = true;
      if (saved || !VT.api.hosted() || bridge) waitForBridge();
    }

    /* the bridge may still be starting (a Raspberry takes about a minute): keep asking, and come in by itself */
    function waitForBridge() {
      var tries = 0;
      function again() {
        setTimeout(function () {
          if (!alive || VT.api.ready()) return;
          tries++;
          VT.api.init().then(function (backend) {
            if (!alive) return;
            if (!backend) { again(); return; }
            VT.log.info('el puente ya respondió: entrando');
            // on the home screen it comes in at once; elsewhere (Ajustes) the next visit to the home screen does
            if (page.offsetParent !== null) VT.app.restart();
          });
        }, tries < 36 ? 5000 : 30000);       // every 5 s for 3 minutes, then every 30 s
      }
      again();
    }

    function continueRow() {
      var items = VT.lib.history().filter(function (h) {
        return h.duration && h.t > 10 && h.t < h.duration - 20;
      }).slice(0, 20).map(function (h) {
        return { type: 'video', id: h.id, title: h.title, channel: h.channel, channelId: h.channelId,
                 duration: h.duration, thumb: 'https://i.ytimg.com/vi/' + h.id + '/mqdefault.jpg' };
      });
      if (!items.length) return;
      var row = VT.ui.row(t('Seguir viendo'));
      page.appendChild(row.el);
      row.set(items);
      setTimeout(claimFocus, 0);
    }

    function feedRow() {
      var follows = VT.lib.follows();
      if (!follows.length) return null;
      var row = VT.ui.row(t('De tus canales'));
      page.appendChild(row.el);
      row.loading();
      return function () {
        return VT.api.feed(follows.map(function (c) { return c.id; })).then(function (items) {
          if (!alive) return;
          row.set(items.filter(function (v) { return !v.short; }).slice(0, 24));
          claimFocus();
        }, function (err) { if (alive) row.message(t('No se pudieron cargar.') + ' ' + u.errorText(err)); });
      };
    }

    /* signed in: your subscriptions, then the shelves YouTube's TV app shows you (recommended, live, lists...) */
    function accountRows() {
      var subs = VT.ui.row(t('Suscripciones'));
      page.appendChild(subs.el);
      subs.loading();
      var shelves = el('div');
      page.appendChild(shelves);
      var holders = [];
      for (var i = 0; i < 3; i++) {
        var r = VT.ui.row(i ? '' : t('Recomendados'));
        r.loading();
        shelves.appendChild(r.el);
        holders.push(r);
      }
      return [function () {
        return VT.api.accountFeed('FEsubscriptions').then(function (p) {
          if (!alive) return;
          subs.set(p.items.slice(0, 24));
          claimFocus();
        }, function (err) { if (alive) subs.message(t('No se pudieron cargar.') + ' ' + u.errorText(err)); });
      }, function () {
        return VT.api.accountFeed('FEwhat_to_watch').then(function (p) {
          if (!alive) return;
          u.empty(shelves);
          var list = (p.shelves && p.shelves.length) ? p.shelves : [{ title: t('Recomendados'), items: p.items }];
          list.slice(0, 10).forEach(function (sh) {
            var items = sh.items.filter(function (it) { return !it.short; });
            if (!items.length) return;
            var r = VT.ui.row(sh.title || t('Para ti'));
            shelves.appendChild(r.el);
            r.set(items.slice(0, 24));
          });
          claimFocus();
          VT.nav.refresh();
        }, function (err) {
          if (!alive) return;
          holders[0].message(t('No se pudieron cargar las recomendaciones.') + ' ' + u.errorText(err));
          holders.slice(1).forEach(function (h) { u.remove(h.el); });
        });
      }];
    }

    function topicRow(topic) {
      topic = t(topic);                         // the default topics in your language (yours stay as you wrote them)
      var row = VT.ui.row(topic);
      page.appendChild(row.el);
      row.loading();
      return function () {
        return VT.api.search(topic, null, true).then(function (p) {
          if (!alive) return;
          row.set(p.items.filter(function (it) { return it.type === 'video'; }).slice(0, 20));
          claimFocus();
        }, function (err) { if (alive) row.message(t('No se pudo cargar.') + ' ' + u.errorText(err)); });
      };
    }

    /* two shelves at a time: the TV and a small computer both stay responsive */
    function run(jobs, width) {
      var i = 0;
      function worker() {
        if (!alive || i >= jobs.length) return Promise.resolve();
        var job = jobs[i++];
        return job().then(worker, worker);
      }
      var workers = [];
      for (var w = 0; w < width; w++) workers.push(worker());
      return Promise.all(workers);
    }

    function build() {
      u.empty(page);
      if (!VT.api.ready()) { setupMessage(); return; }
      continueRow();
      var jobs = VT.api.signedIn() ? accountRows() : [];
      var feed = feedRow();
      if (feed) jobs.push(feed);
      if (!VT.api.signedIn()) {
        (VT.settings.get('homeTopics') || []).forEach(function (x) { if (x) jobs.push(topicRow(x)); });
      }
      run(jobs, 2).then(function () { if (alive) VT.nav.refresh(); });
    }

    return {
      el: s.root,
      onShow: function (first) {
        if (!first && waiting && VT.api.ready()) { VT.app.restart(); return; }   // the bridge came while away
        if (first) build();
        VT.nav.restore();
        if (first) side.vtClose();   // the rail waits closed until the first shelf arrives
      },
      onFocus: function (node) { if (!side.contains(node)) side.vtClose(); },
      destroy: function () { alive = false; }
    };
  };
})();
