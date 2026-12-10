/* VidaaTube — small helpers shared by everything. ES5 only. */
(function () {
  'use strict';

  var VT = window.VT = window.VT || {};
  var u = VT.u = {};

  u.assign = function (target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) continue;
      for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  };

  u.clamp = function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); };

  u.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* el('div.card', {data-f: ''}, [children or text]) */
  u.el = function (spec, attrs, children) {
    var parts = spec.split('.');
    var node = document.createElement(parts[0] || 'div');
    if (parts.length > 1) node.className = parts.slice(1).join(' ');
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'style') node.style.cssText = v;
        else node.setAttribute(k, v === true ? '' : v);
      }
    }
    if (children) {
      for (var i = 0; i < children.length; i++) {
        var c = children[i];
        if (c == null) continue;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return node;
  };

  u.closest = function (node, test) {
    while (node && node.nodeType === 1) {
      if (typeof test === 'string' ? node.hasAttribute(test) : test(node)) return node;
      node = node.parentNode;
    }
    return null;
  };

  u.empty = function (node) { while (node && node.firstChild) node.removeChild(node.firstChild); return node; };

  u.remove = function (node) { if (node && node.parentNode) node.parentNode.removeChild(node); };

  u.debounce = function (fn, ms) {
    var t = null;
    return function () {
      var self = this, args = arguments;
      if (t) clearTimeout(t);
      t = setTimeout(function () { t = null; fn.apply(self, args); }, ms);
    };
  };

  /* 75 -> "1:15", 3723 -> "1:02:03" */
  u.time = function (s) {
    if (!(s >= 0) || s === Infinity) return '0:00';
    s = Math.floor(s);
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    var mm = h ? (m < 10 ? '0' + m : '' + m) : '' + m;
    return (h ? h + ':' : '') + mm + ':' + (sec < 10 ? '0' : '') + sec;
  };

  /* an ISO date -> "hace 3 h" */
  u.ago = function (iso) {
    var t = Date.parse(iso);
    if (!t) return '';
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 3600) return VT.t('hace {n} min', { n: Math.max(1, Math.round(s / 60)) });
    if (s < 86400) return VT.t('hace {n} h', { n: Math.round(s / 3600) });
    var d = Math.round(s / 86400);
    if (d < 7) return VT.tn('hace {n} día', 'hace {n} días', d);
    if (d < 31) return VT.tn('hace {n} semana', 'hace {n} semanas', Math.round(d / 7));
    if (d < 365) return VT.tn('hace {n} mes', 'hace {n} meses', Math.round(d / 30));
    return VT.tn('hace {n} año', 'hace {n} años', Math.round(d / 365));
  };

  u.count = function (n) {
    if (n == null) return '';
    if (n >= 1e6) return VT.t('{n} M', { n: Math.round(n / 1e5) / 10 });
    if (n >= 1e3) return VT.t('{n} mil', { n: Math.round(n / 1e3) });
    return '' + n;
  };

  /* localStorage that never throws (it can be missing, full or forbidden on a TV) */
  var memory = {};
  u.store = {
    get: function (key, fallback) {
      var raw = null;
      try { raw = window.localStorage.getItem(key); } catch (e) { raw = memory[key] || null; }
      if (raw == null) return fallback;
      try { return JSON.parse(raw); } catch (e2) { return fallback; }
    },
    set: function (key, value) {
      var raw = JSON.stringify(value);
      try { window.localStorage.setItem(key, raw); } catch (e) { memory[key] = raw; }
    },
    remove: function (key) {
      try { window.localStorage.removeItem(key); } catch (e) { delete memory[key]; }
    }
  };

  u.query = function (search) {
    var out = {};
    (search || window.location.search).replace(/^\?/, '').split('&').forEach(function (pair) {
      if (!pair) return;
      var i = pair.indexOf('=');
      var k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
      out[k] = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
    });
    return out;
  };

  u.qs = function (params) {
    var parts = [];
    for (var k in params) {
      if (params[k] == null || params[k] === '') continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
    }
    return parts.length ? '?' + parts.join('&') : '';
  };

  /* XMLHttpRequest as a Promise. Rejects with {status, kind, message}. */
  u.http = function (method, url, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var done = false;
      xhr.open(method, url, true);
      xhr.timeout = opts.timeout || 20000;
      if (opts.headers) for (var h in opts.headers) xhr.setRequestHeader(h, opts.headers[h]);
      xhr.onload = function () {
        if (done) return; done = true;
        var body = xhr.responseText, data = null;
        if (opts.json !== false) { try { data = body ? JSON.parse(body) : null; } catch (e) { data = null; } }
        if (xhr.status >= 200 && xhr.status < 300) return resolve(opts.json === false ? body : data);
        var err = (data && data.error) || {};
        reject({ status: xhr.status, kind: err.kind || 'http', message: err.message || ('HTTP ' + xhr.status) });
      };
      xhr.onerror = function () { if (done) return; done = true; reject({ status: 0, kind: 'network', message: VT.t('Sin conexión') }); };
      xhr.ontimeout = function () { if (done) return; done = true; reject({ status: 0, kind: 'network', message: VT.t('Tiempo de espera agotado') }); };
      xhr.send(opts.body == null ? null : opts.body);
    });
  };
  u.getJSON = function (url, opts) { return u.http('GET', url, opts); };

  /* An error as words for the screen: the bridge's and YouTube's own sentences when they are meant for people,
     else what happened in plain words (the technical detail stays in the log). */
  var TECHNICAL = /HTTP \d{3}|not JSON|no such|endpoint|Errno|Traceback|timed out|reply larger|\bNone\b|^[a-z_]+: /;
  u.errorText = function (err) {
    err = err || {};
    var msg = String(err.message || '').replace(/^\s+|\s+$/g, '');
    // the bridge writes its sentences in Spanish: in another language they show only when the dictionary has them
    var human = msg && !TECHNICAL.test(msg) && msg.length < 400 && VT.i18n.has(msg);
    if (human) msg = VT.t(msg);
    switch (err.kind) {
      case 'network':
        if (!err.status) return VT.t('Sin conexión con el puente. Revisa que la Raspberry (o tu computadora) siga prendida y en la misma red.');
        return VT.t('El puente no pudo conectarse con YouTube. Revisa el internet de tu casa.');
      case 'blocked':
        return human ? msg : VT.t('YouTube está rechazando las peticiones de tu conexión por ahora. Vuelve a intentarlo más tarde.');
      case 'age':
        return VT.t('Este video tiene restricción de edad: YouTube solo lo muestra a una cuenta que confirmó su edad.');
      case 'login':
        return human ? msg : VT.t('Inicia sesión en Ajustes › Cuenta de YouTube.');
      case 'auth':
        return VT.t('YouTube no aceptó la sesión. Vuelve a iniciar sesión en Ajustes › Cuenta de YouTube.');
      case 'unavailable':
        return human ? msg : VT.t('No está disponible.');
      case 'bad':
        return VT.t('YouTube respondió algo que el puente no esperaba. Si sigue pasando, actualiza VidaaTube.');
      case 'setup':
        return human ? msg : VT.t('No hay una fuente de videos.');
    }
    if (err.status === 404) return VT.t('No se encontró.');
    if (err.status >= 500) return VT.t('El puente tuvo un problema. Vuelve a intentarlo.');
    return human ? msg : VT.t('Algo salió mal. Vuelve a intentarlo.');
  };

  u.loadScript = function (src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('no se pudo cargar ' + src)); };
      document.head.appendChild(s);
    });
  };

  /* tiny event emitter */
  u.Emitter = function () { this._h = {}; };
  u.Emitter.prototype.on = function (name, fn) { (this._h[name] = this._h[name] || []).push(fn); return this; };
  u.Emitter.prototype.off = function (name, fn) {
    var list = this._h[name] || [];
    var i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  };
  u.Emitter.prototype.emit = function (name, a, b) {
    var list = (this._h[name] || []).slice();
    for (var i = 0; i < list.length; i++) { try { list[i](a, b); } catch (e) { VT.log && VT.log.error(e); } }
  };

  /* SVG icons (Material shapes, Apache-2.0) */
  var ICONS = {
    home: 'M12 3 3 10.2V21h6.5v-6.2h5V21H21V10.2z',
    search: 'M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z',
    subs: 'M4 6h16v2H4zm2-4h12v2H6zm14 8H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zm-10 9v-6l5 3z',
    history: 'M13 3a9 9 0 0 0-9 9H1l3.9 3.9L9 12H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z',
    settings: 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7 7 0 0 0 1.7 1L11 21h4l.4-2.9a7 7 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
    play: 'M8 5v14l11-7z',
    pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
    back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
    rewind: 'M11.99 5V1l-5 5 5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6h-2c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z',
    forward: 'M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z',
    cc: 'M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1z',
    speed: 'M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z',
    hd: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-8 12H9.5v-2h-2v2H6V9h1.5v2.5h2V9H11zm2-6h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4zm1.5 4.5h2v-3h-2z',
    more: 'M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    down: 'M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z',
    next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
    undo: 'M12.5 8c-2.65 0-5.05 1-6.9 2.6L2 7v9h9l-3.62-3.62A7.95 7.95 0 0 1 20.33 16l2.37-.78A10.5 10.5 0 0 0 12.5 8z',
    like: 'M1 21h4V9H1v12zm22-11a2 2 0 0 0-2-2h-6.3l1-4.6v-.3c0-.4-.2-.8-.5-1.1L14.2 1 7.6 7.6C7.2 8 7 8.5 7 9v10a2 2 0 0 0 2 2h9c.8 0 1.5-.5 1.8-1.2l3-7.1c.1-.2.2-.5.2-.7v-2z',
    dislike: 'M15 3H6c-.8 0-1.5.5-1.8 1.2l-3 7.1c-.1.2-.2.5-.2.7v2a2 2 0 0 0 2 2h6.3l-1 4.6v.3c0 .4.2.8.5 1.1L9.8 23l6.6-6.6c.4-.4.6-.9.6-1.4V5a2 2 0 0 0-2-2zm4 0v12h4V3h-4z',
    library: 'M4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm16-4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8 12.5v-9l6 4.5-6 4.5z',
    shuffle: 'M10.6 9.2 5.4 4 4 5.4l5.2 5.2 1.4-1.4zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4h-5.5zm.3 9.4-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2-3.2-3.1z',
    playlist: 'M3 10h11v2H3zm0-4h11v2H3zm0 8h7v2H3zm13-1v8l6-4z',
    account: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm0 14.2a7.2 7.2 0 0 1-6-3.2c0-2 4-3.1 6-3.1s6 1.1 6 3.1a7.2 7.2 0 0 1-6 3.2z'
  };
  var TEXT = { rewind: '10', forward: '10' };
  u.icon = function (name, cls) {
    var extra = TEXT[name] ? '<text x="12" y="16.2" text-anchor="middle" font-size="6.5" font-weight="700" ' +
      'font-family="VT Roboto,Roboto,Arial,sans-serif">' + TEXT[name] + '</text>' : '';
    return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24"><path d="' + (ICONS[name] || '') + '"/>' + extra + '</svg>';
  };
})();
