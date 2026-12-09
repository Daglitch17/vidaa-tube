/* VidaaTube — settings, kept on the TV (localStorage). SponsorBlock's categories and default behaviours are
   ReVanced's (revanced-integrations: youtube/settings/Settings.java, sponsorblock/objects/CategoryBehaviour.java). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var KEY = 'vt.settings';

  /* ReVanced's behaviours: reVancedKeyValue, and what they do */
  var BEHAVIOURS = [
    { id: 'skip', label: 'Saltar siempre' },
    { id: 'skip-once', label: 'Saltar una vez' },
    { id: 'manual-skip', label: 'Mostrar botón' },
    { id: 'seekbar-only', label: 'Solo en la barra' },
    { id: 'ignore', label: 'Desactivada' }
  ];

  /* ReVanced's categories, colours and defaults */
  var CATEGORIES = [
    { id: 'sponsor', label: 'Patrocinio', desc: 'Promoción pagada o patrocinada', color: '#00D400', def: 'skip-once' },
    { id: 'selfpromo', label: 'Autopromoción', desc: 'Mercancía, donaciones, colaboraciones sin pago', color: '#FFFF00', def: 'manual-skip' },
    { id: 'interaction', label: 'Recordatorio de interacción', desc: '"Dale like y suscríbete"', color: '#CC00FF', def: 'manual-skip' },
    { id: 'poi_highlight', label: 'Momento destacado', desc: 'La parte que todos buscan', color: '#FF1684', def: 'manual-skip' },
    { id: 'intro', label: 'Intro / intermedio', desc: 'Animaciones y pausas sin contenido', color: '#00FFFF', def: 'manual-skip' },
    { id: 'outro', label: 'Final / créditos', desc: 'Tarjetas finales y créditos', color: '#0202ED', def: 'manual-skip' },
    { id: 'preview', label: 'Avance / resumen', desc: 'Lo que viene o lo que ya pasó', color: '#008FD6', def: 'ignore' },
    { id: 'filler', label: 'Relleno', desc: 'Tangentes y bromas que no aportan', color: '#7300FF', def: 'ignore' },
    { id: 'music_offtopic', label: 'Música: sin música', desc: 'Partes sin música en videos musicales', color: '#FF9900', def: 'manual-skip' }
  ];

  var DEFAULTS = {
    backend: 'auto',              // auto | bridge | invidious
    bridgeUrl: '',                // '' = the address the app was opened from
    invidiousUrl: '',
    maxHeight: 1080,
    codec: 'avc1',                // avc1 (H.264, every TV) | vp9
    autoplay: true,
    subtitles: false,
    subtitleLang: 'es',
    resume: true,
    homeTopics: ['Música', 'Videojuegos', 'Noticias', 'Deportes', 'Ciencia'],
    hideShorts: true,
    sbEnabled: true,
    sbToast: true,                // SB_TOAST_ON_SKIP
    sbAutoHideButton: true,       // SB_AUTO_HIDE_SKIP_BUTTON
    sbTrackSkips: true,           // SB_TRACK_SKIP_COUNT
    sbMinDuration: 0,             // SB_SEGMENT_MIN_DURATION
    sbCategories: {},
    ytHistory: true,              // signed in: what you watch goes to your YouTube history
    speed: 1,                     // the last speed chosen in the player (kept for the next videos)
    subtitleChoice: '',           // the last subtitles chosen: a language, 'off', or '' (the setting decides)
    ryd: true,                    // Return YouTube Dislike's counts
    dearrow: 'off',               // off | titles | both (titles and thumbnails)
    theme: 'dark',                // dark | light | black
    accent: 'blue',
    barColor: 'red',              // a colour, 'gradient' or 'accent'
    focusStyle: 'white',          // white (YouTube TV) | accent
    uiScale: 100,
    cardSize: 'large',            // large | medium | small
    corners: 'round',             // round | square
    animations: true,
    subSize: 'normal',            // small | normal | large | xlarge
    subStyle: 'box'               // box | solid | outline | yellow
  };
  CATEGORIES.forEach(function (c) { DEFAULTS.sbCategories[c.id] = c.def; });

  var values = u.assign({}, DEFAULTS, u.store.get(KEY, {}));
  values.sbCategories = u.assign({}, DEFAULTS.sbCategories, values.sbCategories || {});
  var events = new u.Emitter();

  VT.settings = {
    BEHAVIOURS: BEHAVIOURS,
    CATEGORIES: CATEGORIES,
    DEFAULTS: DEFAULTS,
    get: function (key) { return values[key]; },
    set: function (key, value) {
      values[key] = value;
      u.store.set(KEY, values);
      events.emit('change', key, value);
    },
    category: function (id) {
      for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i];
      return null;
    },
    behaviour: function (categoryId) { return values.sbCategories[categoryId] || 'ignore'; },
    setBehaviour: function (categoryId, behaviour) {
      var cats = u.assign({}, values.sbCategories);
      cats[categoryId] = behaviour;
      VT.settings.set('sbCategories', cats);
    },
    behaviourLabel: function (id) {
      for (var i = 0; i < BEHAVIOURS.length; i++) if (BEHAVIOURS[i].id === id) return BEHAVIOURS[i].label;
      return id;
    },
    reset: function () {
      values = u.assign({}, DEFAULTS);
      values.sbCategories = u.assign({}, DEFAULTS.sbCategories);
      u.store.set(KEY, values);
      events.emit('change', '*');
    },
    on: function (name, fn) { events.on(name, fn); }
  };
})();
