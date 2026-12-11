/* VidaaTube — sending from a phone. The bridge serves a page (/enviar) where a phone pastes a YouTube link or a
   search; the TV waits on the bridge's inbox (a long poll) and opens it at once. Ajustes shows a QR code of the
   page. ES5 only. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var t = VT.t;

  var TV = 'vt.tv';                 // this TV's name for the bridge (it counts the TVs that listen)
  var seq = -1;                     // the last message seen (-1: none yet, so nothing old is replayed)
  var gen = 0;                      // a new listen() stops the previous loop

  function tvId() {
    var id = u.store.get(TV, '');
    if (!/^[A-Za-z0-9]{4,32}$/.test(id)) {
      id = 'tv' + Math.random().toString(36).slice(2, 12).replace(/[^a-z0-9]/g, '') + Date.now().toString(36);
      u.store.set(TV, id);
    }
    return id;
  }

  function open(item) {
    VT.log.info('celular ->', item);
    var top = VT.app.current();
    if (item.kind === 'video') {
      var params = { id: item.id, t: +item.t || 0 };
      if (top && top.name === 'player') VT.app.replace('player', params);
      else VT.app.open('player', params);
    } else if (item.kind === 'playlist') {
      VT.app.open('playlist', { id: item.id });
    } else if (item.kind === 'channel') {
      VT.app.open('channel', { id: item.id });
    } else if (item.kind === 'search') {
      VT.app.go('search', { q: item.q });
    } else {
      return;
    }
    VT.ui.toast(t('Desde el celular'), 2500);
  }

  VT.phone = {
    /* the page for the phone: on the bridge itself */
    url: function () {
      var b = VT.api.backend;
      return b ? (b.base || window.location.origin) + '/enviar' : '';   // no base: the app is on the bridge
    },
    available: function () { return !!(VT.api.backend && VT.api.status && VT.api.status.inbox); },

    /* wait for the phone, again and again, while the app is open */
    listen: function () {
      if (!VT.phone.available()) return;
      var mine = ++gen;
      var b = VT.api.backend;
      function loop(delay) {
        setTimeout(function () {
          if (mine !== gen) return;
          u.getJSON(b.url('/api/inbox', { tv: tvId(), since: seq }), { timeout: 40000 }).then(function (r) {
            if (mine !== gen) return;
            var first = seq < 0;
            seq = r.seq;
            if (!first) (r.items || []).forEach(open);
            loop(0);
          }, function () {
            if (mine === gen) loop(10000);              // the bridge restarting, the Wi-Fi: try again soon
          });
        }, delay);
      }
      loop(0);
    },

    /* Ajustes: the QR code of the page and how to use it */
    dialog: function () {
      var url = VT.phone.url();
      var code = el('div.qr');
      var box = el('div.dialog.wide.phone', null, [
        el('h2', { text: t('Mandar videos desde el celular') }),
        el('div.phone-body', null, [
          code,
          el('div', null, [
            el('p', { text: t('Escanea el código con la cámara del celular (en el mismo Wi-Fi), pega un link de ' +
                              'YouTube o escribe qué buscar, y se abre aquí.') }),
            el('p', { html: t('En Android, instala la página desde el menú del navegador: aparecerá en ' +
                              '<b>Compartir</b> de la app de YouTube.') }),
            el('p.install-url', { text: url })
          ])
        ]),
        el('div', null, [VT.ui.button(t('Listo'), function () { h.close(); }, true)])
      ]);
      var h = VT.ui.overlay(box);
      u.loadScript('vendor/qrcode.js').then(function () {
        code.innerHTML = VT.phone.qr(url);
      }, function () {
        code.textContent = '';
      });
    },

    /* a QR code as SVG (black on white, with its quiet zone) */
    qr: function (text) {
      var qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      var n = qr.getModuleCount(), pad = 4, size = n + pad * 2, path = '';
      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          if (qr.isDark(r, c)) path += 'M' + (c + pad) + ' ' + (r + pad) + 'h1v1h-1z';
        }
      }
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
             '<rect width="' + size + '" height="' + size + '" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
    }
  };
})();
