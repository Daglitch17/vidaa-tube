/* VidaaTube — DeArrow: clearer titles and thumbnails chosen by the community, instead of the clickbait ones
   (dearrow.ajay.app). Cards ask in batches; the answers are kept for the session. */
(function () {
  'use strict';
  var VT = window.VT;
  var S = VT.settings;
  var THUMBS = 'https://dearrow-thumb.ajay.app/api/v1/getThumbnail';

  var known = {};       // id -> {title, thumbTime} | null (nothing better)
  var waiting = {};     // id -> [card]
  var queued = [];
  var timer = null;

  function mode() { return S.get('dearrow') || 'off'; }

  function thumbUrl(id, t) { return THUMBS + '?videoID=' + encodeURIComponent(id) + '&time=' + t; }

  function apply(card, id, b) {
    if (!b || !card) return;
    if (b.title) {
      var t = card.querySelector('.title');
      if (t) { t.textContent = b.title; t.title = ''; }
      if (card.vtItem) card.vtItem.dearrowTitle = b.title;
    }
    if (b.thumbTime !== null && b.thumbTime !== undefined && mode() === 'both') {
      var img = card.querySelector('.thumb img');
      if (img) {
        var original = img.src;
        img.onerror = function () { img.onerror = null; img.src = original; };   // their server can be busy
        img.src = VT.api.img(thumbUrl(id, b.thumbTime));
        img.style.visibility = '';
      }
    }
  }

  function flush() {
    timer = null;
    var ids = queued.splice(0, 40);
    if (!ids.length) return;
    VT.api.branding(ids).then(function (found) {
      ids.forEach(function (id) {
        known[id] = (found && found[id]) || null;
        (waiting[id] || []).forEach(function (card) { apply(card, id, known[id]); });
        delete waiting[id];
      });
    }, function (err) {
      VT.log.warn('dearrow:', err && err.message);
      ids.forEach(function (id) { delete waiting[id]; });
    });
    if (queued.length) timer = setTimeout(flush, 80);
  }

  VT.dearrow = {
    enabled: function () { return mode() !== 'off' && VT.api.ready(); },

    /* a video card: its title (and thumbnail) replaced when DeArrow has better ones */
    card: function (card, item) {
      if (!VT.dearrow.enabled() || !item || !item.id || item.live) return;
      var id = item.id;
      if (known.hasOwnProperty(id)) { apply(card, id, known[id]); return; }
      if (waiting[id]) { waiting[id].push(card); return; }
      waiting[id] = [card];
      queued.push(id);
      if (!timer) timer = setTimeout(flush, 60);
    },

    /* the player's title: DeArrow's, once known */
    title: function (id) {
      if (!VT.dearrow.enabled()) return Promise.resolve('');
      if (known.hasOwnProperty(id)) return Promise.resolve(known[id] ? known[id].title : '');
      return VT.api.branding([id]).then(function (found) {
        known[id] = (found && found[id]) || null;
        return known[id] ? known[id].title : '';
      }, function () { return ''; });
    }
  };
})();
