/* VidaaTube — the source in use (bridge or Invidious), and what is kept on the TV: followed channels, history. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var S = VT.settings;

  var events = new u.Emitter();

  var api = VT.api = {
    backend: null,
    status: null,
    error: null,

    /* Chooses the source. URL parameters (?bridge=… or ?invidious=…) are kept as settings, so a launcher entry or
       a bookmark can carry them. */
    init: function () {
      var params = u.query();
      if (params.bridge != null) { S.set('backend', 'bridge'); S.set('bridgeUrl', params.bridge); }
      if (params.invidious) { S.set('backend', 'invidious'); S.set('invidiousUrl', params.invidious); }
      var mode = S.get('backend');
      var tries = [];
      if (mode === 'invidious') tries.push(['invidious', S.get('invidiousUrl')]);
      else if (mode === 'bridge') tries.push(['bridge', S.get('bridgeUrl')]);
      else {
        tries.push(['bridge', S.get('bridgeUrl')]);
        if (S.get('invidiousUrl')) tries.push(['invidious', S.get('invidiousUrl')]);
      }
      api.backend = null;
      api.error = null;
      function next(i) {
        if (i >= tries.length) {
          api.error = api.error || 'No encontré el puente ni una instancia de Invidious.';
          return Promise.resolve(null);
        }
        var kind = tries[i][0], base = tries[i][1] || '';
        if (kind === 'invidious' && !base) return next(i + 1);
        if (kind === 'bridge' && !base && window.location.protocol === 'file:') return next(i + 1);
        if (kind === 'bridge' && window.location.protocol === 'https:' && /^http:/i.test(base)) {
          // a copy hosted on the web (https) cannot ask a bridge on http: the TV blocks it. The app is opened
          // from the bridge's own address instead (api.bridgeToOpen, offered on the home screen).
          api.bridgeToOpen = base;
          api.error = 'Esta copia de VidaaTube está en internet (https) y la TV no la deja hablar con el puente (http)';
          return next(i + 1);
        }
        if (kind === 'bridge' && !base && api.hosted()) return next(i + 1);
        var backend = kind === 'bridge' ? new VT.BridgeBackend(base) : new VT.InvidiousBackend(base);
        return backend.status().then(function (status) {
          api.backend = backend;
          api.status = status || {};
          VT.log.info('fuente:', kind, base || window.location.origin, JSON.stringify(status));
          return api.refreshAccount().then(function () { return backend; });
        }, function (err) {
          api.error = (kind === 'bridge' ? 'Puente' : 'Invidious') + ' (' + (base || window.location.origin) + '): ' + err.message;
          return next(i + 1);
        });
      }
      return next(0);
    },

    ready: function () { return !!api.backend; },
    bridgeToOpen: '',
    /* a copy served from the web (GitHub Pages), not by the bridge */
    hosted: function () { return /\.github\.io$/i.test(window.location.hostname); },

    /* your YouTube account: only through the bridge, which keeps the token on the computer */
    account: { signedIn: false, name: '' },
    canAccount: function () { return !!(api.backend && api.backend.accountStart); },
    signedIn: function () { return api.canAccount() && api.account.signedIn; },
    refreshAccount: function () {
      if (!api.canAccount()) { api.account = { signedIn: false, name: '' }; return Promise.resolve(api.account); }
      return api.backend.account().then(function (a) {
        api.account = a || { signedIn: false, name: '' };
        return api.account;
      }, function () { return api.account; });
    },
    setAccount: function (a) {
      api.account = a || { signedIn: false, name: '' };
      events.emit('account', api.account);
    },
    /* a call that needs the account; "login" errors mean the bridge lost the session */
    _mine: function (name, args) {
      if (!api.signedIn()) return Promise.reject({ kind: 'login', message: 'Inicia sesión en Ajustes › Cuenta de YouTube' });
      return api._call(name, args).catch(function (err) {
        if (err && err.kind === 'login') api.setAccount({ signedIn: false, name: '' });
        throw err;
      });
    },
    accountFeed: function (id, cont) { return api._mine('accountFeed', [id, cont]).then(api._filter); },
    state: function (id) { return api._mine('state', [id]); },
    rate: function (id, rating) { return api._mine('rate', [id, rating]); },
    subscribe: function (channelId, on) { return api._mine('subscribe', [channelId, on]); },
    watchLater: function (id) { return api._mine('watchLater', [id]); },
    watch: function (params) { return api._mine('watch', [params]); },
    playlist: function (id, cont) { return api._call('playlist', [id, cont]); },
    votes: function (id) { return api._call('votes', [id]); },
    branding: function (ids) { return api._call('branding', [ids]); },
    on: function (n, f) { events.on(n, f); },
    kind: function () { return api.backend ? api.backend.kind : ''; },
    mock: function () { return !!(api.status && api.status.mock); },

    _call: function (name, args) {
      if (!api.backend) return Promise.reject({ kind: 'setup', message: api.error || 'Sin fuente de videos' });
      return api.backend[name].apply(api.backend, args);
    },
    search: function (q, cont, videosOnly) { return api._call('search', [q, cont, videosOnly]).then(api._filter); },
    suggest: function (q) { return api._call('suggest', [q]); },
    channel: function (id, cont, tab) { return api._call('channel', [id, cont, tab]); },
    next: function (id) { return api._call('next', [id]); },
    feed: function (ids) { return api._call('feed', [ids]); },
    video: function (id, opts) { return api._call('video', [id, opts]); },
    segments: function (id, cats) { return api._call('segments', [id, cats]); },
    viewed: function (uuid) { return api._call('viewed', [uuid]); },

    /* Shorts out of lists when the setting says so (search results that are only Shorts stay) */
    _filter: function (page) {
      if (S.get('hideShorts') && page && page.items) {
        var kept = page.items.filter(function (it) { return !it.short; });
        if (kept.length) page.items = kept;
      }
      return page;
    },

    /* demo mode draws its own pictures */
    img: function (url) {
      if (!url || !api.mock()) return url;
      var m = /\/vi\/([^\/]+)\//.exec(url);
      if (m) return '/mock/thumb/' + m[1] + '.svg';
      var sb = /\/sb\/[^\/]+\/storyboard[^\/]*\/(M\d+)\.jpg/.exec(url);
      if (sb) return '/mock/sb/' + sb[1] + '.jpg';
      var d = /dearrow-thumb.*videoID=([\w-]+)/.exec(url);
      if (d) return '/mock/thumb/da' + d[1] + '.svg';
      if (/ggpht\.com\/mock/.test(url)) return '/mock/avatar.svg';
      return url;
    }
  };

  /* ---- kept on the TV ---------------------------------------------------------------------------------------- */

  var FOLLOWS = 'vt.follows', HISTORY = 'vt.history', STATS = 'vt.stats', LISTS = 'vt.lists';

  VT.lib = {
    on: function (n, f) { events.on(n, f); },

    follows: function () { return u.store.get(FOLLOWS, []); },
    isFollowing: function (id) {
      return VT.lib.follows().some(function (c) { return c.id === id; });
    },
    follow: function (ch) {
      var list = VT.lib.follows().filter(function (c) { return c.id !== ch.id; });
      list.unshift({ id: ch.id, title: ch.title, thumb: ch.thumb || '' });
      u.store.set(FOLLOWS, list.slice(0, 200));
      events.emit('follows');
    },
    unfollow: function (id) {
      u.store.set(FOLLOWS, VT.lib.follows().filter(function (c) { return c.id !== id; }));
      events.emit('follows');
    },

    /* history: {id: {id, title, channel, channelId, duration, t, at}} */
    history: function () {
      var map = u.store.get(HISTORY, {});
      var list = [];
      for (var k in map) list.push(map[k]);
      list.sort(function (a, b) { return b.at - a.at; });
      return list;
    },
    progress: function (id) { var e = u.store.get(HISTORY, {})[id]; return e || null; },
    remember: function (entry) {
      var map = u.store.get(HISTORY, {});
      map[entry.id] = u.assign(map[entry.id] || {}, entry, { at: Date.now() });
      var list = [];
      for (var k in map) list.push(map[k]);
      if (list.length > 300) {
        list.sort(function (a, b) { return b.at - a.at; });
        map = {};
        list.slice(0, 250).forEach(function (e) { map[e.id] = e; });
      }
      u.store.set(HISTORY, map);
    },
    forget: function (id) {
      var map = u.store.get(HISTORY, {});
      delete map[id];
      u.store.set(HISTORY, map);
    },
    clearHistory: function () { u.store.set(HISTORY, {}); events.emit('history'); },

    /* playlists saved on the TV (no account needed): [{id, title, channel, count, thumb}] */
    lists: function () { return u.store.get(LISTS, []); },
    isSaved: function (id) { return VT.lib.lists().some(function (p) { return p.id === id; }); },
    saveList: function (p) {
      var list = VT.lib.lists().filter(function (x) { return x.id !== p.id; });
      list.unshift({ type: 'playlist', id: p.id, title: p.title || '', channel: p.channel || '', count: p.count || '',
                     thumb: p.thumb || '' });
      u.store.set(LISTS, list.slice(0, 100));
      events.emit('lists');
    },
    unsaveList: function (id) {
      u.store.set(LISTS, VT.lib.lists().filter(function (x) { return x.id !== id; }));
      events.emit('lists');
    },

    /* SponsorBlock's counters, as ReVanced keeps them (segments skipped, time saved) */
    stats: function () { return u.store.get(STATS, { skips: 0, saved: 0 }); },
    addSkip: function (seconds) {
      var s = VT.lib.stats();
      s.skips += 1;
      s.saved += Math.max(0, seconds);
      u.store.set(STATS, s);
    }
  };
})();
