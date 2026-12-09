/* VidaaTube — settings. OK opens the choices; ← → change a value in place. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var S = VT.settings;
  var VERSION = '0.5.1';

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

    function youtubeTvDialog() {
      var h = null;
      var steps = el('ol.yttv-steps', null, [
        el('li', { text: 'Una sola vez, en la TV: abre el Navegador, escribe hisense://debug, elige debug_on y apaga y ' +
          'prende la TV. Si no aparece ese menú, tu TV no tiene el modo de depuración y este camino no funciona.' }),
        el('li', { text: 'En tu celular Android (Termux) o tu computadora, en la misma red: python bridge/inyector.py. ' +
          'Busca la TV solo y se queda esperando.' }),
        el('li', { text: 'Abre «YouTube sin anuncios» en el menú de apps. Se recarga una vez y aparece «VidaaTube: YouTube ' +
          'sin anuncios». Con eso ya puedes cerrar el inyector.' })
      ]);
      var text = el('p', { text: 'Es la app oficial de YouTube para TV, con tu cuenta y sin el bloqueo de bots. Sin el ' +
        'inyector se ve con anuncios.' });
      var buttons = el('div');
      var box = el('div.dialog.wide', null, [el('h2', { text: 'YouTube sin anuncios' }), text, steps, buttons]);
      function finish(msg) {
        u.empty(buttons);
        text.textContent = msg;
        var ok = VT.ui.button('Entendido', function () { h.close(); redraw(); }, true);
        buttons.appendChild(ok);
        VT.nav.focus(ok);
      }
      if (VT.install.available()) {
        buttons.appendChild(VT.ui.button('Instalar', function () {
          u.empty(buttons);
          text.textContent = 'Instalando…';
          VT.install.youtubeTv.run().then(function (r) { finish(r.text); });
        }, true));
      } else {
        text.textContent += ' Esta página no puede instalar apps en la TV: abre ' + VT.install.youtubeTv.url() +
          ' en el navegador de la TV y guárdala en favoritos.';
      }
      buttons.appendChild(VT.ui.button('Cerrar', function () { h.close(); }));
      h = VT.ui.overlay(box);
      return h;
    }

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

    function account() {
      section('Cuenta de YouTube');
      if (!VT.api.canAccount()) {
        row('Iniciar sesión', 'Necesita el puente: tu cuenta se guarda en tu computadora, no en la TV', function () {
          return 'No disponible';
        }, function () { VT.ui.toast('Abre la app desde el puente para iniciar sesión'); });
        return;
      }
      if (!VT.api.signedIn()) {
        var r = row('Iniciar sesión', 'Tus suscripciones, recomendaciones, listas, Ver más tarde y Me gusta. ' +
          'Escribes un código en youtube.com/activate desde tu teléfono.', null, function () {
          VT.ui.signIn().then(function (a) { if (a) rebuild('acct'); });
        });
        r.vtId = 'acct';
        return;
      }
      var who = row('Cuenta', 'Sesión guardada en el puente de tu computadora', function () {
        return VT.api.account.name || 'Conectada';
      }, function () {});
      who.vtId = 'acct';
      toggle('Guardar en tu historial de YouTube', 'Lo que veas aquí aparece en tu historial y en "Seguir viendo"', 'ytHistory');
      row('Cerrar sesión', null, null, function () {
        VT.ui.signOut().then(function (done) { if (done) rebuild('acct'); });
      });
    }

    function appearance() {
      section('Apariencia');
      var colors = VT.theme.COLORS.map(function (c) { return [c[0], c[1]]; });
      choice('Tema', 'Oscuro como YouTube TV, claro, o negro puro para pantallas OLED', 'theme',
        [['dark', 'Oscuro'], ['light', 'Claro'], ['black', 'Negro puro']]);
      choice('Color de acento', 'Marcas, botones principales y el teclado', 'accent', colors, null,
        function () { return VT.theme.swatch('accent'); });
      choice('Barra de progreso', 'El color de lo visto en los videos y en las miniaturas', 'barColor',
        [['red', 'Rojo YouTube'], ['gradient', 'Degradado rojo a rosa'], ['accent', 'Igual que el acento']]
          .concat(colors.filter(function (c) { return c[0] !== 'red'; })), null,
        function () { return VT.theme.swatch('barColor'); });
      choice('Resaltado de la selección', 'Cómo se marca lo que tiene el foco', 'focusStyle',
        [['white', 'Blanco (YouTube TV)'], ['accent', 'Color de acento']]);
      choice('Tamaño de la interfaz', 'Todo más grande o más chico, según la distancia a la pantalla', 'uiScale',
        [[90, 'Compacta'], [100, 'Normal'], [110, 'Grande'], [125, 'Muy grande']]);
      choice('Tamaño de las miniaturas', 'Más chicas: caben más videos por fila', 'cardSize',
        [['large', 'Grandes'], ['medium', 'Medianas'], ['small', 'Pequeñas']]);
      choice('Esquinas', null, 'corners', [['round', 'Redondeadas'], ['square', 'Rectas']]);
      choice('Animaciones', 'Desactívalas si la TV va lenta', 'animations', [[true, 'Sí'], [false, 'No']]);
      choice('Tamaño de los subtítulos', null, 'subSize',
        [['small', 'Pequeño'], ['normal', 'Normal'], ['large', 'Grande'], ['xlarge', 'Muy grande']]);
      choice('Estilo de los subtítulos', null, 'subStyle',
        [['box', 'Fondo semitransparente'], ['solid', 'Fondo negro'], ['outline', 'Sin fondo, con contorno'],
         ['yellow', 'Amarillo con contorno']]);
    }

    function build() {
      account();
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
      if (VT.api.kind() === 'bridge' && VT.api.status && !VT.api.status.mock) {
        row('yt-dlp en el puente', 'Se usa cuando YouTube pide confirmar que no eres un bot', function () {
          var y = (VT.api.status && VT.api.status.ytdlp) || {};
          if (!y.available) return 'No instalado';
          return y.version + (y.js && y.js.length ? ' · ' + y.js.join('/') : ' · sin Deno') + (y.cookies ? ' · cookies' : '');
        }, function () {
          var y = (VT.api.status && VT.api.status.ytdlp) || {};
          VT.ui.toast(y.available ? 'Listo: el puente lo usará si YouTube lo rechaza'
            : 'En tu computadora: <b>sudo pacman -S yt-dlp yt-dlp-ejs deno</b> y vuelve a abrir el puente', 6000);
        });
      }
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

      section('Extras');
      toggle('Return YouTube Dislike', 'Muestra cuántos "No me gusta" tiene cada video (returnyoutubedislike.com)', 'ryd');
      choice('DeArrow', 'Títulos y miniaturas más claros, elegidos por la comunidad (dearrow.ajay.app)', 'dearrow',
        [['off', 'Desactivado'], ['titles', 'Solo títulos'], ['both', 'Títulos y miniaturas']]);

      appearance();

      section('Inicio');
      text('Temas del inicio', 'Una fila por tema, separados por comas', 'homeTopicsText', 'Por ejemplo: Música, Robótica, Noticias');

      section('Instalar en la TV');
      row('Instalar en el menú de apps', 'Para abrir VidaaTube con el control, sin el navegador ni el DNS', function () {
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
          : 'Esta TV no deja instalar apps desde la página. Usa el instalador de la computadora (bridge/instalar.py) o guarda la página en favoritos', 8000);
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

      section('YouTube sin anuncios, sin el puente');
      row('Instalar «YouTube sin anuncios»', 'La app oficial de YouTube para TV en tu menú; el inyector de tu celular o ' +
          'computadora le quita los anuncios al abrirla', function () {
        var inst = VT.device.isVidaa ? VT.install.youtubeTv.installed() : null;
        if (inst === true) return 'Instalada';
        if (VT.install.available()) return 'Disponible';
        return VT.device.isVidaa ? 'No disponible aquí' : 'Solo en una TV VIDAA';
      }, function () { youtubeTvDialog(); });
      if (VT.device.isVidaa && VT.install.youtubeTv.installed() === true) {
        row('Quitar «YouTube sin anuncios»', null, null, function () {
          VT.ui.toast(VT.install.youtubeTv.remove() ? 'Quitada. Reinicia la TV para que desaparezca el ícono.' : 'La TV no dejó quitarla.', 5000);
          redraw();
        });
      }
      row('¿Puede esta TV usar VidaaTube sin el puente?', 'Revisa si la TV deja hablar con YouTube directo y qué funciones tiene',
        null, function () { VT.diag.dialog(); });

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
      row('Listas guardadas', null, function () { return VT.lib.lists().length + ' listas'; }, function () {
        VT.app.go('library');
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
