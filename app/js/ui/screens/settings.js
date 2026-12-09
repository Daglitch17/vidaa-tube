/* VidaaTube — settings. OK opens the choices; ← → change a value in place. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var S = VT.settings;
  var VERSION = '0.2.0';

  S.on('change', function (key, value) {
    if (key === 'homeTopicsText') {
      S.set('homeTopics', String(value || '').split(',').map(function (t) { return t.trim(); })
        .filter(function (t) { return t; }).slice(0, 12));
    }
  });

  VT.screens.settings = function () {
    var sc = VT.ui.mainScreen('settings', 'keep');
    var side = sc.side;
    var list = el('div.settings-list');
    sc.page.appendChild(el('div.page-head', null, [el('h1', { text: 'Ajustes' })]));
    sc.page.appendChild(list);
    var root = sc.root;
    var rows = [];

    function section(text) { list.appendChild(el('div.set-section', { text: text })); }

    function row(label, desc, value, activate, cycle, swatch) {
      var val = el('div.val');
      var r = el('div.set-row', { 'data-f': true }, [
        el('div.lbl', null, [swatch ? el('span.swatch', { style: 'background:' + swatch }) : null, label,
          desc ? el('small', { text: desc }) : null]),
        val
      ]);
      r.vtDraw = function () {
        var v = value ? value() : '';
        val.innerHTML = u.esc(v) + (cycle ? '<span class="chev">›</span>' : '');
      };
      r.vtActivate = activate;
      r.vtCycle = cycle;
      r.vtDraw();
      rows.push(r);
      list.appendChild(r);
      return r;
    }

    function redraw() { rows.forEach(function (r) { r.vtDraw(); }); }

    /* a setting with fixed choices: [[value, label], ...] */
    function choice(label, desc, key, options, after, swatch) {
      function labelOf(v) {
        for (var i = 0; i < options.length; i++) if (options[i][0] === v) return options[i][1];
        return String(v);
      }
      function set(v) { S.set(key, v); redraw(); if (after) after(v); }
      return row(label, desc, function () { return labelOf(S.get(key)); }, function () {
        VT.ui.menu(label, options.map(function (o) {
          return { label: o[1], checked: o[0] === S.get(key), onSelect: function () { set(o[0]); } };
        }));
      }, function (step) {
        var i = 0;
        for (var j = 0; j < options.length; j++) if (options[j][0] === S.get(key)) i = j;
        set(options[(i + step + options.length) % options.length][0]);
      }, swatch);
    }

    function toggle(label, desc, key) {
      return choice(label, desc, key, [[true, 'Sí'], [false, 'No']]);
    }

    function text(label, desc, key, hint, after, extras) {
      return row(label, desc, function () { return S.get(key) || '—'; }, function () {
        VT.ui.prompt(label, S.get(key) || '', hint, extras).then(function (v) {
          if (v === null) return;
          S.set(key, v);
          redraw();
          if (after) after(v);
        });
      });
    }

    function needsReconnect() { VT.ui.toast('Elige <b>Reconectar</b> para usar la nueva fuente.'); }

    function build() {
      section('Fuente de videos');
      choice('Fuente', 'De dónde saca los videos la app', 'backend',
        [['auto', 'Automática'], ['bridge', 'Puente en tu computadora'], ['invidious', 'Instancia de Invidious']], needsReconnect);
      text('Dirección del puente', 'Vacío: la misma dirección desde la que abriste la app', 'bridgeUrl',
        'Por ejemplo http://192.168.1.50:8787', needsReconnect, ['http://', '192.168.', ':8787']);
      text('Instancia de Invidious', 'Para usar la app sin el puente', 'invidiousUrl',
        'Por ejemplo https://invidious.ejemplo.com', needsReconnect, ['https://', '.com', '.net']);
      row('Estado', null, function () {
        if (!VT.api.ready()) return 'Sin conexión';
        var s = VT.api.status || {};
        return (VT.api.kind() === 'bridge' ? 'Puente ' : 'Invidious ') + (s.version || '') + (s.mock ? ' (demo)' : '') +
          (VT.api.backend.base ? ' · ' + VT.api.backend.base : '');
      }, function () { VT.app.restart(); });
      row('Reconectar', 'Vuelve a buscar la fuente con estos ajustes', null, function () { VT.app.restart(); });

      section('Reproducción');
      choice('Calidad máxima', 'La TV baja la calidad sola si la red no alcanza', 'maxHeight',
        [[360, '360p'], [480, '480p'], [720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '2160p (4K)']]);
      choice('Códec de video', 'H.264 funciona en todas las TV; VP9 da más calidad en algunas', 'codec',
        [['avc1', 'H.264'], ['vp9', 'VP9']]);
      toggle('Reproducción automática', 'Al terminar, sigue con el primer video relacionado', 'autoplay');
      toggle('Continuar donde te quedaste', null, 'resume');
      toggle('Subtítulos al empezar', 'Si el video los tiene en tu idioma', 'subtitles');
      toggle('Ocultar Shorts', 'Fuera de Inicio y de las listas', 'hideShorts');

      section('SponsorBlock');
      toggle('SponsorBlock', 'Salta patrocinios y otros segmentos marcados por la comunidad', 'sbEnabled');
      var behaviours = S.BEHAVIOURS.map(function (b) { return [b.id, b.label]; });
      S.CATEGORIES.forEach(function (c) {
        var opts = c.id === 'poi_highlight'
          ? behaviours.filter(function (b) { return b[0] !== 'skip-once'; })
          : behaviours;
        row(c.label, c.desc, function () { return S.behaviourLabel(S.behaviour(c.id)); }, function () {
          VT.ui.menu(c.label, opts.map(function (o) {
            return { label: o[1], checked: o[0] === S.behaviour(c.id), onSelect: function () { S.setBehaviour(c.id, o[0]); redraw(); } };
          }));
        }, function (step) {
          var i = 0;
          for (var j = 0; j < opts.length; j++) if (opts[j][0] === S.behaviour(c.id)) i = j;
          S.setBehaviour(c.id, opts[(i + step + opts.length) % opts.length][0]);
          redraw();
        }, c.color);
      });
      toggle('Avisar al saltar', 'Un mensaje cada vez que se salta un segmento', 'sbToast');
      toggle('Ocultar el botón de saltar', 'Tras 4 segundos (con verde lo saltas igual)', 'sbAutoHideButton');
      toggle('Contar los saltos', 'Avisa a SponsorBlock, de forma anónima, que el segmento sirvió', 'sbTrackSkips');
      choice('Duración mínima', 'Ignora los segmentos más cortos', 'sbMinDuration',
        [[0, 'Ninguna'], [1, '1 s'], [2, '2 s'], [3, '3 s'], [5, '5 s'], [10, '10 s']]);
      row('Tu ahorro', null, function () {
        var st = VT.lib.stats();
        return st.skips + ' segmentos · ' + Math.round(st.saved / 60) + ' min';
      }, function () {});

      section('Inicio');
      text('Temas del inicio', 'Una fila por tema, separados por comas', 'homeTopicsText', 'Por ejemplo: Música, Robótica, Noticias');

      section('Datos en esta TV');
      row('Borrar historial', null, function () { return VT.lib.history().length + ' videos'; }, function () {
        VT.ui.confirm('¿Borrar el historial?', 'Se borra solo de esta TV.', 'Borrar').then(function (y) {
          if (y) { VT.lib.clearHistory(); redraw(); VT.ui.toast('Historial borrado'); }
        });
      });
      row('Dejar de seguir a todos', null, function () { return VT.lib.follows().length + ' canales'; }, function () {
        VT.ui.confirm('¿Dejar de seguir a todos los canales?', null, 'Sí, a todos').then(function (y) {
          if (!y) return;
          VT.lib.follows().forEach(function (c) { VT.lib.unfollow(c.id); });
          redraw();
        });
      });
      row('Restablecer ajustes', 'Vuelve a los valores de fábrica (no borra historial ni canales)', null, function () {
        VT.ui.confirm('¿Restablecer los ajustes?', null, 'Restablecer').then(function (y) {
          if (y) { S.reset(); VT.app.go('settings'); }
        });
      });

      section('Acerca de');
      row('VidaaTube', 'SponsorBlock y sin anuncios. Basado en ReVanced y Playtube.', function () {
        var ads = VT.api.status && VT.api.status.adsBlocked;
        return 'v' + VERSION + (ads ? ' · ' + ads.total + ' anuncios bloqueados' : '');
      }, function () {});
      row('Probar el control', 'Muestra el código de cada tecla que presiones (también sale en la terminal del puente)', null, function () {
        VT.app.keyTest();
      });
      row('Diagnóstico', 'Datos de la TV y últimos registros', null, function () {
        var info = VT.device.info();
        var items = [];
        for (var k in info) items.push({ label: k + ': ' + info[k] });
        VT.log.lines().slice(-12).reverse().forEach(function (l) { items.push({ label: l.slice(0, 90) }); });
        VT.ui.menu('Diagnóstico', items, { keepOpen: true });
      });
      row('Salir', null, null, function () { VT.device.exit(); });
    }

    // the topics are kept as a list; the text box edits them as one line
    S.set('homeTopicsText', (S.get('homeTopics') || []).join(', '));

    build();

    return {
      el: root,
      onShow: function (first) {
        if (first && !VT.nav.pointer) VT.nav.focusFirst(list);
        else if (first) VT.nav.focus(document.getElementById('menu-settings'), { noScroll: true });
        else { redraw(); VT.nav.restore(); }
      },
      onFocus: function (node) { if (!side.contains(node)) side.vtClose(); }
    };
  };
})();
