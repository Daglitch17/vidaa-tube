/* VidaaTube — the look: theme (dark, light, pure black), accent colour, interface size and subtitle size. The fixed
   parts are in app.css (html.t-light, ...); the accent is written here as a small style sheet, so even engines without
   CSS variables follow it. */
(function () {
  'use strict';
  var VT = window.VT;
  var S = VT.settings;

  var COLORS = [
    ['red', VT.t('Rojo'), '#ff0033'], ['pink', VT.t('Rosa'), '#ff2d8a'], ['purple', VT.t('Morado'), '#a259ff'],
    ['blue', VT.t('Azul'), '#3ea6ff'], ['cyan', VT.t('Cian'), '#00d1e0'], ['green', VT.t('Verde'), '#2bd46a'],
    ['yellow', VT.t('Amarillo'), '#ffd21f'], ['orange', VT.t('Naranja'), '#ff7a1a'], ['white', VT.t('Blanco'), '#f1f1f1']
  ];
  var SUB_SIZES = { small: [3.2, 4.4], normal: [4, 5.6], large: [5, 6.8], xlarge: [6.2, 8.2] };

  function hex(id, fallback) {
    for (var i = 0; i < COLORS.length; i++) if (COLORS[i][0] === id) return COLORS[i][2];
    return fallback;
  }

  /* dark text on light colours */
  function inkOn(color) {
    var c = color.replace('#', '');
    var r = parseInt(c.substr(0, 2), 16), g = parseInt(c.substr(2, 2), 16), b = parseInt(c.substr(4, 2), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 140 ? '#0f0f0f' : '#fff';
  }

  var styleEl = null;

  function css() {
    var accent = hex(S.get('accent'), '#3ea6ff');
    var sub = SUB_SIZES[S.get('subSize')] || SUB_SIZES.normal;
    return [
      '.opt .check,.chap-card .t,.set-row .val .on{color:' + accent + '}',
      // "html body" first: more specific than the themes' own rules (html.t-light ...)
      'html body .btn.focus,html body .btn.primary.focus{box-shadow:0 0 0 .4rem ' + accent + '}',
      'html body .kbd .key.go,html body .dialog .kbd .key.go,.signin .code{background:' + accent + ';color:' + inkOn(accent) + '}',
      'html body .kbd .key.go.focus,html body .dialog .kbd .key.go.focus{background:' +
        (S.get('theme') === 'light' ? '#0f0f0f;color:#fff' : '#f1f1f1;color:#0f0f0f') + '}',
      '.search-query .caret,.p-like.on .fill{background:' + accent + '}',
      '.p-like.on{color:' + accent + '}',
      '.player .subs span{font-size:' + sub[0] + 'rem;line-height:' + sub[1] + 'rem}'
    ].join('\n');
  }

  function apply() {
    var root = document.documentElement;
    var cls = root.className.replace(/\s*\b(t-light|t-black)\b/g, '');
    var theme = S.get('theme');
    if (theme === 'light') cls += ' t-light';
    else if (theme === 'black') cls += ' t-black';
    root.className = cls.replace(/^\s+/, '');
    var scale = +S.get('uiScale') || 100;
    root.style.fontSize = scale === 100 ? '' : (0.5208333 * scale / 100) + 'vw';
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'vt-theme';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = css();
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f9f9f9' : (theme === 'black' ? '#000000' : '#0f0f0f'));
  }

  var KEYS = ['theme', 'accent', 'uiScale', 'subSize', '*'];
  S.on('change', function (key) { if (KEYS.indexOf(key) >= 0) apply(); });

  VT.theme = { COLORS: COLORS, hex: hex, apply: apply };
  apply();
})();
