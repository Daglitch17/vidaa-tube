/* VidaaTube — plays a video: Shaka Player (DASH, separate audio and video up to 1080p; HLS for live streams, its
   MPEG-TS turned into MP4 by Shaka's transmuxer) when the TV has MediaSource, else the 360p file with sound in a
   plain <video>. Shaka is loaded only when first needed. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var S = VT.settings;

  var shakaReady = null;
  function loadShaka() {
    if (!shakaReady) {
      shakaReady = u.loadScript('vendor/shaka-player.compiled.js').then(function () {
        window.shaka.polyfill.installAll();
        var ok = window.shaka.Player.isBrowserSupported();
        VT.log.info('shaka', window.shaka.Player.version, ok ? 'soportado' : 'NO soportado');
        return ok;
      }, function (err) {
        VT.log.warn('shaka no cargó:', err.message);
        return false;
      });
    }
    return shakaReady;
  }

  function Engine(video) {
    this.video = video;
    this.player = null;
    this.mode = '';
    this.info = null;
    this.events = new u.Emitter();
    this.fixedHeight = 0;
  }

  var P = Engine.prototype;

  P.on = function (name, fn) { this.events.on(name, fn); };

  P.load = function (info, start) {
    var self = this;
    this.unload();
    this.info = info;
    var mse = typeof window.MediaSource === 'function';
    var hlsOnly = info.hls && !info.dash && !info.progressive;      // what yt-dlp may give for a video
    if (info.hls && (info.live || hlsOnly)) {
      if (mse) {
        return this._loadShaka(info.hls, info.live ? null : start).then(function () {
          self.mode = info.live ? 'en vivo (HLS)' : 'HLS';
        }, function (err) {
          VT.log.warn('HLS con Shaka falló:', err && (err.message || err.code), '-> el reproductor de la TV');
          self.unload();
          return self._loadPlain(info.hls, info.live ? 0 : start, 'HLS (nativo)');
        });
      }
      return this._loadPlain(info.hls, info.live ? 0 : start, 'HLS (nativo)');
    }
    if (info.dash && mse) {
      return this._loadShaka(info.dash, start).catch(function (err) {
        VT.log.warn('DASH falló:', err && (err.message || err.code), '-> archivo 360p');
        if (!info.progressive) throw err;
        self.unload();
        return self._loadPlain(info.progressive, start, 'progresivo (respaldo)');
      });
    }
    if (info.progressive) return this._loadPlain(info.progressive, start, 'progresivo');
    if (info.hls) return this._loadPlain(info.hls, start, 'hls');
    return Promise.reject({ message: VT.t('Este video no tiene un formato que la TV pueda reproducir.') });
  };

  P._loadShaka = function (url, start) {
    var self = this;
    return loadShaka().then(function (ok) {
      if (!ok) throw new Error('Shaka no es compatible con este navegador');
      var p = new window.shaka.Player();
      self.player = p;
      var maxH = +S.get('maxHeight') || 1080;
      p.configure({
        streaming: {
          bufferingGoal: 30, rebufferingGoal: 2, bufferBehind: 20,
          retryParameters: { maxAttempts: 4, baseDelay: 600, backoffFactor: 2, timeout: 25000 }
        },
        abr: { enabled: true, defaultBandwidthEstimate: 6e6, restrictions: { maxHeight: maxH } },
        manifest: { dash: { ignoreMinBufferTime: true } }
      });
      if (self.info && self.info.live) {
        // a live stream: start a little behind the edge, keep less video ahead (the playlist only has a few)
        p.configure({ streaming: { bufferingGoal: 12, rebufferingGoal: 2, bufferBehind: 30,
                                   liveSync: { enabled: false } } });
      }
      try { p.configure('preferredVideo', [{ codec: S.codec() === 'vp9' ? 'vp09' : 'avc1' }]); } catch (e) { /* older shaka */ }
      p.addEventListener('error', function (ev) {
        var d = ev.detail || {};
        VT.log.error('shaka error', d.code, d.message || '', JSON.stringify(d.data || []).slice(0, 300));
        self.events.emit('error', { message: VT.t('Error de reproducción ({code})', { code: d.code }), code: d.code, fatal: d.severity === 2 });
      });
      p.addEventListener('buffering', function (ev) { self.events.emit('buffering', ev.buffering); });
      p.addEventListener('adaptation', function () { self.events.emit('quality'); });
      p.addEventListener('variantchanged', function () { self.events.emit('quality'); });
      return p.attach(self.video).then(function () {
        return p.load(url, start > 0 ? start : null);
      }).then(function () {
        self.mode = 'dash';
        self.play();
      });
    });
  };

  P._loadPlain = function (url, start, label) {
    var self = this, v = this.video;
    this.mode = label || 'progresivo';
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { cleanup(); reject({ message: VT.t('El video tardó demasiado en cargar.') }); }, 30000);
      function cleanup() {
        clearTimeout(timer);
        v.removeEventListener('loadedmetadata', onMeta);
        v.removeEventListener('error', onError);
      }
      function onMeta() {
        cleanup();
        if (start > 0) { try { v.currentTime = start; } catch (e) { /* not seekable yet */ } }
        self.play();
        resolve();
      }
      function onError() {
        cleanup();
        reject({ message: VT.t('La TV no pudo abrir el video ({code}).', { code: v.error ? v.error.code : '?' }) });
      }
      v.addEventListener('loadedmetadata', onMeta);
      v.addEventListener('error', onError);
      v.src = url;
      v.load();
    });
  };

  P.unload = function () {
    if (this.player) {
      try { this.player.destroy(); } catch (e) { /* already gone */ }
      this.player = null;
    }
    this.mode = '';
    try { this.video.removeAttribute('src'); this.video.load(); } catch (e2) { /* nothing loaded */ }
  };

  P.play = function () {
    var p = this.video.play();
    if (p && p.catch) p.catch(function (e) { VT.log.warn('play():', e && e.message); });
  };
  P.pause = function () { this.video.pause(); };
  P.paused = function () { return this.video.paused; };
  P.toggle = function () { if (this.video.paused) this.play(); else this.pause(); };
  P.time = function () { return this.video.currentTime || 0; };
  P.duration = function () {
    var d = this.video.duration;
    return isFinite(d) && d > 0 ? d : ((this.info && this.info.duration) || 0);
  };
  P.isLive = function () {
    if (this.player) { try { return this.player.isLive(); } catch (e) { return false; } }
    return !!(this.info && this.info.live);
  };

  /* the part of a live stream that can be watched: {start, end} in the video's time */
  P.range = function () {
    if (this.player) {
      try { var r = this.player.seekRange(); return { start: r.start, end: r.end }; } catch (e) { /* not ready */ }
    }
    var s = this.video.seekable;
    if (s && s.length) return { start: s.start(0), end: s.end(s.length - 1) };
    var t = this.time();
    return { start: t, end: t };
  };

  P.goLive = function () {
    if (this.player && this.player.goToLive) { try { this.player.goToLive(); return; } catch (e) { /* older */ } }
    var r = this.range();
    this.seek(r.end - 3);
  };

  P.seek = function (t) {
    if (this.isLive()) {
      var r = this.range();
      t = u.clamp(t, r.start, Math.max(r.start, r.end - 1));
      try { this.video.currentTime = t; } catch (e0) { VT.log.warn('seek', e0.message); }
      return;
    }
    var d = this.duration();
    t = u.clamp(t, 0, d ? Math.max(0, d - 0.25) : t);
    try { this.video.currentTime = t; } catch (e) { VT.log.warn('seek', e.message); }
  };
  P.rate = function () { return this.video.playbackRate || 1; };
  P.setRate = function (r) { this.video.playbackRate = r; };

  P.bufferedEnd = function () {
    var b = this.video.buffered, t = this.time();
    for (var i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && t <= b.end(i)) return b.end(i);
    return t;
  };

  /* the heights the viewer can choose (highest first) */
  P.heights = function () {
    if (!this.player) return this.video.videoHeight ? [this.video.videoHeight] : [];
    var seen = [];
    this.player.getVariantTracks().forEach(function (t) { if (t.height && seen.indexOf(t.height) < 0) seen.push(t.height); });
    return seen.sort(function (a, b) { return b - a; });
  };

  P.height = function () { return this.video.videoHeight || 0; };

  /* 0 = automatic */
  P.setHeight = function (h) {
    this.fixedHeight = h;
    if (!this.player) return;
    if (!h) { this.player.configure({ abr: { enabled: true } }); return; }
    this.player.configure({ abr: { enabled: false } });
    var tracks = this.player.getVariantTracks().filter(function (t) { return t.height === h; });
    if (tracks.length) this.player.selectVariantTrack(tracks[0], true);
  };

  P.stats = function () {
    var out = {
      mode: this.mode, size: this.video.videoWidth + 'x' + this.video.videoHeight,
      buffer: Math.max(0, this.bufferedEnd() - this.time()).toFixed(1) + ' s'
    };
    if (this.player) {
      try {
        var s = this.player.getStats();
        out.bandwidth = (s.estimatedBandwidth / 1e6).toFixed(1) + ' Mb/s';
        out.dropped = s.droppedFrames + ' / ' + s.decodedFrames;
        var active = this.player.getVariantTracks().filter(function (t) { return t.active; })[0];
        if (active) out.codecs = active.codecs || ((active.videoCodec || '') + ', ' + (active.audioCodec || ''));
      } catch (e) { /* stats are best effort */ }
    } else if (this.video.getVideoPlaybackQuality) {
      var q = this.video.getVideoPlaybackQuality();
      out.dropped = q.droppedVideoFrames + ' / ' + q.totalVideoFrames;
    }
    return out;
  };

  Engine.preload = loadShaka;
  VT.Engine = Engine;
})();
