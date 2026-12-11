/* VidaaTube — the bridge (bridge/vidaatube.py on a computer of the same network) as the app's source. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;

  function Bridge(base) {
    this.kind = 'bridge';
    this.base = (base || '').replace(/\/+$/, '');
  }

  /* every request carries the language and country of Ajustes (YouTube answers in them) and the profile (the
     bridge keeps a YouTube account for each) */
  Bridge.prototype.url = function (path, params) {
    var S = VT.settings, profile = VT.profiles.id();
    return this.base + path + u.qs(u.assign({ hl: S.get('lang'), gl: S.get('region'),
                                              profile: profile === VT.profiles.MAIN ? null : profile }, params || {}));
  };
  Bridge.prototype.abs = function (path) {
    if (!path) return path;
    return path.charAt(0) === '/' ? this.base + path : path;
  };

  Bridge.prototype.status = function () { return u.getJSON(this.url('/api/status'), { timeout: 4000 }); };

  Bridge.prototype.search = function (q, cont, videosOnly) {
    return u.getJSON(this.url('/api/search', { q: q, cont: cont, videos: videosOnly ? 1 : null }));
  };

  Bridge.prototype.suggest = function (q) {
    return u.getJSON(this.url('/api/suggest', { q: q }), { timeout: 5000 })
      .then(function (r) { return r.suggestions || []; });
  };

  Bridge.prototype.channel = function (id, cont, tab) {
    return u.getJSON(this.url('/api/channel', { id: id, cont: cont, tab: tab && tab !== 'videos' ? tab : null }));
  };

  Bridge.prototype.next = function (id) { return u.getJSON(this.url('/api/next', { id: id })); };

  Bridge.prototype.feed = function (ids) {
    if (!ids.length) return Promise.resolve([]);
    return u.getJSON(this.url('/api/feed', { ids: ids.join(',') }), { timeout: 30000 })
      .then(function (r) { return r.items || []; });
  };

  Bridge.prototype.video = function (id, opts) {
    var self = this;
    opts = opts || {};
    return u.getJSON(this.url('/api/video', { id: id, maxh: opts.maxHeight, codec: opts.codec, fresh: opts.fresh ? 1 : null }),
      { timeout: 45000 }).then(function (info) {
      info.dash = self.abs(info.dash);
      info.progressive = self.abs(info.progressive);
      info.hls = self.abs(info.hls);
      (info.captions || []).forEach(function (c) { c.url = self.abs(c.url); });
      return info;
    });
  };

  Bridge.prototype.segments = function (id, categories) {
    return u.getJSON(this.url('/api/sb', { id: id, cats: categories.join(',') }), { timeout: 8000 })
      .then(function (r) { return r.segments || []; });
  };

  Bridge.prototype.viewed = function (uuid) {
    return u.http('POST', this.url('/api/sb/viewed', { uuid: uuid }), { json: false }).catch(function () {});
  };

  Bridge.prototype.logUrl = function () { return this.url('/__log'); };

  /* ---- your YouTube account (signed in on the bridge: the TV never holds the token) ---- */
  Bridge.prototype.post = function (path, params, timeout) {
    return u.http('POST', this.url(path, params), { timeout: timeout || 20000 });
  };
  Bridge.prototype.account = function () { return u.getJSON(this.url('/api/account'), { timeout: 5000 }); };
  Bridge.prototype.accountStart = function () { return this.post('/api/account/start'); };
  Bridge.prototype.accountPoll = function () { return u.getJSON(this.url('/api/account/poll')); };
  Bridge.prototype.signOut = function () { return this.post('/api/account/signout'); };
  Bridge.prototype.accountFeed = function (id, cont) {
    return u.getJSON(this.url('/api/feed/account', { id: id, cont: cont }), { timeout: 30000 });
  };
  Bridge.prototype.playlist = function (id, cont) {
    return u.getJSON(this.url('/api/playlist', { id: id, cont: cont }), { timeout: 30000 });
  };
  Bridge.prototype.state = function (id) { return u.getJSON(this.url('/api/state', { id: id })); };
  Bridge.prototype.rate = function (id, rating) { return this.post('/api/rate', { id: id, r: rating }); };
  Bridge.prototype.subscribe = function (channelId, on) {
    return this.post('/api/subscribe', { channel: channelId, on: on ? 1 : 0 });
  };
  Bridge.prototype.watchLater = function (id) { return this.post('/api/watchlater', { id: id }); };
  Bridge.prototype.watch = function (params) { return this.post('/api/watch', params, 15000); };

  /* ---- Return YouTube Dislike and DeArrow, asked by the bridge ---- */
  Bridge.prototype.votes = function (id) { return u.getJSON(this.url('/api/votes', { id: id }), { timeout: 8000 }); };
  Bridge.prototype.branding = function (ids) {
    return u.getJSON(this.url('/api/branding', { ids: ids.join(',') }), { timeout: 15000 });
  };

  VT.BridgeBackend = Bridge;
})();
