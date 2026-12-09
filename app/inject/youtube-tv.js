/* VidaaTube para la app de YouTube para TV (www.youtube.com/tv) — sin anuncios y con SponsorBlock.

   Lo mete en la página el inyector (bridge/inyector.py) por el puerto de depuración de la TV, como TizenTube
   en Samsung y youtube-webos en LG: es la app oficial de YouTube, con su cuenta y sin el bloqueo de bots, y este
   script le quita los anuncios antes de que el reproductor los vea.

   - Anuncios de video: borra adPlacements, playerAds y adSlots de las respuestas del reproductor (la regla de
     uBlock Origin que reimplementan youtube-webos y TizenTube: webosbrew/youtube-webos src/adblock.js).
   - Anuncios en las listas: quita los mismos "renderers" de anuncio que el puente (bridge/vt/adblock.py, de
     ReVanced) y el anuncio grande del inicio (tvMastheadRenderer), y los Shorts que son anuncio.
   - SponsorBlock: salta las partes de las categorías elegidas al llegar a ellas (no si saltas tú al medio).

   ES5, sin dependencias. window.__vtConfig (opcional, lo pone el inyector antes):
     { sponsorblock: true, categories: ['sponsor', ...], sbApi: 'https://sponsor.ajay.app', quiet: false } */
