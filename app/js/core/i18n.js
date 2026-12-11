/* VidaaTube — languages and countries. YouTube answers in the language and country chosen in Ajustes (all the ones
   it offers); the app's own words come in Spanish (the source) or from a dictionary in i18n/<lang>.js, which maps
   each Spanish text to its own; languages without one get the English words. ES5 only; loaded first. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};

  /* YouTube's languages (hl) by their own names, in the order of YouTube's language menu */
  var LANGS = [
    ['af', 'Afrikaans'], ['az', 'Azərbaycan'], ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Malaysia'],
    ['bs', 'Bosanski'], ['ca', 'Català'], ['cs', 'Čeština'], ['da', 'Dansk'], ['de', 'Deutsch'], ['et', 'Eesti'],
    ['en-IN', 'English (India)'], ['en-GB', 'English (UK)'], ['en', 'English (US)'], ['es', 'Español (España)'],
    ['es-419', 'Español (Latinoamérica)'], ['es-US', 'Español (US)'], ['eu', 'Euskara'], ['fil', 'Filipino'],
    ['fr', 'Français'], ['fr-CA', 'Français (Canada)'], ['gl', 'Galego'], ['hr', 'Hrvatski'], ['zu', 'IsiZulu'],
    ['is', 'Íslenska'], ['it', 'Italiano'], ['sw', 'Kiswahili'], ['lv', 'Latviešu'], ['lt', 'Lietuvių'],
    ['hu', 'Magyar'], ['nl', 'Nederlands'], ['no', 'Norsk'], ['uz', 'Oʻzbek'], ['pl', 'Polski'],
    ['pt-PT', 'Português'], ['pt', 'Português (Brasil)'], ['ro', 'Română'], ['sq', 'Shqip'], ['sk', 'Slovenčina'],
    ['sl', 'Slovenščina'], ['sr-Latn', 'Srpski'], ['fi', 'Suomi'], ['sv', 'Svenska'], ['vi', 'Tiếng Việt'],
    ['tr', 'Türkçe'], ['be', 'Беларуская'], ['bg', 'Български'], ['ky', 'Кыргызча'], ['kk', 'Қазақ тілі'],
    ['mk', 'Македонски'], ['mn', 'Монгол'], ['ru', 'Русский'], ['sr', 'Српски'], ['uk', 'Українська'],
    ['el', 'Ελληνικά'], ['hy', 'Հայերեն'], ['iw', 'עברית'], ['ur', 'اردو'], ['ar', 'العربية'], ['fa', 'فارسی'],
    ['ne', 'नेपाली'], ['mr', 'मराठी'], ['hi', 'हिन्दी'], ['as', 'অসমীয়া'], ['bn', 'বাংলা'], ['pa', 'ਪੰਜਾਬੀ'],
    ['gu', 'ગુજરાતી'], ['or', 'ଓଡ଼ିଆ'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ'], ['ml', 'മലയാളം'],
    ['si', 'සිංහල'], ['th', 'ภาษาไทย'], ['lo', 'ລາວ'], ['my', 'ဗမာ'], ['ka', 'ქართული'], ['am', 'አማርኛ'],
    ['km', 'ខ្មែរ'], ['zh-CN', '中文 (简体)'], ['zh-TW', '中文 (繁體)'], ['zh-HK', '中文 (香港)'], ['ja', '日本語'],
    ['ko', '한국어']
  ];

  /* YouTube's countries (gl), with their Spanish names for TVs whose browser cannot name them */
  var REGIONS = {
    AE: 'Emiratos Árabes Unidos', AR: 'Argentina', AT: 'Austria', AU: 'Australia', AZ: 'Azerbaiyán',
    BA: 'Bosnia y Herzegovina', BD: 'Bangladés', BE: 'Bélgica', BG: 'Bulgaria', BH: 'Baréin', BO: 'Bolivia',
    BR: 'Brasil', BY: 'Bielorrusia', CA: 'Canadá', CH: 'Suiza', CL: 'Chile', CO: 'Colombia', CR: 'Costa Rica',
    CY: 'Chipre', CZ: 'Chequia', DE: 'Alemania', DK: 'Dinamarca', DO: 'República Dominicana', DZ: 'Argelia',
    EC: 'Ecuador', EE: 'Estonia', EG: 'Egipto', ES: 'España', FI: 'Finlandia', FR: 'Francia', GB: 'Reino Unido',
    GE: 'Georgia', GH: 'Ghana', GR: 'Grecia', GT: 'Guatemala', HK: 'Hong Kong', HN: 'Honduras', HR: 'Croacia',
    HU: 'Hungría', ID: 'Indonesia', IE: 'Irlanda', IL: 'Israel', IN: 'India', IQ: 'Irak', IS: 'Islandia',
    IT: 'Italia', JM: 'Jamaica', JO: 'Jordania', JP: 'Japón', KE: 'Kenia', KH: 'Camboya', KR: 'Corea del Sur',
    KW: 'Kuwait', KZ: 'Kazajistán', LA: 'Laos', LB: 'Líbano', LI: 'Liechtenstein', LK: 'Sri Lanka',
    LT: 'Lituania', LU: 'Luxemburgo', LV: 'Letonia', LY: 'Libia', MA: 'Marruecos', ME: 'Montenegro',
    MK: 'Macedonia del Norte', MT: 'Malta', MX: 'México', MY: 'Malasia', NG: 'Nigeria', NI: 'Nicaragua',
    NL: 'Países Bajos', NO: 'Noruega', NP: 'Nepal', NZ: 'Nueva Zelanda', OM: 'Omán', PA: 'Panamá', PE: 'Perú',
    PG: 'Papúa Nueva Guinea', PH: 'Filipinas', PK: 'Pakistán', PL: 'Polonia', PR: 'Puerto Rico', PT: 'Portugal',
    PY: 'Paraguay', QA: 'Catar', RO: 'Rumania', RS: 'Serbia', RU: 'Rusia', SA: 'Arabia Saudita', SE: 'Suecia',
    SG: 'Singapur', SI: 'Eslovenia', SK: 'Eslovaquia', SN: 'Senegal', SV: 'El Salvador', TH: 'Tailandia',
    TN: 'Túnez', TR: 'Turquía', TW: 'Taiwán', TZ: 'Tanzania', UA: 'Ucrania', UG: 'Uganda', US: 'Estados Unidos',
    UY: 'Uruguay', VE: 'Venezuela', VN: 'Vietnam', YE: 'Yemen', ZA: 'Sudáfrica', ZW: 'Zimbabue'
  };

  var UI = ['es', 'en', 'pt', 'fr', 'de', 'it', 'da'];     // the app's menus come in these
  var DEFAULT_LANG = 'es-419', DEFAULT_REGION = 'MX';

  function saved() {
    try { return JSON.parse(window.localStorage.getItem(VT.profiles.key('vt.settings'))) || {}; } catch (e) { return {}; }
  }
  function uiOf(lang) {
    var base = String(lang || DEFAULT_LANG).split('-')[0];
    return UI.indexOf(base) >= 0 ? base : 'en';
  }

  var ui = uiOf(saved().lang);
  var words = {};
  document.documentElement.lang = ui;
  // the dictionary is read before the other scripts, so even the words they keep from the start are translated
  if (ui !== 'es') document.write('<script src="i18n/' + ui + '.js"><\/script>');

  /* the app's text in your language: VT.t("hace {n} min", {n: 5}) */
  VT.t = function (text, vars) {
    var out = Object.prototype.hasOwnProperty.call(words, text) ? words[text] : text;
    if (vars) {
      out = out.replace(/\{(\w+)\}/g, function (m, k) {
        return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
      });
    }
    return out;
  };
  /* one or many: VT.tn("{n} día", "{n} días", d) */
  VT.tn = function (one, many, n) { return VT.t(n === 1 ? one : many, { n: n }); };

  var names = null;
  try { names = new window.Intl.DisplayNames([ui], { type: 'region' }); } catch (e) { names = null; }

  VT.i18n = {
    ui: ui,
    LANGS: LANGS,
    DEFAULT_LANG: DEFAULT_LANG,
    DEFAULT_REGION: DEFAULT_REGION,
    add: function (dict) { for (var k in dict) if (Object.prototype.hasOwnProperty.call(dict, k)) words[k] = dict[k]; },
    has: function (text) { return ui === 'es' || Object.prototype.hasOwnProperty.call(words, text); },
    langName: function (code) {
      for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0] === code) return LANGS[i][1];
      return code;
    },
    regionName: function (code) {
      var name = null;
      try { name = names && names.of(code); } catch (e) { name = null; }
      return name && name !== code ? name : (REGIONS[code] || code);
    },
    /* [[code, name], ...] by name, in the app's language */
    regions: function () {
      var list = [];
      for (var code in REGIONS) if (Object.prototype.hasOwnProperty.call(REGIONS, code)) list.push([code, VT.i18n.regionName(code)]);
      list.sort(function (a, b) { return a[1].localeCompare(b[1], ui); });
      return list;
    }
  };
})();
