/* VidaaTube — settings: only what is worth choosing. OK opens the choices; ← → change a value in place. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var S = VT.settings;
  var VERSION = '0.9.0';
  var t = VT.t;

  VT.screens.settings = function () {
    var sc = VT.ui.mainScreen('settings', 'keep');
    var side = sc.side;
    var list = el('div.settings-list');
    sc.page.appendChild(el('div.page-head', null, [el('h1', { text: t('Ajustes') })]));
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
      return choice(label, desc, key, [[true, t('Sí')], [false, t('No')]]);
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

    /* who is watching: each profile with its history, channels, settings and YouTube account */
    function profile() {
      var P = VT.profiles, me = P.current();
      section(t('Perfil'));
      row(t('Perfil'), t('Cada perfil tiene su historial, sus canales, sus ajustes y su cuenta de YouTube'), function () {
        return P.name(me);
      }, function () { VT.ui.profiles.pick(); }, null, P.color(me));
      row(t('Agregar un perfil'), null, null, function () { VT.ui.profiles.add(); });
      row(t('Cambiar el nombre'), null, function () { return me.name || ''; }, function () {
        VT.ui.profiles.rename().then(function (changed) { if (changed) redraw(); });
      });
      if (me.id !== P.MAIN) row(t('Borrar este perfil'), null, null, function () { VT.ui.profiles.remove(); });
    }

    function account() {
      section(t('Cuenta de YouTube'));
      if (!VT.api.canAccount()) {
        row(t('Iniciar sesión'), t('Primero conecta tu puente (abajo)'), function () { return t('No disponible'); }, function () {
          VT.ui.toast(t('Primero escribe la dirección de tu puente'));
        });
        return;
      }
      if (!VT.api.signedIn()) {
        var r = row(t('Iniciar sesión'), t('Tus suscripciones, recomendaciones, listas y Ver más tarde. ' +
          'Escribes un código en youtube.com/activate desde tu celular.'), null, function () {
          VT.ui.signIn().then(function (a) { if (a) rebuild('acct'); });
        });
        r.vtId = 'acct';
        return;
      }
      var who = row(t('Cuenta'), null, function () { return VT.api.account.name || t('Conectada'); }, function () {});
      who.vtId = 'acct';
      row(t('Cerrar sesión'), null, null, function () {
        VT.ui.signOut().then(function (done) { if (done) rebuild('acct'); });
      });
    }

    function bridge() {
      section(t('Puente'));
      text(t('Dirección del puente'), t('Tu Raspberry, por ejemplo {url}', { url: 'https://mi-vidaatube.duckdns.org:8787' }),
        'bridgeUrl', t('La dirección de tu puente'), function () { VT.app.restart(); }, ['https://', '.duckdns.org', ':8787'],
        function () {
          if (!VT.api.ready()) return t('Sin conexión');
          return t('{url} · conectado', { url: S.get('bridgeUrl') || t('Esta dirección') });
        });
    }

    /* the phone's page on the bridge: a QR code to open it */
    function phone() {
      if (!VT.phone.available()) return;
      section(t('Desde el celular'));
      row(t('Mandar videos desde el celular'), t('Pega un link de YouTube o busca desde tu celular, sin escribir con el control'),
        null, function () { VT.phone.dialog(); });
    }

    /* YouTube's language and country (all it offers): its titles, search and subtitles, and the menus */
    function language() {
      section(t('Idioma y país'));
      var I = VT.i18n;
      row(t('Idioma'), t('De YouTube y de los menús: títulos, búsqueda, subtítulos y audio doblado'), function () {
        return I.langName(S.get('lang'));
      }, function () {
        VT.ui.menu(t('Idioma'), I.LANGS.map(function (l) {
          return { label: l[1], checked: l[0] === S.get('lang'), onSelect: function () {
            if (l[0] === S.get('lang')) return;
            S.set('lang', l[0]);
            window.location.reload();             // the menus' words are read when the app starts
          } };
        }));
      });
      row(t('País'), t('Lo que YouTube te muestra como popular y en las búsquedas'), function () {
        return I.regionName(S.get('region'));
      }, function () {
        VT.ui.menu(t('País'), I.regions().map(function (r) {
          return { label: r[1], checked: r[0] === S.get('region'), onSelect: function () {
            if (r[0] === S.get('region')) return;
            S.set('region', r[0]);
            VT.app.restart();
          } };
        }));
      });
    }

    function playback() {
      section(t('Reproducción'));
      choice(t('Calidad máxima'), t('Baja sola si tu internet no alcanza'), 'maxHeight',
        [[480, '480p'], [720, '720p'], [1080, '1080p'], [2160, '4K']]);
      toggle(t('Reproducción automática'), t('Al terminar, sigue con un video relacionado'), 'autoplay');
      toggle(t('Subtítulos al empezar'), t('Si el video los tiene en tu idioma'), 'subtitles');
      choice(t('Tamaño de los subtítulos'), null, 'subSize',
        [['small', t('Pequeño')], ['normal', t('Normal')], ['large', t('Grande')], ['xlarge', t('Muy grande')]]);
    }

    function sponsorBlock() {
      section('SponsorBlock');
      var st = VT.lib.stats();
      var modes = [['recommended', t('Recomendado')], ['auto', t('Saltar todo solo')], ['button', t('Solo mostrar el botón')],
                   ['off', t('Desactivado')]];
      function current() { return S.get('sbEnabled') ? S.get('sbMode') : 'off'; }
      function set(m) {
        if (m === 'off') S.set('sbEnabled', false);
        else { S.set('sbEnabled', true); S.set('sbMode', m); }
        redraw();
      }
      row(t('Saltar patrocinios'), st.skips ? t('Llevas {n} saltos · {min} min ahorrados', { n: st.skips, min: Math.round(st.saved / 60) })
          : t('Patrocinios, intros y "suscríbete", marcados por la comunidad'), function () {
        for (var i = 0; i < modes.length; i++) if (modes[i][0] === current()) return modes[i][1];
        return '';
      }, function () {
        VT.ui.menu(t('Saltar patrocinios'), modes.map(function (o) {
          return { label: o[1], checked: o[0] === current(), onSelect: function () { set(o[0]); } };
        }));
      }, function (step) {
        var i = 0;
        for (var j = 0; j < modes.length; j++) if (modes[j][0] === current()) i = j;
        set(modes[(i + step + modes.length) % modes.length][0]);
      });
    }

    function appearance() {
      section(t('Apariencia'));
      choice(t('Tema'), null, 'theme', [['dark', t('Oscuro')], ['light', t('Claro')], ['black', t('Negro')]]);
      choice(t('Color de acento'), null, 'accent', VT.theme.COLORS.map(function (c) { return [c[0], c[1]]; }), null,
        function () { return VT.theme.hex(S.get('accent'), '#3ea6ff'); });
      choice(t('Tamaño de la interfaz'), t('Más grande si ves la pantalla de lejos'), 'uiScale',
        [[90, t('Chica')], [100, t('Normal')], [110, t('Grande')], [125, t('Muy grande')]]);
      choice(t('Títulos más claros (DeArrow)'), t('Títulos sin "clickbait", elegidos por la comunidad'), 'dearrow',
        [['off', t('No')], ['titles', t('Sí')]]);
      function topics() { return (S.get('homeTopics') || []).map(function (x) { return t(x); }).join(', '); }
      row(t('Temas del inicio'), t('Una fila por tema, separados por comas'), function () {
        return topics() || '—';
      }, function () {
        VT.ui.prompt(t('Temas del inicio'), topics(), t('Por ejemplo: Música, Robótica, Noticias'))
          .then(function (v) {
            if (v === null) return;
            S.set('homeTopics', v.split(',').map(function (t) { return t.trim(); })
              .filter(function (t) { return t; }).slice(0, 12));
            redraw();
          });
      });
    }

    function installRows() {
      section(t('Instalar en la TV'));
      row(t('Instalar en el menú de apps'), t('Para abrir VidaaTube desde el inicio de la TV'), function () {
        if (VT.install.launched()) return t('Abierta desde el menú');
        var inst = VT.device.isVidaa ? VT.install.installed() : null;
        if (inst === true) return t('Instalada');
        if (VT.install.available()) return t('Disponible');
        return VT.device.isVidaa ? t('No disponible aquí') : t('Solo en una TV VIDAA');
      }, function () {
        if (VT.install.available()) { VT.install.dialog(); return; }
        if (!VT.device.isVidaa) { VT.ui.toast(t('Abre VidaaTube en el navegador de tu TV VIDAA para instalarla'), 5000); return; }
        VT.ui.toast(VT.device.trusted === 'added'
          ? t('Cierra el navegador y vuelve a abrir VidaaTube: la TV deja instalar desde esta dirección después de confiar en ella')
          : t('Esta TV no deja instalar apps desde la página: guárdala en los favoritos del navegador'), 8000);
      });
      if (VT.device.isVidaa && VT.install.installed() === true) {
        row(t('Quitar del menú de apps'), null, null, function () {
          VT.ui.confirm(t('¿Quitar VidaaTube del menú de apps?'), t('Puedes volver a instalarla desde aquí.'), t('Quitar')).then(function (y) {
            if (!y) return;
            VT.ui.toast(VT.install.remove() ? t('Quitada. Reinicia la TV para que desaparezca el ícono.') : t('La TV no dejó quitarla.'), 5000);
            redraw();
          });
        });
      }
      if (VT.install.canRestore()) {
        row(t('Restaurar la lista de apps original'), t('Como estaba antes de que VidaaTube la cambiara'), null, function () {
          VT.ui.confirm(t('¿Restaurar la lista de apps?'), t('Vuelve a la lista de apps que tenía la TV antes de instalar VidaaTube.'), t('Restaurar')).then(function (y) {
            if (!y) return;
            VT.ui.toast(VT.install.restore() ? t('Lista restaurada. Reinicia la TV (desconéctala 10 segundos).') : t('La TV no aceptó la lista.'), 6000);
            redraw();
          });
        });
      }
    }

    function others() {
      section(t('Más'));
      row(t('Borrar historial'), t('Solo el de esta TV'), function () { return VT.tn('{n} video', '{n} videos', VT.lib.history().length); }, function () {
        VT.ui.confirm(t('¿Borrar el historial?'), t('Se borra solo de esta TV.'), t('Borrar')).then(function (y) {
          if (y) { VT.lib.clearHistory(); redraw(); VT.ui.toast(t('Historial borrado')); }
        });
      });
      row(t('Restablecer ajustes'), null, null, function () {
        VT.ui.confirm(t('¿Restablecer los ajustes?'), t('No borra tu historial ni tus canales.'), t('Restablecer')).then(function (y) {
          if (y) { S.reset(); window.location.reload(); }
        });
      });
      row('VidaaTube', t('Sin anuncios y con SponsorBlock'), function () {
        var ads = VT.api.status && VT.api.status.adsBlocked;
        return 'v' + VERSION + (ads && ads.total ? ' · ' + t('{n} anuncios bloqueados', { n: ads.total }) : '');
      }, function () {});
      row(t('Salir'), null, null, function () { VT.device.exit(); });
    }

    function build() {
      profile();
      account();
      bridge();
      phone();
      language();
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
