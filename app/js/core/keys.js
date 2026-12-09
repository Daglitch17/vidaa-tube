/* VidaaTube — the remote's keys by name.

   Made for the VIDAA remote that comes with the Wanbo Mozart 1S: arrows, OK, Back, Home (the TV's own), the ≡
   menu key, volume, and digits through the "123" key. Its colour and media keys do not exist, so nothing needs
   them. Keys are recognised by keyCode and by KeyboardEvent.key, since TV engines fill one or the other; other
   TV systems' codes stay so the app can be tried anywhere (and on a keyboard). */
(function () {
  'use strict';
  var VT = window.VT;

  var CODES = {
    left: [37, 4],
    up: [38, 29460],
    right: [39, 5],
    down: [40, 29461],
    enter: [13, 29443, 65376],
    back: [8, 27, 461, 10009, 166],
    menu: [93, 457, 462],
    red: [403], green: [404], yellow: [405], blue: [406],
    play: [415, 250], pause: [19], playPause: [179, 10252],
    stop: [413, 178], ff: [417, 228], rw: [412, 227],
    chUp: [427, 33], chDown: [428, 34]
  };

  var NAMES = {
    ArrowLeft: 'left', Left: 'left', ArrowUp: 'up', Up: 'up', ArrowRight: 'right', Right: 'right',
    ArrowDown: 'down', Down: 'down',
    Enter: 'enter', Accept: 'enter', Select: 'enter', OK: 'enter', Ok: 'enter', NumpadEnter: 'enter',
    Backspace: 'back', Escape: 'back', Esc: 'back', GoBack: 'back', BrowserBack: 'back', Back: 'back', XF86Back: 'back',
    ContextMenu: 'menu', Menu: 'menu', Settings: 'menu', Info: 'menu', XF86MenuKB: 'menu',
    MediaPlayPause: 'playPause', MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop',
    MediaFastForward: 'ff', MediaRewind: 'rw', MediaTrackNext: 'chUp', MediaTrackPrevious: 'chDown',
    ChannelUp: 'chUp', ChannelDown: 'chDown', PageUp: 'chUp', PageDown: 'chDown',
    ColorF0Red: 'red', ColorF1Green: 'green', ColorF2Yellow: 'yellow', ColorF3Blue: 'blue', ' ': 'playPause'
  };

  var byCode = {};
  for (var name in CODES) {
    for (var i = 0; i < CODES[name].length; i++) {
      if (!(CODES[name][i] in byCode)) byCode[CODES[name][i]] = name;
    }
  }

  VT.keys = {
    codes: CODES,
    /* the key's name ('left', 'enter', 'back', 'menu', 'digit', …) or '' */
    name: function (e) {
      var key = e.key;
      if (key && NAMES[key]) return NAMES[key];
      var code = e.keyCode || e.which || 0;
      if ((code >= 48 && code <= 57) || (code >= 96 && code <= 105)) return 'digit';
      if (key && key.length === 1 && key >= '0' && key <= '9') return 'digit';
      // a letter typed on a keyboard is never a remote key (Android's codes overlap the letters)
      if (key && key.length === 1) return '';
      return byCode[code] || '';
    },
    digit: function (e) {
      var code = e.keyCode || e.which || 0;
      if (code >= 96 && code <= 105) return code - 96;
      if (code >= 48 && code <= 57) return code - 48;
      return e.key && e.key.length === 1 ? +e.key : -1;
    },
    isDirection: function (name) {
      return name === 'left' || name === 'right' || name === 'up' || name === 'down';
    }
  };
})();
