/* VidaaTube — the look: theme (dark, light, pure black), accent and progress bar colours, focus style, interface and
   card sizes, corners, animations and the subtitles' style. The fixed parts are in app.css (html.t-light, ...);
   the colours are written here as a small style sheet, so even engines without CSS variables follow them. */
(function () {
  'use strict';
  var VT = window.VT;
  var S = VT.settings;

  var COLORS = [
    ['red', 'Rojo', '#ff0033'], ['pink', 'Rosa', '#ff2d8a'], ['purple', 'Morado', '#a259ff'],
    ['blue', 'Azul', '#3ea6ff'], ['cyan', 'Cian', '#00d1e0'], ['green', 'Verde', '#2bd46a'],
    ['yellow', 'Amarillo', '#ffd21f'], ['orange', 'Naranja', '#ff7a1a'], ['white', 'Blanco', '#f1f1f1']
  ];
  var GRADIENT = 'linear-gradient(90deg,#ff0033 70%,#ff2791)';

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

  var FOCUS = ['.rail-item.focus', '.btn.focus', '.btn.primary.focus', '.set-row.focus', '.opt.focus', '.pbtn.focus',
    '.p-back.focus', '.chap-card.focus', '.p-pill.focus', '.sugg.focus', '.kbd .key.focus', '.tab.focus'];
  var FOCUS_TEXT = ['.set-row.focus .val', '.set-row.focus .lbl small', '.set-row.focus .val .chev', '.opt.focus .check',
    '.opt.focus .hint', '.chap-card.focus .t', '.p-pill.focus small'];

  var CARDS = { large: [38.4, 21.6], medium: [32, 18], small: [26.4, 14.85] };
  var SUB_SIZES = { small: [3.2, 4.4], normal: [4, 5.6], large: [5, 6.8], xlarge: [6.2, 8.2] };

  var styleEl = null;

  function css() {
    var accent = hex(S.get('accent'), '#3ea6ff');
    var bar = S.get('barColor') || 'red';
    var barFill = bar === 'gradient' ? GRADIENT : (bar === 'accent' ? accent : hex(bar, '#ff0033'));
    var knob = bar === 'gradient' ? '#ff0033' : barFill;
    var out = [];
    out.push('.bar .played,.card .watched i{background:' + barFill + '}');
    out.push('.bar .knob{background:' + knob + '}');
    out.push('.opt .check,.chap-card .t,.set-row .val .on{color:' + accent + '}');
    // "html body" first: more specific than the themes' own rules (html.t-light ...)
    out.push('html body .btn.focus,html body .btn.primary.focus{box-shadow:0 0 0 .4rem ' + accent + '}');
    out.push('html body .kbd .key.go,html body .dialog .kbd .key.go,.signin .code{background:' + accent + ';color:' +
             inkOn(accent) + '}');
    out.push('html body .kbd .key.go.focus,html body .dialog .kbd .key.go.focus{background:' +
             (S.get('theme') === 'light' ? '#0f0f0f;color:#fff' : '#f1f1f1;color:#0f0f0f') + '}');
    out.push('.search-query .caret,.p-like.on .fill{background:' + accent + '}');
    out.push('.p-like.on{color:' + accent + '}');
    if (S.get('focusStyle') === 'accent') {
      var ink = inkOn(accent);
      // !important: the themes' own focus colours are more specific
      out.push(FOCUS.join(',') + '{background:' + accent + '!important;color:' + ink + '!important;border-color:' + accent + '!important}');
      out.push(FOCUS_TEXT.join(',') + '{color:' + ink + '!important}');
      out.push('.card.focus .thumb,.ch-card.focus .avatar{box-shadow:0 0 0 .5rem ' + accent + '!important}');
      out.push('.rail-item.focus::after{background:' + ink + '!important}');
    }
    var card = CARDS[S.get('cardSize')] || CARDS.large;
    if (card !== CARDS.large) {
      out.push('.card,.card .thumb{width:' + card[0] + 'rem}.card .thumb{height:' + card[1] + 'rem}');
      out.push('.row-arrow{height:' + card[1] + 'rem}');
      out.push('.card .title{font-size:' + (card[0] < 30 ? 2.1 : 2.3) + 'rem}');
      out.push('.search-results .grid>.card,.search-results .grid>.card .thumb{width:' + card[0] + 'rem}' +
               '.search-results .grid>.card .thumb{height:' + card[1] + 'rem}');
    }
    var sub = SUB_SIZES[S.get('subSize')] || SUB_SIZES.normal;
    var style = S.get('subStyle') || 'box';
    var rule = 'font-size:' + sub[0] + 'rem;line-height:' + sub[1] + 'rem;';
    if (style === 'box') rule += 'background:rgba(8,8,8,.78);color:#fff;text-shadow:none';
    else if (style === 'solid') rule += 'background:#000;color:#fff;text-shadow:none';
    else if (style === 'outline') rule += 'background:transparent;color:#fff;text-shadow:0 0 .4rem #000,0 0 .4rem #000,.2rem .2rem .3rem #000';
    else if (style === 'yellow') rule += 'background:transparent;color:#ffe14d;text-shadow:0 0 .4rem #000,0 0 .4rem #000,.2rem .2rem .3rem #000';
    out.push('.player .subs span{' + rule + '}');
    return out.join('\n');
  }

  function apply() {
    var root = document.documentElement;
    var cls = root.className.replace(/\s*\b(t-light|t-black|square|no-anim)\b/g, '');
    var theme = S.get('theme');
    if (theme === 'light') cls += ' t-light';
    else if (theme === 'black') cls += ' t-black';
    if (S.get('corners') === 'square') cls += ' square';
    if (S.get('animations') === false) cls += ' no-anim';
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

  var KEYS = ['theme', 'accent', 'barColor', 'focusStyle', 'uiScale', 'cardSize', 'corners', 'animations', 'subSize',
    'subStyle', '*'];
  S.on('change', function (key) { if (KEYS.indexOf(key) >= 0) apply(); });

  VT.theme = {
    COLORS: COLORS,
    hex: hex,
    apply: apply,
    swatch: function (key) {
      var v = S.get(key);
      if (key === 'barColor' && v === 'gradient') return '#ff2791';
      if (key === 'barColor' && v === 'accent') return hex(S.get('accent'), '#3ea6ff');
      return hex(v, '#3ea6ff');
    }
  };
  apply();
})();
