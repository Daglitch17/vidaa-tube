/* VidaaTube — "¿Quién está viendo?" and adding, renaming or deleting profiles (Ajustes › Perfil). ES5 only. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var t = VT.t;
  var P = VT.profiles;

  function avatar(p, big) {
    var a = el('div.who-avatar' + (big ? '.big' : ''), { text: p ? P.initial(p) : '+' });
    a.style.backgroundColor = p ? P.color(p) : 'transparent';
    return a;
  }

  /* a new profile: its name, then the app starts again in it, in the same language and country */
  function add() {
    return VT.ui.prompt(t('Nombre del perfil'), '', t('Tendrá su propio historial, canales, ajustes y cuenta de YouTube'))
      .then(function (name) {
        if (!name) return false;
        var S = VT.settings;
        var p = P.add(name.slice(0, 24), { lang: S.get('lang'), region: S.get('region') });
        P.use(p.id);
        return true;
      });
  }

  VT.ui.profiles = {
    avatar: avatar,
    add: add,

    /* the TV's profiles to choose from; resolves when the one already open is chosen (another one reloads the
       app in that profile) or Back is pressed */
    pick: function () {
      return new Promise(function (resolve) {
        var h;
        var row = el('div.who-list', { 'data-group': true });
        P.list().forEach(function (p) {
          var item = el('div.who-item', { 'data-f': true, 'data-autofocus': p.id === P.id() ? true : null },
                        [avatar(p, true), el('div.who-name', { text: P.name(p) })]);
          item.vtActivate = function () {
            if (p.id === P.id()) { P.asked(); h.close(); return; }
            P.use(p.id);
          };
          row.appendChild(item);
        });
        var plus = el('div.who-item.add', { 'data-f': true }, [avatar(null, true), el('div.who-name', { text: t('Agregar') })]);
        plus.vtActivate = function () { add(); };
        row.appendChild(plus);
        var box = el('div.who', null, [el('h1', { text: t('¿Quién está viendo?') }), row]);
        h = VT.ui.overlay(box, { onClose: function () { P.asked(); resolve(); } });
      });
    },

    rename: function () {
      var p = P.current();
      return VT.ui.prompt(t('Nombre del perfil'), p.name || '', null).then(function (name) {
        if (!name) return false;
        P.rename(p.id, name.slice(0, 24));
        return true;
      });
    },

    /* deletes the profile open now (never the first one) with its things and its YouTube account */
    remove: function () {
      var p = P.current();
      if (p.id === P.MAIN) return Promise.resolve(false);
      return VT.ui.confirm(t('¿Borrar el perfil {name}?', { name: P.name(p) }),
        t('Se borran su historial, sus canales, sus listas y sus ajustes de esta TV, y se cierra su cuenta de YouTube.'),
        t('Borrar')).then(function (yes) {
        if (!yes) return false;
        var done = VT.api.backend ? VT.api.backend.post('/api/account/signout', { profile: p.id }).catch(function () {})
                                  : Promise.resolve();
        return done.then(function () {
          P.remove(p.id);
          P.use(P.MAIN);
          return true;
        });
      });
    }
  };
})();
