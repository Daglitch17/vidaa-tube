/* VidaaTube — profiles: each person of the TV with their own history, channels, saved playlists, settings and
   YouTube account (the bridge keeps one per profile). The first profile keeps the keys the app always used, so
   nothing moves; another profile's data goes in vt.<profile>.<name>. Loaded first: the others ask it for their
   keys. ES5 only. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};

  var KEY = 'vt.profiles';
  var ASKED = 'vt.profiles.asked';        // "¿Quién está viendo?" already answered in this launch (sessionStorage)
  var MAIN = 'main';
  var OWN = ['vt.settings', 'vt.follows', 'vt.history', 'vt.stats', 'vt.lists'];   // what each profile has
  var COLORS = ['#ff4e45', '#3ea6ff', '#2bd46a', '#ffd21f', '#a259ff', '#ff7a1a', '#ff2d8a', '#00d1e0'];

  function read(store, key) {
    try { return JSON.parse(window[store].getItem(key)); } catch (e) { return null; }
  }
  function write(store, key, value) {
    try { window[store].setItem(key, JSON.stringify(value)); } catch (e) { /* full or forbidden */ }
  }

  var data = read('localStorage', KEY);
  if (!data || !data.list || !data.list.length) data = { list: [{ id: MAIN, name: '', color: 0 }], current: MAIN };
  function find(id) {
    for (var i = 0; i < data.list.length; i++) if (data.list[i].id === id) return data.list[i];
    return null;
  }
  if (!find(MAIN)) data.list.unshift({ id: MAIN, name: '', color: 0 });
  if (!find(data.current)) data.current = MAIN;
  var current = data.current;             // fixed while the page lives: changing profile reloads it

  function keyOf(id, name) { return id === MAIN ? name : name.replace(/^vt\./, 'vt.' + id + '.'); }

  var P = VT.profiles = {
    MAIN: MAIN,
    list: function () { return data.list.slice(); },
    id: function () { return current; },
    current: function () { return find(current); },
    get: find,
    /* where this profile keeps one of its things in localStorage */
    key: function (name) { return keyOf(current, name); },
    name: function (p) { return (p && p.name) || VT.t('Principal'); },
    color: function (p) { return COLORS[((p && p.color) || 0) % COLORS.length]; },
    initial: function (p) { return P.name(p).replace(/^\s+/, '').charAt(0).toUpperCase() || '?'; },

    add: function (name, copy) {
      var used = {};
      data.list.forEach(function (p) { used[p.color] = true; });
      var color = 0;
      while (used[color] && color < COLORS.length) color++;
      var p = { id: 'p' + Date.now().toString(36), name: name, color: color % COLORS.length };
      data.list.push(p);
      write('localStorage', KEY, data);
      if (copy) write('localStorage', keyOf(p.id, 'vt.settings'), copy);   // starts in the same language
      return p;
    },
    rename: function (id, name) {
      var p = find(id);
      if (!p) return;
      p.name = name;
      write('localStorage', KEY, data);
    },
    remove: function (id) {
      if (id === MAIN || !find(id)) return false;
      data.list = data.list.filter(function (p) { return p.id !== id; });
      if (data.current === id) data.current = MAIN;
      write('localStorage', KEY, data);
      OWN.forEach(function (name) {
        try { window.localStorage.removeItem(keyOf(id, name)); } catch (e) { /* nothing to remove */ }
      });
      return true;
    },
    /* another profile: the page starts again with its things */
    use: function (id) {
      if (!find(id)) return;
      data.current = id;
      write('localStorage', KEY, data);
      write('sessionStorage', ASKED, true);
      window.location.reload();
    },
    /* "¿Quién está viendo?" when the app opens, if the TV has more than one profile */
    shouldAsk: function () { return data.list.length > 1 && !read('sessionStorage', ASKED); },
    asked: function () { write('sessionStorage', ASKED, true); }
  };
})();
