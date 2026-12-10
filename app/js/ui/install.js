/* VidaaTube — "add VidaaTube to the TV's apps", from the app itself: no DNS, no computer to set up.

   As stremio-vidaa-tv's install prompt does: VIDAA hands its install functions to a page whose address it trusts
   (device.js asks the TV to trust this one), and the app then offers to add itself to the TV's list of apps. Two
   ways: writing the entry into the TV's app list (websdk/Appinfo.json, the method of
   weinzii/vidaa-edge; never without reading it first), else Hisense_installApp (newer firmware may accept it and
   never show the icon). The list as it was before the first change is kept on the TV, to put it back.

   The entry opens the address the app was opened from (the bridge's, or a copy hosted on the web), with
   ?launcher=1: opened from the TV's apps, the app does not offer itself again. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  var APP_ID = 'vidaatube';
  var APP_NAME = 'VidaaTube';
  var OLD_ENTRIES = ['vidaatube-yttv'];  // entries earlier versions added, taken out of the TV's list
  var REGISTRY = 'websdk/Appinfo.json';
  var MODE = 6;
  var NEVER = 'vt.install.never';       // "no volver a preguntar"
  var DONE = 'vt.install.done';         // when it was installed from here
  var BACKUP = 'vt.install.backup';     // the TV's list of apps before the first change
  var ASKED = 'vt.install.asked';       // asked in this session (sessionStorage)
  var OFFER_DELAY = 6000;
  var AGAIN_MS = 30 * 24 * 3600 * 1000;

  function fn(name) { try { return typeof window[name] === 'function'; } catch (e) { return false; } }
  function canRegistry() { return fn('HiUtils_createRequest'); }
  function canLegacy() { return fn('Hisense_installApp'); }
  function launched() { return /[?&]launcher=1(&|$)/.test(window.location.search); }

  function session(key, value) {
    try {
      if (value === undefined) return window.sessionStorage.getItem(key);
      window.sessionStorage.setItem(key, value);
    } catch (e) { /* no session storage: asked again next time */ }
    return null;
  }

  /* the address the TV's apps will open: this copy of the app, keeping the source it was told to use */
  function base() { return window.location.origin + window.location.pathname.replace(/[^\/]*$/, ''); }
  function appUrl() {
    // the source goes with the entry: the TV's app view may not share the browser's saved settings
    var q = u.query(), keep = [], S = VT.settings;
    var bridge = q.bridge || (S.get('backend') !== 'invidious' ? S.get('bridgeUrl') : '');
    var invidious = q.invidious || (S.get('backend') === 'invidious' ? S.get('invidiousUrl') : '');
    if (bridge) keep.push('bridge=' + encodeURIComponent(bridge));
    if (invidious) keep.push('invidious=' + encodeURIComponent(invidious));
    keep.push('launcher=1');
    return base() + '?' + keep.join('&');
  }
  function iconUrl() { return base() + 'img/icono.png'; }
  var VIDAATUBE = { id: APP_ID, name: APP_NAME, url: appUrl, icon: iconUrl };

  // -- the TV's list of apps ---------------------------------------------------------------------------------

  function readRegistry() {
    try {
      var res = window.HiUtils_createRequest('fileRead', { path: REGISTRY, mode: MODE });
      if (!res || !res.ret) return null;
      var doc = JSON.parse(res.msg);
      return doc && doc.AppInfo && doc.AppInfo.length !== undefined ? { doc: doc, raw: res.msg } : null;
    } catch (e) {
      return null;
    }
  }
  function writeRegistry(text) {
    try {
      var res = window.HiUtils_createRequest('fileWrite', { path: REGISTRY, mode: MODE, writedata: text });
      return !!(res && res.ret);
    } catch (e) {
      return false;
    }
  }
  function indexOf(doc, id) {
    for (var i = 0; i < doc.AppInfo.length; i++) if (doc.AppInfo[i] && doc.AppInfo[i].Id === (id || APP_ID)) return i;
    return -1;
  }
  function entry(app) {
    app = app || VIDAATUBE;
    var url = app.url(), icon = app.icon();
    return { Id: app.id, AppName: app.name, Title: app.name, URL: url, StartCommand: url, IconURL: icon,
             Icon_96: icon, Image: icon, Thumb: icon, Type: 'Browser', InstallTime: new Date().toISOString().slice(0, 10),
             RunTimes: 0, StoreType: 'custom', PreInstall: false };
  }
  /* asks the launcher to load its list again (some firmware only does it after a restart) */
  function refreshLauncher(id) {
    var msg = JSON.stringify({ type: 'APPMessage', MsgType: 'appControl', action: 'updateAppState', source: 'browser',
      startAppType: 2, param: { event: 'AllAppsUpdate', SubModuleName: 'AllApps', startFrom: '', appInfo: id || APP_ID } });
    try {
      if (window.omi_platform && window.omi_platform.sendPlatformMessage) window.omi_platform.sendPlatformMessage(msg);
      else if (window.opera_omi && window.opera_omi.sendPlatformMessage) window.opera_omi.sendPlatformMessage(msg);
    } catch (e) { VT.log.warn('instalar: el menú no se refrescó', e.message); }
  }

  var RESTART = 'Apaga la TV y desconéctala 10 segundos: al encenderla, VidaaTube aparece al final de tus apps.';
  function restartText(app) { return RESTART.replace('VidaaTube', app.name); }
  var FALLBACK = ' Si no aparece (algunos proyectores no muestran apps de terceros), guarda esta página en los ' +
                 'favoritos del navegador de la TV: funciona igual.';

  function viaLegacy(app, resolve) {
    if (!canLegacy()) {
      resolve({ ok: false, text: 'La TV no dejó instalar apps desde esta página.' + FALLBACK });
      return;
    }
    try {
      window.Hisense_installApp(app.id, app.name, app.icon(), app.icon(), app.icon(), app.url(), 'store', function (code) {
        VT.log.info('instalar: Hisense_installApp respondió', code);
        refreshLauncher(app.id);
        if (code === 0) {
          if (app === VIDAATUBE) u.store.set(DONE, Date.now());
          resolve({ ok: true, method: 'legacy', text: 'La TV aceptó la instalación. ' + restartText(app) + FALLBACK });
        } else {
          resolve({ ok: false, text: 'La TV rechazó la instalación (código ' + code + ').' + FALLBACK });
        }
      });
    } catch (e) {
      resolve({ ok: false, text: 'La TV no dejó instalar apps desde esta página.' + FALLBACK });
    }
  }

  /* adds (or updates) an app in the TV's list */
  function installApp(app) {
    return new Promise(function (resolve) {
      if (canRegistry()) {
        var reg = readRegistry();
        if (reg) {
          // the list as it was before VidaaTube first touched it, to put it back from Ajustes
          if (!u.store.get(BACKUP, null)) u.store.set(BACKUP, reg.raw);
          var i = indexOf(reg.doc, app.id);
          if (i >= 0) reg.doc.AppInfo[i] = entry(app); else reg.doc.AppInfo.push(entry(app));
          if (writeRegistry(JSON.stringify(reg.doc))) {
            var check = readRegistry();
            refreshLauncher(app.id);
            if (check && indexOf(check.doc, app.id) >= 0) {
              if (app === VIDAATUBE) u.store.set(DONE, Date.now());
              VT.log.info('instalar:', app.name, 'en la lista de apps,', check.doc.AppInfo.length, 'apps');
              resolve({ ok: true, method: 'registry', text: 'Listo: ' + app.name + ' está en la lista de apps de tu TV. ' +
                restartText(app) + FALLBACK });
              return;
            }
          }
          VT.log.warn('instalar: la lista de apps no aceptó el cambio; probando Hisense_installApp');
        } else {
          // never written blind: a list that cannot be read could lose every installed app
          VT.log.warn('instalar: no se pudo leer la lista de apps; no se toca');
        }
      }
      viaLegacy(app, resolve);
    });
  }

  function removeApp(app) {
    if (canRegistry()) {
      var reg = readRegistry();
      if (reg && indexOf(reg.doc, app.id) >= 0) {
        reg.doc.AppInfo.splice(indexOf(reg.doc, app.id), 1);
        var ok = writeRegistry(JSON.stringify(reg.doc));
        refreshLauncher(app.id);
        if (ok && app === VIDAATUBE) u.store.remove(DONE);
        return ok;
      }
    }
    try {
      if (fn('Hisense_uninstallApp')) { window.Hisense_uninstallApp(app.id, function () { refreshLauncher(app.id); }); return true; }
    } catch (e) { /* nothing to do */ }
    return false;
  }

  function isInstalled(app) {
    if (canRegistry()) {
      var reg = readRegistry();
      if (reg) return indexOf(reg.doc, app.id) >= 0;
    }
    return null;
  }

  var install = VT.install = {
    /* the TV lets this page install apps */
    available: function () { return VT.device.isVidaa && (canRegistry() || canLegacy()); },
    launched: launched,
    url: appUrl,

    /* true / false when the TV's list can be read; null when it cannot tell */
    installed: function () {
      var known = isInstalled(VIDAATUBE);
      if (known !== null) return known;
      return launched() ? true : null;
    },
    run: function () { return installApp(VIDAATUBE); },
    remove: function () { return removeApp(VIDAATUBE); },

    /* keeps the TV's list current: takes out the entries earlier versions added and that are gone now
       ("YouTube sin anuncios"), and gives VidaaTube's own entry the current icon (only when the entry opens this
       same copy of the app: one opened from somewhere else for a test does not take it over) */
    tidy: function () {
      if (!canRegistry()) return;
      var reg = readRegistry();
      if (!reg) return;
      var changed = false, icon = iconUrl();
      var kept = reg.doc.AppInfo.filter(function (a) { return !a || OLD_ENTRIES.indexOf(a.Id) < 0; });
      if (kept.length !== reg.doc.AppInfo.length) { reg.doc.AppInfo = kept; changed = true; }
      var i = indexOf(reg.doc, APP_ID);
      var mine = i >= 0 ? reg.doc.AppInfo[i] : null;
      if (mine && String(mine.URL || '').indexOf(base()) === 0 && mine.IconURL !== icon) {
        mine.IconURL = mine.Icon_96 = mine.Image = mine.Thumb = icon;
        changed = true;
      }
      if (changed && writeRegistry(JSON.stringify(reg.doc))) {
        refreshLauncher(APP_ID);
        VT.log.info('instalar: lista de apps al día (ícono y entradas viejas)');
      }
    },

    /* puts back the TV's list of apps as it was before VidaaTube changed it */
    canRestore: function () { return canRegistry() && !!u.store.get(BACKUP, null); },
    restore: function () {
      var raw = u.store.get(BACKUP, null);
      if (!raw || !canRegistry()) return false;
      try { JSON.parse(raw); } catch (e) { return false; }
      var ok = writeRegistry(raw);
      refreshLauncher(APP_ID);
      if (ok) u.store.remove(DONE);
      return ok;
    },

    /* the window that offers it (also from Ajustes) */
    dialog: function () {
      var h = null;
      var text = el('p', { text: 'Agrégala al menú de apps de tu TV: se abre con el control, con las flechas en vez del ' +
        'cursor, y sin escribir la dirección. No hace falta cambiar el DNS.' });
      var where = el('p.install-url', { text: 'Abrirá: ' + appUrl().replace(/[?&]launcher=1$/, '') });
      var yes = VT.ui.button('Instalar', function () {
        u.empty(buttons);
        text.textContent = 'Instalando…';
        install.run().then(function (r) {
          text.textContent = r.text;
          var okBtn = VT.ui.button('Entendido', function () { h.close(); }, true);
          buttons.appendChild(okBtn);
          VT.nav.focus(okBtn);
        });
      }, true);
      var later = VT.ui.button('Ahora no', function () { h.close(); });
      var never = VT.ui.button('No volver a preguntar', function () {
        u.store.set(NEVER, true);
        h.close();
        VT.ui.toast('Puedes instalarla cuando quieras desde <b>Ajustes</b>');
      });
      var buttons = el('div', null, [yes, later, never]);
      var box = el('div.dialog.wide', null, [el('h2', { text: 'Instalar VidaaTube en tu TV' }), text, where, buttons]);
      h = VT.ui.overlay(box);
      session(ASKED, '1');
      return h;
    },

    /* offered once a session on a VIDAA TV that allows it, when it is not installed yet */
    offer: function () {
      if (!VT.device.isVidaa || launched() || !install.available()) return;
      if (u.store.get(NEVER, false) || session(ASKED)) return;
      var done = u.store.get(DONE, 0);
      if (done && Date.now() - done < AGAIN_MS) return;
      setTimeout(function () {
        var current = VT.app.current();
        if (session(ASKED) || !current || current.name === 'player') return;
        if (VT.nav.top() && VT.nav.top() !== current.layer) return;   // a dialog or a panel is open
        if (install.installed() === true) return;
        install.dialog();
      }, OFFER_DELAY);
    }
  };
})();
