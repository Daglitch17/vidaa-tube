/* VidaaTube — what the app knows about the TV it runs on (Hisense VIDAA's JavaScript API, when present). */
(function () {
  'use strict';
  var VT = window.VT;

  function call(name) {
    try { if (typeof window[name] === 'function') return window[name](); } catch (e) { /* not on this firmware */ }
    return undefined;
  }

  var isVidaa = typeof window.Hisense_GetOSVersion === 'function' || /VIDAA|Hisense/i.test(navigator.userAgent);

  var device = VT.device = {
    isVidaa: isVidaa,
    info: function () {
      return {
        ua: navigator.userAgent,
        vidaa: isVidaa,
        os: call('Hisense_GetOSVersion'),
        model: call('Hisense_GetModelName'),
        firmware: call('Hisense_GetFirmWareVersion'),
        chipset: call('Hisense_GetChipSetName'),
        screen: screen.width + 'x' + screen.height,
        viewport: window.innerWidth + 'x' + window.innerHeight,
        dpr: window.devicePixelRatio,
        mse: typeof window.MediaSource === 'function',
        h264: canPlay('video/mp4; codecs="avc1.640028"'),
        vp9: canPlay('video/webm; codecs="vp9"'),
        av1: canPlay('video/mp4; codecs="av01.0.08M.08"'),
        storage: (function () { try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return true; } catch (e) { return false; } })()
      };
    },
    /* leave the app (back on the home screen with nothing open) */
    exit: function () {
      try { if (typeof window.Hisense_Exit === 'function') { window.Hisense_Exit(); return; } } catch (e) {}
      try { if (typeof window.Hisense_CloseApp === 'function') { window.Hisense_CloseApp(); return; } } catch (e2) {}
      try { window.close(); } catch (e3) {}
      try { history.go(-(history.length - 1)); } catch (e4) {}
    }
  };

  function canPlay(type) {
    try { return !!(window.MediaSource && window.MediaSource.isTypeSupported(type)); } catch (e) { return false; }
  }

  // Register this host as a trusted domain on VIDAA: needed by the privileged APIs on later loads
  // (the same as stremio-vidaa-tv does for its GitHub Pages address).
  // device.trusted: 'already' (trusted before this load), 'added' (asked now: its install functions come on the next
  // load), '' (the TV does not say).
  device.trusted = '';
  if (isVidaa) {
    try {
      var domains = typeof window.Hisense_GetInsecureDomain === 'function' ? window.Hisense_GetInsecureDomain() : [];
      var host = window.location.hostname;
      if (host && domains && domains.indexOf && domains.indexOf(host) >= 0) {
        device.trusted = 'already';
      } else if (host && typeof window.Hisense_AddInsecureDomain === 'function') {
        window.Hisense_AddInsecureDomain(host);
        device.trusted = 'added';
      }
    } catch (e) { /* developer mode off: the app works without it */ }
  }

  // The F key asks the page to go fullscreen, which crashes VIDAA's browser (already fullscreen).
  document.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName;
    if ((e.keyCode === 70 || e.keyCode === 122) && tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
  }, true);

  device.canPlay = canPlay;
})();