(function () {
  'use strict';
  if (window.__vt && window.__vt.version) return;

  var CONFIG = window.__vtConfig || {};
  var vt = window.__vt = { version: '1.0', ads: 0, skipped: 0, segments: 0, video: '', since: new Date().getTime() };
  var parse = JSON.parse;

  // ---- anuncios ---------------------------------------------------------------------------------------------
  var AD_RENDERERS = {
    adSlotRenderer: 1, displayAdRenderer: 1, promotedVideoRenderer: 1, compactPromotedVideoRenderer: 1,
    promotedSparklesWebRenderer: 1, promotedSparklesTextSearchRenderer: 1, searchPyvRenderer: 1,
    inFeedAdLayoutRenderer: 1, bannerPromoRenderer: 1, statementBannerRenderer: 1, brandVideoShelfRenderer: 1,
    brandVideoSingletonRenderer: 1, mealbarPromoRenderer: 1, movieOfferModuleRenderer: 1,
    merchandiseShelfRenderer: 1, productListItemRenderer: 1, shoppingCarouselRenderer: 1,
    playerLegacyDesktopWatchAdsRenderer: 1, adActionInterstitialRenderer: 1, actionCompanionAdRenderer: 1,
    companionAdRenderer: 1, linearAdSequenceRenderer: 1, instreamVideoAdRenderer: 1,
    tvMastheadRenderer: 1                                   // el anuncio grande de arriba en el inicio
  };
  var PLAYER_AD_FIELDS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
  var BOOKKEEPING = { trackingParams: 1, clickTrackingParams: 1, loggingDirectives: 1, rendererContext: 1 };
  var MAYBE_AD = /adSlotRenderer|adPlacements|playerAds|adSlots|Promo|promoted|AdRenderer|AdLayoutRenderer|Masthead|merchandiseShelf|productListItem|shoppingCarousel|brandVideo|searchPyv|statementBanner|movieOffer|adClientParams/;

  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }

  /* un objeto que quedó vacío al quitarle su anuncio ({"richItemRenderer": {"content": {}}}) */
  function isShell(value) {
    if (!value || typeof value !== 'object' || isArray(value)) return false;
    for (var key in value) {
      if (!value.hasOwnProperty(key) || BOOKKEEPING[key]) continue;
      var inner = value[key];
      if (inner && typeof inner === 'object' && !isArray(inner)) {
        if (!isShell(inner)) return false;
      } else if (!(inner === null || inner === '' || inner === undefined || (isArray(inner) && !inner.length))) {
        return false;
      }
    }
    return true;
  }

  function prune(node, depth) {
    if (depth > 64 || !node || typeof node !== 'object') return 0;
    var removed = 0, i;
    if (isArray(node)) {
      var kept = [];
      for (i = 0; i < node.length; i++) {
        var item = node[i];
        var before = removed;
        if (item && item.command && item.command.reelWatchEndpoint && item.command.reelWatchEndpoint.adClientParams &&
            item.command.reelWatchEndpoint.adClientParams.isAd) { removed++; continue; }   // un Short que es anuncio
        removed += prune(item, depth + 1);
        if (removed > before && isShell(item)) continue;
        kept.push(item);
      }
      if (kept.length !== node.length) {
        node.length = 0;
        for (i = 0; i < kept.length; i++) node.push(kept[i]);
      }
      return removed;
    }
    for (var key in node) {
      if (!node.hasOwnProperty(key)) continue;
      if (AD_RENDERERS[key]) { delete node[key]; removed++; }
      else removed += prune(node[key], depth + 1);
    }
    return removed;
  }

  function stripPlayer(r) {
    var n = 0;
    for (var i = 0; i < PLAYER_AD_FIELDS.length; i++) {
      var f = PLAYER_AD_FIELDS[i];
      if (r[f] !== undefined) {
        n += isArray(r[f]) ? Math.max(1, r[f].length) : 1;
        delete r[f];
      }
    }
    return n;
  }

  /* quita los anuncios de una respuesta de YouTube, en su lugar */
  function clean(r) {
    if (!r || typeof r !== 'object') return 0;
    var n = stripPlayer(r);
    if (r.playerResponse && typeof r.playerResponse === 'object') n += stripPlayer(r.playerResponse);
    if (isArray(r)) for (var i = 0; i < r.length; i++) if (r[i] && r[i].playerResponse) n += stripPlayer(r[i].playerResponse);
    n += prune(r, 0);
    if (n) {
      vt.ads += n;
      if (!vt.firstAd) { vt.firstAd = true; toast('VidaaTube: anuncio quitado'); }
    }
    return n;
  }
  vt.clean = clean;

  JSON.parse = function (text) {
    var r = parse.apply(this, arguments);
    try {
      if (typeof text === 'string' && text.length > 40 && MAYBE_AD.test(text)) clean(r);
    } catch (e) { /* nunca romper la app de YouTube */ }
    return r;
  };

  if (window.Response && window.Response.prototype && window.Response.prototype.json) {
    var json = window.Response.prototype.json;
    window.Response.prototype.json = function () {
      return json.apply(this, arguments).then(function (r) {
        try { clean(r); } catch (e) { /* igual */ }
        return r;
      });
    };
  }

  // ---- avisos -----------------------------------------------------------------------------------------------
  var toastBox = null, toastTimer = null;
  function toast(text) {
    if (CONFIG.quiet || !document.body) return;
    if (!toastBox) {
      toastBox = document.createElement('div');
      toastBox.setAttribute('style', 'position:fixed;right:4%;bottom:7%;z-index:2147483647;max-width:40%;' +
        'padding:14px 26px;border-radius:12px;background:rgba(15,15,15,.92);color:#fff;font:500 22px/1.35 Roboto,' +
        'Arial,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5);transition:opacity .3s;opacity:0;pointer-events:none');
      document.body.appendChild(toastBox);
    }
    toastBox.textContent = text;
    toastBox.style.opacity = '1';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastBox.style.opacity = '0'; }, 2600);
  }
  vt.toast = toast;

  // ---- SponsorBlock -----------------------------------------------------------------------------------------
  var NAMES = {
    sponsor: 'el patrocinio', selfpromo: 'la autopromoción', interaction: 'el recordatorio de interacción',
    intro: 'la intro', outro: 'el final', preview: 'el avance', filler: 'el relleno',
    music_offtopic: 'la parte sin música'
  };
  var SB_API = (CONFIG.sbApi || 'https://sponsor.ajay.app').replace(/\/+$/, '');
  var CATEGORIES = CONFIG.categories || ['sponsor', 'selfpromo', 'interaction'];
  var current = { id: '', segments: [] };
  var lastTime = -1;

  function videoId() {
    var m = /[?&]v=([\w-]{11})/.exec(location.hash) || /[?&]v=([\w-]{11})/.exec(location.search);
    return m ? m[1] : '';
  }

  function load(id) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', SB_API + '/api/skipSegments?videoID=' + id + '&categories=' +
      encodeURIComponent(JSON.stringify(CATEGORIES)));
    xhr.onload = function () {
      if (current.id !== id || xhr.status !== 200) return;
      try {
        var list = parse(xhr.responseText), segs = [];
        for (var i = 0; i < list.length; i++) {
          var s = list[i];
          if (s && s.segment && s.segment[1] > s.segment[0] && s.actionType !== 'mute' && s.actionType !== 'full') {
            segs.push({ start: s.segment[0], end: s.segment[1], category: s.category });
          }
        }
        current.segments = segs;
        vt.segments = segs.length;
      } catch (e) { /* sin segmentos */ }
    };
    xhr.send();
  }

  function tick() {
    var id = videoId();
    if (id !== current.id) {
      current = { id: id, segments: [] };
      vt.video = id;
      vt.segments = 0;
      lastTime = -1;
      if (id && CONFIG.sponsorblock !== false) load(id);
    }
    var v = document.querySelector('video');
    if (!v || !current.segments.length) return;
    var t = v.currentTime;
    // natural playback moves under a second between checks: a bigger jump is the user seeking
    var playing = lastTime >= 0 && t >= lastTime && t - lastTime < 1.5;
    lastTime = t;
    if (v.paused || !playing) return;
    for (var i = 0; i < current.segments.length; i++) {
      var s = current.segments[i];
      if (t >= s.start && t < s.end - 0.3 && t - s.start < 1.5) {
        v.currentTime = s.end;
        lastTime = s.end;
        vt.skipped++;
        toast('Saltado: ' + (NAMES[s.category] || s.category));
        break;
      }
    }
  }
  setInterval(tick, 250);

  if (document.body) toast('VidaaTube: YouTube sin anuncios');
  else document.addEventListener('DOMContentLoaded', function () { toast('VidaaTube: YouTube sin anuncios'); });
})();
