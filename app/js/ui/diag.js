/* VidaaTube — "¿puede esta TV ver YouTube sin el puente?": a check run on the TV itself.

   Two ways to watch YouTube without ads and without a computer running all the time (see the README):
   1. VidaaTube asks YouTube itself, from the TV (like SmartTube, Playtube or FourthTube do natively). A web page
      cannot, because the browser does not let a page read another site's answers (same-origin policy), unless the
      TV relaxes that for installed apps (webOS does it with "allowCrossDomain"). This checks it: it asks
      youtube.com for a video directly and reads googlevideo.com's first bytes.
   2. YouTube's own TV app with the ads taken out by the injector (bridge/inyector.py) through the debugging port.
      That one is checked from the phone or computer: python bridge/inyector.py --diagnostico

   Also lists the TV's own functions (Hisense…, HiUtils…, omi…), in case one makes requests without the browser's
   rules. Everything goes to the bridge's terminal too (when there is one), to copy it from there. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  var TEST_VIDEO = 'jNQXAC9IVRw';          // "Me at the zoo": public, short, never removed
  var VR_UA = 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user ' +
              'Build/SQ3A.220605.009.A1) gzip';

  function request(method, url, body, headers, timeout) {
    return new Promise(function (resolve) {
      var xhr = new XMLHttpRequest();
      var t0 = Date.now();
      var done = false;
      function finish(r) { if (!done) { done = true; r.ms = Date.now() - t0; resolve(r); } }
      try {
        xhr.open(method, url, true);
        xhr.timeout = timeout || 12000;
        for (var k in (headers || {})) if (headers.hasOwnProperty(k)) {
          try { xhr.setRequestHeader(k, headers[k]); } catch (e) { /* a header the browser keeps for itself */ }
        }
        xhr.onload = function () {
          var text = '';
          try { text = xhr.responseText || ''; } catch (e) { /* not readable */ }
          finish({ status: xhr.status, text: text });
        };
        xhr.onerror = function () { finish({ status: 0, text: '', error: 'bloqueada' }); };
        xhr.ontimeout = function () { finish({ status: 0, text: '', error: 'sin respuesta' }); };
        xhr.send(body || null);
      } catch (e) {
        finish({ status: 0, text: '', error: e.message });
      }
    });
  }

  function functions() {
    var names = {}, k;
    try { for (k in window) names[k] = 1; } catch (e) { /* nothing */ }
    try { Object.getOwnPropertyNames(window).forEach(function (n) { names[n] = 1; }); } catch (e) { /* nothing */ }
    var tv = [], net = [];
    Object.keys(names).sort().forEach(function (n) {
      var kind;
      try { kind = typeof window[n]; } catch (e) { return; }
      if (/^(Hisense|HiUtils|hisense|Hi[A-Z]|omi|opera_omi|vowOS|vidaa|VIDAA|TvApi|tvapi)/.test(n)) tv.push(n + (kind === 'function' ? '()' : ''));
      // the TV's own ones are named like Hisense_x or HiUtils_x: the browser's standard ones are left out
      else if (kind === 'function' && /http|request|ajax|fetch|proxy|socket|curl|download/i.test(n) &&
               (n.indexOf('_') > 0 || /^(hi|hs|tv|omi|vidaa|native|js)/i.test(n)) &&
               !/^(webkit|requestAnimationFrame|requestIdleCallback|cancel)/.test(n)) {
        net.push(n + '()');
      }
    });
    return { tv: tv, net: net };
  }

  /* what the TV says about itself (only its "Get" functions, which read and change nothing) */
  function tvInfo() {
    var info = {};
    ['GetChipSetName', 'GetChromiumVersion', 'GetApiVersion', 'GetBrand', 'GetOSVersion', 'GetCurrentBrowser']
      .forEach(function (name) {
        var f = window['Hisense_' + name];
        if (typeof f !== 'function') return;
        try {
          var v = f();
          if (v !== undefined && v !== null && v !== '') info[name.replace(/^Get/, '')] = typeof v === 'object' ? JSON.stringify(v) : String(v);
        } catch (e) { /* not on this TV */ }
      });
    return info;
  }

  var diag = VT.diag = {
    run: function () {
      var fns = functions();
      // the short, telling parts first (the bridge's terminal cuts long lines)
      var r = {
        launcher: VT.install ? VT.install.launched() : false, netFunctions: fns.net, tv: tvInfo(),
        vidaa: !!VT.device.isVidaa, trusted: VT.device.trusted || '', page: window.location.protocol,
        ua: navigator.userAgent
      };
      return request('GET', 'https://www.youtube.com/sw.js_data').then(function (a) {
        r.readYoutube = a.status === 200 && a.text.length > 0;
        r.readYoutubeInfo = a.status ? 'HTTP ' + a.status + ', ' + a.text.length + ' bytes' : a.error;
        var body = JSON.stringify({
          context: { client: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', hl: 'es', gl: 'MX',
            deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12L', androidSdkVersion: 32,
            userAgent: VR_UA } },
          videoId: TEST_VIDEO, contentCheckOk: true, racyCheckOk: true
        });
        return request('POST', 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', body,
          { 'Content-Type': 'application/json', 'X-YouTube-Client-Name': '28', 'X-YouTube-Client-Version': '1.60.19' });
      }).then(function (b) {
        r.player = false;
        r.playerInfo = b.status ? 'HTTP ' + b.status : b.error;
        var url = '';
        if (b.status === 200 && b.text) {
          try {
            var doc = JSON.parse(b.text);
            var st = doc.playabilityStatus || {};
            r.playerInfo += ', ' + (st.status || '?') + (st.reason ? ' (' + st.reason + ')' : '');
            var formats = (doc.streamingData && doc.streamingData.adaptiveFormats) || [];
            for (var i = 0; i < formats.length; i++) if (formats[i].url) { url = formats[i].url; break; }
            r.player = st.status === 'OK' && !!url;
            r.playerInfo += ', ' + formats.length + ' formatos';
          } catch (e) { r.playerInfo += ', no es JSON'; }
        }
        if (!url) return { status: 0, text: '', error: 'no hubo dirección de video que probar' };
        return request('GET', url + '&range=0-1999', null, null, 12000);
      }).then(function (c) {
        r.media = c.status >= 200 && c.status < 300 && c.text.length > 0;
        r.mediaInfo = c.status ? 'HTTP ' + c.status + ', ' + c.text.length + ' bytes' : c.error;
        r.direct = !!(r.readYoutube && r.player && r.media);
        r.tvFunctions = fns.tv;
        VT.log.info('diagnóstico sin puente:', JSON.stringify(r));
        return r;
      });
    },

    dialog: function () {
      var h = null;
      var body = el('div.diag', null, [el('p', { text: 'Revisando… (unos segundos)' })]);
      var close = VT.ui.button('Cerrar', function () { h.close(); }, true);
      var box = el('div.dialog.wide', null, [el('h2', { text: 'VidaaTube sin puente' }), body,
        el('div.diag-foot', null, [close, el('span.diag-hint', { text: '▲ ▼ para ver todo' })])]);
      // ▲ ▼ move the text: the only thing to focus is Cerrar
      h = VT.ui.overlay(box, { onKey: function (name) {
        if (name !== 'up' && name !== 'down') return false;
        body.scrollTop += (name === 'down' ? 1 : -1) * Math.round(body.clientHeight * 0.6);
        return true;
      } });
      diag.run().then(function (r) {
        u.empty(body);
        function line(ok, label, info) {
          body.appendChild(el('div.diag-line' + (ok ? '.ok' : '.no'), null, [
            el('span.diag-mark', { text: ok ? '✓' : '✗' }), el('span', { text: label + (info ? ' — ' + info : '') })]));
        }
        body.appendChild(el('h3', { text: 'Camino 1: la TV le pide los videos a YouTube directo' }));
        line(r.readYoutube, 'Leer respuestas de youtube.com', r.readYoutubeInfo);
        line(r.player, 'Pedir un video', r.playerInfo);
        line(r.media, 'Bajar el video de googlevideo.com', r.mediaInfo);
        body.appendChild(el('p', { text: r.direct
          ? 'Esta TV deja que VidaaTube hable directo con YouTube: el camino 1 es posible.'
          : 'La TV no deja que una página lea las respuestas de YouTube' +
            (r.launcher ? '' : ' (prueba también desde la app instalada en el menú: ahí la TV puede ser menos estricta)') +
            '. Para el camino 1 hace falta el puente.' }));
        line(r.launcher, r.launcher ? 'Abierta desde el menú de apps' : 'Abierta en el navegador',
          r.launcher ? '' : 'repítela desde el menú de apps');
        line(r.netFunctions.length > 0, 'Funciones de red propias de la TV',
          r.netFunctions.length ? r.netFunctions.join(', ') : 'ninguna');
        body.appendChild(el('h3', { text: 'Camino 2: YouTube para TV con el inyector' }));
        body.appendChild(el('p', { text: 'Se revisa desde tu celular o computadora: python bridge/inyector.py --diagnostico' }));
        body.appendChild(el('h3', { text: 'Esta TV' }));
        var facts = [];
        for (var k in r.tv) if (r.tv.hasOwnProperty(k)) facts.push(k + ': ' + r.tv[k]);
        body.appendChild(el('p.diag-small', { text: (facts.length ? facts.join(' · ') + ' · ' : '') + r.ua }));
        body.appendChild(el('h3', { text: 'Todas las funciones de la TV (' + r.tvFunctions.length + ')' }));
        body.appendChild(el('p.diag-fns', { text: r.tvFunctions.length ? r.tvFunctions.join(', ') : 'ninguna' }));
        VT.nav.focus(close);
      });
      return h;
    }
  };
})();
