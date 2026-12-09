/* VidaaTube — an Invidious instance as the app's source, for a copy of the app hosted without the bridge
   (GitHub Pages). Invidious answers with CORS headers and proxies the video itself (local=true). SponsorBlock is
   asked directly. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var SPONSORBLOCK = 'https://sponsor.ajay.app';

  function thumbOf(id) { return 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'; }

  function https(url) { return url && url.indexOf('//') === 0 ? 'https:' + url : url; }

  function avatar(list) {
    var best = '';
    (list || []).forEach(function (t) { if (!best || (t.width && t.width <= 176)) best = https(t.url); });
    return best;
  }

  function video(v) {
    var secs = v.lengthSeconds || 0;
    return {
      type: 'video', id: v.videoId, title: v.title || '', channel: v.author || '', channelId: v.authorId || '',
      duration: secs, durationText: secs ? u.time(secs) : '',
      views: v.viewCountText || (v.viewCount != null ? u.count(v.viewCount) + ' vistas' : ''),
      published: v.publishedText || '', publishedAt: v.published ? new Date(v.published * 1000).toISOString() : null,
      thumb: thumbOf(v.videoId), live: !!v.liveNow, short: false
    };
  }

  function channel(c) {
    return {
      type: 'channel', id: c.authorId, title: c.author || '', thumb: avatar(c.authorThumbnails),
      subs: c.subCount != null ? u.count(c.subCount) + ' suscriptores' : '', handle: c.channelHandle || ''
    };
  }

  function Invidious(base) {
    this.kind = 'invidious';
    this.base = (base || '').replace(/\/+$/, '');
    this._videos = {};
  }

  Invidious.prototype.abs = function (path) {
    return path && path.charAt(0) === '/' ? this.base + path : path;
  };

  Invidious.prototype.get = function (path, params, timeout) {
    return u.getJSON(this.base + path + u.qs(params || {}), { timeout: timeout || 20000 });
  };

  Invidious.prototype.status = function () {
    return this.get('/api/v1/stats', null, 5000).then(function (s) {
      return { name: 'Invidious', bridge: false, version: s && s.software ? s.software.version : '' };
    });
  };

  Invidious.prototype.search = function (q, cont, videosOnly) {
    var page = cont ? parseInt(cont, 10) : 1;
    return this.get('/api/v1/search', { q: q, page: page, type: videosOnly ? 'video' : 'all', hl: 'es', region: 'MX' })
      .then(function (list) {
        var items = [];
        (list || []).forEach(function (it) {
          if (it.type === 'video') items.push(video(it));
          else if (it.type === 'channel') items.push(channel(it));
          else if (it.type === 'playlist') items.push(playlistItem(it));
        });
        return { items: items, cont: items.length ? String(page + 1) : null };
      });
  };

  Invidious.prototype.suggest = function (q) {
    return this.get('/api/v1/search/suggestions', { q: q }, 5000).then(function (r) { return (r && r.suggestions) || []; });
  };

  /* Invidious's storyboards as the app's seek previews: the largest at most 320 pixels wide */
  function storyboardOf(list, duration) {
    var best = null;
    (list || []).forEach(function (s) {
      if (!s || !s.templateUrl || s.width > 320 || !s.storyboardWidth || !s.storyboardHeight) return;
      if (!best || s.width > best.width) best = s;
    });
    if (!best || !(best.storyboardCount > 0)) return null;
    var sheets = [];
    for (var i = 0; i < Math.min(best.storyboardCount, 200); i++) sheets.push(https(best.templateUrl.replace('$M', i)));
    var count = best.count || best.storyboardCount * best.storyboardWidth * best.storyboardHeight;
    return { width: best.width, height: best.height, count: count, cols: best.storyboardWidth,
             rows: best.storyboardHeight, interval: best.interval || Math.max(1, Math.floor(duration * 1000 / count)),
             sheets: sheets };
  }

  function playlistItem(p) {
    var first = (p.videos && p.videos[0]) || {};
    return { type: 'playlist', id: p.playlistId, title: p.title || '', channel: p.author || '',
             count: p.videoCount != null ? p.videoCount + ' videos' : '',
             thumb: first.videoId ? thumbOf(first.videoId) : https(p.playlistThumbnail || '') };
  }

  Invidious.prototype.playlist = function (id, cont) {
    var page = cont ? parseInt(cont, 10) : 1;
    return this.get('/api/v1/playlists/' + encodeURIComponent(id), { page: page }).then(function (p) {
      var items = (p.videos || []).map(video);
      return { playlist: { id: id, title: p.title || '', channel: p.author || '',
                           count: p.videoCount != null ? p.videoCount + ' videos' : '' },
               items: items, cont: items.length >= 100 ? String(page + 1) : null };
    });
  };

  /* Return YouTube Dislike and DeArrow answer with CORS headers: asked directly */
  Invidious.prototype.votes = function (id) {
    return u.getJSON('https://returnyoutubedislikeapi.com/votes' + u.qs({ videoId: id }), { timeout: 8000 })
      .then(function (r) { return { likes: r.likes, dislikes: r.dislikes }; });
  };

  Invidious.prototype.branding = function (ids) {
    var found = {};
    return Promise.all(ids.slice(0, 20).map(function (id) {
      return u.getJSON(SPONSORBLOCK + '/api/branding' + u.qs({ videoID: id }), { timeout: 10000 }).then(function (d) {
        function trusted(e) { return e.locked || (typeof e.votes === 'number' && e.votes >= 0); }
        var out = { title: '', thumbTime: null };
        var t = (d.titles || []).filter(trusted)[0];
        if (t && !t.original) out.title = String(t.title || '').replace(/>/g, '');
        var th = (d.thumbnails || []).filter(trusted)[0];
        if (th && !th.original && typeof th.timestamp === 'number') out.thumbTime = th.timestamp;
        if (out.title || out.thumbTime !== null) found[id] = out;
      }, function () {});
    })).then(function () { return found; });
  };

  Invidious.prototype.channel = function (id, cont, tab) {
    var self = this;
    if (tab === 'playlists') {
      return this.get('/api/v1/channels/' + encodeURIComponent(id) + '/playlists', { continuation: cont })
        .then(function (r) { return { channel: { id: id }, items: (r.playlists || []).map(playlistItem), cont: r.continuation || null }; });
    }
    var videos = this.get('/api/v1/channels/' + encodeURIComponent(id) + (tab === 'live' ? '/streams' : '/videos'),
      { continuation: cont });
    if (cont) {
      return videos.then(function (r) { return { items: (r.videos || []).map(video), cont: r.continuation || null }; });
    }
    var head = this.get('/api/v1/channels/' + encodeURIComponent(id));
    return Promise.all([head, videos]).then(function (both) {
      var c = both[0], r = both[1];
      return {
        channel: { id: id, title: c.author || '', thumb: avatar(c.authorThumbnails), handle: '',
                   subs: c.subCount != null ? u.count(c.subCount) + ' suscriptores' : '', description: c.description || '' },
        items: (r.videos || []).map(video), cont: r.continuation || null
      };
    });
  };

  Invidious.prototype._video = function (id) {
    if (!this._videos[id]) {
      var self = this;
      this._videos[id] = this.get('/api/v1/videos/' + encodeURIComponent(id), { local: 'true' }, 30000)
        .catch(function (e) { delete self._videos[id]; throw e; });
    }
    return this._videos[id];
  };

  Invidious.prototype.next = function (id) {
    return this._video(id).then(function (v) {
      return {
        related: (v.recommendedVideos || []).map(video),
        views: v.viewCount != null ? u.count(v.viewCount) + ' vistas' : '',
        date: v.publishedText || '',
        owner: { title: v.author, id: v.authorId, thumb: avatar(v.authorThumbnails), subs: v.subCountText || '' },
        chapters: []
      };
    });
  };

  Invidious.prototype.feed = function (ids) {
    var self = this;
    var jobs = ids.slice(0, 30).map(function (id) {
      return self.get('/api/v1/channels/' + encodeURIComponent(id) + '/videos').then(function (r) {
        return (r.videos || []).slice(0, 10).map(video);
      }, function () { return []; });
    });
    return Promise.all(jobs).then(function (lists) {
      var all = [];
      lists.forEach(function (l) { all = all.concat(l); });
      all.sort(function (a, b) { return (b.publishedAt || '') < (a.publishedAt || '') ? -1 : 1; });
      return all.slice(0, 120);
    });
  };

  Invidious.prototype.video = function (id) {
    var self = this;
    return this._video(id).then(function (v) {
      var muxed = (v.formatStreams || []);
      var progressive = muxed.length ? self.abs(muxed[muxed.length - 1].url) : null;
      var heights = [];
      (v.adaptiveFormats || []).forEach(function (f) {
        var h = parseInt(f.resolution, 10);
        if (h && heights.indexOf(h) < 0) heights.push(h);
      });
      heights.sort(function (a, b) { return b - a; });
      return {
        id: id, title: v.title || '', description: v.description || '', channel: v.author || '',
        channelId: v.authorId || '', duration: v.lengthSeconds || 0, live: !!v.liveNow,
        client: 'Invidious', mode: 'dash', height: heights[0] || 360, heights: heights, codec: '',
        dash: v.liveNow ? null : self.base + '/api/manifest/dash/id/' + encodeURIComponent(id) + '?local=true',
        progressive: progressive, hls: v.hlsUrl ? self.abs(v.hlsUrl) : null,
        storyboard: storyboardOf(v.storyboards, v.lengthSeconds || 0),
        captions: (v.captions || []).map(function (c) {
          return { lang: c.language_code || c.languageCode || '', name: c.label || '', auto: /auto/i.test(c.label || ''),
                   url: self.abs(c.url) };
        }),
        adsBlocked: 0
      };
    });
  };

  Invidious.prototype.segments = function (id, categories) {
    var url = SPONSORBLOCK + '/api/skipSegments' + u.qs({
      videoID: id, categories: JSON.stringify(categories), actionTypes: JSON.stringify(['skip', 'poi'])
    });
    return u.getJSON(url, { timeout: 8000 }).then(function (list) {
      return (list || []).map(function (s) {
        return { start: s.segment[0], end: s.segment[1], category: s.category, uuid: s.UUID,
                 actionType: s.actionType || 'skip', locked: !!s.locked, votes: s.votes || 0 };
      });
    }, function (err) {
      if (err.status === 404) return [];   // SponsorBlock's way of saying "none"
      throw err;
    });
  };

  Invidious.prototype.viewed = function (uuid) {
    return u.http('POST', SPONSORBLOCK + '/api/viewedVideoSponsorTime' + u.qs({ UUID: uuid }), { json: false })
      .catch(function () {});
  };

  Invidious.prototype.logUrl = function () { return null; };

  VT.InvidiousBackend = Invidious;
})();
