/* VidaaTube — home: what you were watching, what your channels posted, and a shelf per topic (as Playtube's
   "home by topics", editable in the settings). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  VT.screens = VT.screens || {};

  VT.screens.home = function () {
    var s = VT.ui.mainScreen('home', 'top');
    var page = s.page, side = s.side;
    var alive = true;
    var presses = VT.app.presses;

    // until the viewer presses a key, the focus goes to the first card of the topmost shelf that has arrived
    function claimFocus() {
      if (!alive || VT.app.presses !== presses || VT.nav.pointer) return;
      var first = page.querySelector('.hscroll [data-f]');
      if (first && first !== VT.nav.current()) VT.nav.focus(first, { noScroll: true });
    }

    function setupMessage() {
      page.appendChild(VT.ui.message('No hay una fuente de videos',
        (VT.api.error ? VT.api.error + '. ' : '') +
        'Abre la app desde el puente (python bridge/vidaatube.py en tu computadora) o configura una instancia de Invidious en Ajustes.',
        [{ label: 'Reintentar', fn: function () { VT.app.restart(); } },
         { label: 'Ajustes', fn: function () { VT.app.go('settings'); } }]));
    }

    function continueRow() {
      var items = VT.lib.history().filter(function (h) {
        return h.duration && h.t > 10 && h.t < h.duration - 20;
      }).slice(0, 20).map(function (h) {
        return { type: 'video', id: h.id, title: h.title, channel: h.channel, channelId: h.channelId,
                 duration: h.duration, thumb: 'https://i.ytimg.com/vi/' + h.id + '/mqdefault.jpg' };
      });
      if (!items.length) return;
      var row = VT.ui.row('Seguir viendo');
      page.appendChild(row.el);
      row.set(items);
      setTimeout(claimFocus, 0);
    }

    function feedRow() {
      var follows = VT.lib.follows();
      if (!follows.length) return null;
      var row = VT.ui.row('De tus canales');
      page.appendChild(row.el);
      row.loading();
      return function () {
        return VT.api.feed(follows.map(function (c) { return c.id; })).then(function (items) {
          if (!alive) return;
          row.set(items.filter(function (v) { return !v.short || !VT.settings.get('hideShorts'); }).slice(0, 24));
          claimFocus();
        }, function (err) { if (alive) row.message('No se pudieron cargar: ' + err.message); });
      };
    }

    function topicRow(topic) {
      var row = VT.ui.row(topic);
      page.appendChild(row.el);
      row.loading();
      return function () {
        return VT.api.search(topic, null, true).then(function (p) {
          if (!alive) return;
          row.set(p.items.filter(function (it) { return it.type === 'video'; }).slice(0, 20));
          claimFocus();
        }, function (err) { if (alive) row.message('No se pudo cargar: ' + err.message); });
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
      var jobs = [];
      var feed = feedRow();
      if (feed) jobs.push(feed);
      (VT.settings.get('homeTopics') || []).forEach(function (t) { if (t) jobs.push(topicRow(t)); });
      run(jobs, 2).then(function () { if (alive) VT.nav.refresh(); });
    }

    return {
      el: s.root,
      onShow: function (first) {
        if (first) build();
        VT.nav.restore();
        if (first) side.vtClose();   // the rail waits closed until the first shelf arrives
      },
      onFocus: function (node) { if (!side.contains(node)) side.vtClose(); },
      destroy: function () { alive = false; }
    };
  };
})();
