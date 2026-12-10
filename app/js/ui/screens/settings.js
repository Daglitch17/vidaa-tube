/* VidaaTube — settings: only what is worth choosing. OK opens the choices; ← → change a value in place. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var S = VT.settings;
  var VERSION = '0.7.0';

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
      var sw = swatch ? el('span.swatch') : null;
      var r = el('div.set-row', { 'data-f': true }, [
        el('div.lbl', null, [sw, label, desc ? el('small', { text: desc }) : null]),
        val
      ]);
      r.vtDraw = function () {
        var v = value ? value() : '';
        val.innerHTML = u.esc(v) + (cycle ? '<span class="chev">›</span>' : '');
        if (sw) sw.style.background = typeof swatch === 'function' ? swatch() : swatch;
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

    function text(label, desc, key, hint, after, extras, value) {
      return row(label, desc, value || function () { return S.get(key) || '—'; }, function () {
        VT.ui.prompt(label, S.get(key) || '', hint, extras).then(function (v) {
          if (v === null) return;
          S.set(key, v);
          redraw();
          if (after) after(v);
        });
      });
    }

    function account() {
      section('Cuenta de YouTube');
      if (!VT.api.canAccount()) {
        row('Iniciar sesión', 'Primero conecta tu puente (abajo)', function () { return 'No disponible'; }, function () {
          VT.ui.toast('Primero escribe la dirección de tu puente');
        });
        return;
      }
      if (!VT.api.signedIn()) {
        var r = row('Iniciar sesión', 'Tus suscripciones, recomendaciones, listas y Ver más tarde. ' +
          'Escribes un código en youtube.com/activate desde tu celular.', null, function () {
          VT.ui.signIn().then(function (a) { if (a) rebuild('acct'); });
        });
        r.vtId = 'acct';
        return;
      }
      var who = row('Cuenta', null, function () { return VT.api.account.name || 'Conectada'; }, function () {});
      who.vtId = 'acct';
      row('Cerrar sesión', null, null, function () {
        VT.ui.signOut().then(function (done) { if (done) rebuild('acct'); });
      });
    }

    function bridge() {
      section('Puente');
      text('Dirección del puente', 'Tu Raspberry, por ejemplo https://mi-vidaatube.duckdns.org:8787', 'bridgeUrl',
        'La dirección de tu puente', function () { VT.app.restart(); }, ['https://', '.duckdns.org', ':8787'],
        function () {
          if (!VT.api.ready()) return 'Sin conexión';
          return (S.get('bridgeUrl') || 'Esta dirección') + ' · conectado';
        });
    }

    function playback() {
      section('Reproducción');
      choice('Calidad máxima', 'Baja sola si tu internet no alcanza', 'maxHeight',
        [[480, '480p'], [720, '720p'], [1080, '1080p'], [2160, '4K']]);
      toggle('Reproducción automática', 'Al terminar, sigue con un video relacionado', 'autoplay');
      toggle('Subtítulos al empezar', 'Si el video los tiene en tu idioma', 'subtitles');
      choice('Tamaño de los subtítulos', null, 'subSize',
        [['small', 'Pequeño'], ['normal', 'Normal'], ['large', 'Grande'], ['xlarge', 'Muy grande']]);
    }

    function sponsorBlock() {
      section('SponsorBlock');
      var st = VT.lib.stats();
      var modes = [['recommended', 'Recomendado'], ['auto', 'Saltar todo solo'], ['button', 'Solo mostrar el botón'],
                   ['off', 'Desactivado']];
      function current() { return S.get('sbEnabled') ? S.get('sbMode') : 'off'; }
      function set(m) {
        if (m === 'off') S.set('sbEnabled', false);
        else { S.set('sbEnabled', true); S.set('sbMode', m); }
        redraw();
      }
      row('Saltar patrocinios', st.skips ? 'Llevas ' + st.skips + ' saltos · ' + Math.round(st.saved / 60) + ' min ahorrados'
          : 'Patrocinios, intros y "suscríbete", marcados por la comunidad', function () {
        for (var i = 0; i < modes.length; i++) if (modes[i][0] === current()) return modes[i][1];
        return '';
      }, function () {
        VT.ui.menu('Saltar patrocinios', modes.map(function (o) {
          return { label: o[1], checked: o[0] === current(), onSelect: function () { set(o[0]); } };
        }));
      }, function (step) {
        var i = 0;
        for (var j = 0; j < modes.length; j++) if (modes[j][0] === current()) i = j;
        set(modes[(i + step + modes.length) % modes.length][0]);
      });
    }

    function appearance() {
      section('Apariencia');
      choice('Tema', null, 'theme', [['dark', 'Oscuro'], ['light', 'Claro'], ['black', 'Negro']]);
      choice('Color de acento', null, 'accent', VT.theme.COLORS.map(function (c) { return [c[0], c[1]]; }), null,
        function () { return VT.theme.hex(S.get('accent'), '#3ea6ff'); });
      choice('Tamaño de la interfaz', 'Más grande si ves la pantalla de lejos', 'uiScale',
        [[90, 'Chica'], [100, 'Normal'], [110, 'Grande'], [125, 'Muy grande']]);
      choice('Títulos más claros (DeArrow)', 'Títulos sin "clickbait", elegidos por la comunidad', 'dearrow',
        [['off', 'No'], ['titles', 'Sí']]);
      row('Temas del inicio', 'Una fila por tema, separados por comas', function () {
        return (S.get('homeTopics') || []).join(', ') || '—';
      }, function () {
        VT.ui.prompt('Temas del inicio', (S.get('homeTopics') || []).join(', '), 'Por ejemplo: Música, Robótica, Noticias')
          .then(function (v) {
            if (v === null) return;
            S.set('homeTopics', v.split(',').map(function (t) { return t.trim(); })
              .filter(function (t) { return t; }).slice(0, 12));
            redraw();
          });
      });
    }

    function installRows() {
      section('Instalar en la TV');
      row('Instalar en el menú de apps', 'Para abrir VidaaTube desde el inicio de la TV', function () {
        if (VT.install.launched()) return 'Abierta desde el menú';
        var inst = VT.device.isVidaa ? VT.install.installed() : null;
        if (inst === true) return 'Instalada';
        if (VT.install.available()) return 'Disponible';
        return VT.device.isVidaa ? 'No disponible aquí' : 'Solo en una TV VIDAA';
      }, function () {
        if (VT.install.available()) { VT.install.dialog(); return; }
        if (!VT.device.isVidaa) { VT.ui.toast('Abre VidaaTube en el navegador de tu TV VIDAA para instalarla', 5000); return; }
        VT.ui.toast(VT.device.trusted === 'added'
          ? 'Cierra el navegador y vuelve a abrir VidaaTube: la TV deja instalar desde esta dirección después de confiar en ella'
          : 'Esta TV no deja instalar apps desde la página: guárdala en los favoritos del navegador', 8000);
      });
      if (VT.device.isVidaa && VT.install.installed() === true) {
        row('Quitar del menú de apps', null, null, function () {
          VT.ui.confirm('¿Quitar VidaaTube del menú de apps?', 'Puedes volver a instalarla desde aquí.', 'Quitar').then(function (y) {
            if (!y) return;
            VT.ui.toast(VT.install.remove() ? 'Quitada. Reinicia la TV para que desaparezca el ícono.' : 'La TV no dejó quitarla.', 5000);
            redraw();
          });
        });
      }
      if (VT.install.canRestore()) {
        row('Restaurar la lista de apps original', 'Como estaba antes de que VidaaTube la cambiara', null, function () {
          VT.ui.confirm('¿Restaurar la lista de apps?', 'Vuelve a la lista de apps que tenía la TV antes de instalar VidaaTube.', 'Restaurar').then(function (y) {
            if (!y) return;
            VT.ui.toast(VT.install.restore() ? 'Lista restaurada. Reinicia la TV (desconéctala 10 segundos).' : 'La TV no aceptó la lista.', 6000);
            redraw();
          });
        });
      }
    }

    function others() {
      section('Más');
      row('Borrar historial', 'Solo el de esta TV', function () { return VT.lib.history().length + ' videos'; }, function () {
        VT.ui.confirm('¿Borrar el historial?', 'Se borra solo de esta TV.', 'Borrar').then(function (y) {
          if (y) { VT.lib.clearHistory(); redraw(); VT.ui.toast('Historial borrado'); }
        });
      });
      row('Restablecer ajustes', null, null, function () {
        VT.ui.confirm('¿Restablecer los ajustes?', 'No borra tu historial ni tus canales.', 'Restablecer').then(function (y) {
          if (y) { S.reset(); VT.app.go('settings'); }
        });
      });
      row('VidaaTube', 'Sin anuncios y con SponsorBlock', function () {
        var ads = VT.api.status && VT.api.status.adsBlocked;
        return 'v' + VERSION + (ads && ads.total ? ' · ' + ads.total + ' anuncios bloqueados' : '');
      }, function () {});
      row('Salir', null, null, function () { VT.device.exit(); });
    }

    function build() {
      account();
      bridge();
      playback();
      sponsorBlock();
      appearance();
      installRows();
      others();
    }

    /* after signing in or out: the rows again, the focus where it was */
    function rebuild(focusId) {
      u.empty(list);
      rows = [];
      build();
      var target = null;
      rows.forEach(function (r) { if (r.vtId === focusId) target = r; });
      VT.nav.focus(target || list.querySelector('[data-f]'));
    }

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
