/* VidaaTube — settings, kept on the TV (localStorage). Only what is worth choosing is a setting; the rest is fixed.
   SponsorBlock's categories, colours and the recommended behaviours are ReVanced's (revanced-integrations:
   sponsorblock/objects/CategoryBehaviour.java). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var BASE = 'vt.settings';
  var KEY = VT.profiles.key(BASE);          // each profile has its settings (the first one, these keys)
  var GLOBAL = { bridgeUrl: true };         // ...but the bridge is the TV's: kept with the first profile's

  var BEHAVIOURS = ['skip', 'skip-once', 'manual-skip', 'seekbar-only', 'ignore'];

  /* ReVanced's categories, colours and defaults (the "recommended" preset) */
  var CATEGORIES = [
    { id: 'sponsor', label: VT.t('Patrocinio'), color: '#00D400', def: 'skip-once' },
    { id: 'selfpromo', label: VT.t('Autopromoción'), color: '#FFFF00', def: 'manual-skip' },
    { id: 'interaction', label: VT.t('Recordatorio de interacción'), color: '#CC00FF', def: 'manual-skip' },
    { id: 'poi_highlight', label: VT.t('Momento destacado'), color: '#FF1684', def: 'manual-skip' },
    { id: 'intro', label: VT.t('Intro / intermedio'), color: '#00FFFF', def: 'manual-skip' },
    { id: 'outro', label: VT.t('Final / créditos'), color: '#0202ED', def: 'manual-skip' },
    { id: 'preview', label: VT.t('Avance / resumen'), color: '#008FD6', def: 'ignore' },
    { id: 'filler', label: VT.t('Relleno'), color: '#7300FF', def: 'ignore' },
    { id: 'music_offtopic', label: VT.t('Música: sin música'), color: '#FF9900', def: 'manual-skip' }
  ];

  /* what SponsorBlock does with each category, by the mode chosen in Ajustes */
  function presetBehaviour(mode, c) {
    if (mode === 'auto') {
      if (c.id === 'poi_highlight') return 'manual-skip';
      return c.id === 'preview' || c.id === 'filler' ? 'seekbar-only' : 'skip';
    }
    if (mode === 'button') return c.id === 'preview' || c.id === 'filler' ? 'seekbar-only' : 'manual-skip';
    return c.def;
  }

  var DEFAULTS = {
    bridgeUrl: '',                // '' = the address the app was opened from
    maxHeight: 1080,              // above 1080 the video is VP9 (YouTube has no H.264 there)
    autoplay: true,
    subtitles: false,
    lang: VT.i18n.DEFAULT_LANG,   // YouTube's language (its hl): titles, search, subtitles, dubbed audio, the menus
    region: VT.i18n.DEFAULT_REGION, // YouTube's country (its gl): what is popular, the search
    subSize: 'normal',            // small | normal | large | xlarge
    homeTopics: ['Música', 'Videojuegos', 'Noticias', 'Deportes', 'Ciencia'],
    sbEnabled: true,
    sbMode: 'recommended',        // recommended | auto | button
    dearrow: 'off',               // off | titles | both (titles and thumbnails)
    theme: 'dark',                // dark | light | black
    accent: 'blue',
    uiScale: 100,
    speed: 1,                     // the last speed chosen in the player (kept for the next videos)
    subtitleChoice: ''            // the last subtitles chosen: a language, 'off', or '' (the setting decides)
  };

  /* settings saved by earlier versions that are no longer settings are dropped */
  function load() {
    var saved = u.store.get(KEY, {}) || {};
    var base = KEY === BASE ? saved : (u.store.get(BASE, {}) || {});
    var out = u.assign({}, DEFAULTS);
    for (var k in DEFAULTS) {
      if (!DEFAULTS.hasOwnProperty(k)) continue;
      var from = GLOBAL[k] ? base : saved;
      if (from.hasOwnProperty(k)) out[k] = from[k];
    }
    return out;
  }
  function save(key) {
    u.store.set(KEY, values);
    if (KEY === BASE || !(key === '*' || GLOBAL[key])) return;
    var base = u.store.get(BASE, {}) || {};
    for (var g in GLOBAL) if (GLOBAL.hasOwnProperty(g)) base[g] = values[g];
    u.store.set(BASE, base);
  }
  var values = load();
  var events = new u.Emitter();

  VT.settings = {
    BEHAVIOURS: BEHAVIOURS,
    CATEGORIES: CATEGORIES,
    DEFAULTS: DEFAULTS,
    get: function (key) { return values[key]; },
    set: function (key, value) {
      values[key] = value;
      save(key);
      events.emit('change', key, value);
    },
    category: function (id) {
      for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i];
      return null;
    },
    behaviour: function (categoryId) {
      var c = VT.settings.category(categoryId);
      return c ? presetBehaviour(values.sbMode, c) : 'ignore';
    },
    /* the video codec follows the quality: H.264 works on every TV, VP9 is needed above 1080p */
    codec: function () { return +values.maxHeight > 1080 ? 'vp9' : 'avc1'; },
    /* back to the defaults, except the bridge (without it the TV has no videos) */
    reset: function () {
      var keep = {};
      for (var g in GLOBAL) if (GLOBAL.hasOwnProperty(g)) keep[g] = values[g];
      values = u.assign({}, DEFAULTS, keep);
      save('*');
      events.emit('change', '*');
    },
    on: function (name, fn) { events.on(name, fn); }
  };
})();
