/* VidaaTube — logging. A TV has no developer tools at hand: when the app runs from the bridge, every
   console line and error is also sent to the bridge's terminal (POST /__log), in batches. */
(function () {
  'use strict';
  var VT = window.VT;
  var buffer = [];       // last lines, for the diagnostics panel
  var queue = [];
  var timer = null;
  var remoteUrl = null;
  var start = Date.now();
  var seq = 0;

  function str(v) {
    try {
      if (v instanceof Error) return v.name + ': ' + v.message + (v.stack ? '\n' + v.stack : '');
      if (v && typeof v === 'object') return JSON.stringify(v).slice(0, 3000);
      return String(v);
    } catch (e) { return '[?]'; }
  }

  function flush() {
    timer = null;
    if (!remoteUrl || !queue.length) return;
    var batch = queue; queue = [];
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', remoteUrl, true);
      xhr.setRequestHeader('Content-Type', 'text/plain');
      xhr.send(JSON.stringify(batch));
    } catch (e) { /* nothing to do */ }
  }

  function record(kind, args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) parts.push(str(args[i]));
    var line = parts.join(' ');
    buffer.push((Math.round((Date.now() - start) / 100) / 10) + 's ' + kind + ' ' + line);
    if (buffer.length > 200) buffer.shift();
    if (remoteUrl) {
      queue.push({ seq: seq++, t: Date.now() - start, kind: kind, data: line });
      if (queue.length > 300) queue.shift();
      if (!timer) timer = setTimeout(flush, 600);
    }
  }

  var original = {};
  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    original[level] = console[level] ? console[level].bind(console) : function () {};
    console[level] = function () {
      record('console.' + level, arguments);
      return original[level].apply(null, arguments);
    };
  });

  window.addEventListener('error', function (e) {
    record('window.error', [(e.message || 'error') + ' @ ' + (e.filename || '') + ':' + (e.lineno || 0) +
      (e.error && e.error.stack ? '\n' + e.error.stack : '')]);
  });
  window.addEventListener('unhandledrejection', function (e) {
    record('unhandledrejection', [e.reason]);
  });

  VT.log = {
    info: function () { record('info', arguments); original.log.apply(null, arguments); },
    warn: function () { record('warn', arguments); original.warn.apply(null, arguments); },
    error: function () { record('error', arguments); original.error.apply(null, arguments); },
    /* start sending to the bridge */
    remote: function (url, env) {
      remoteUrl = url;
      // what was logged before the bridge was known goes too
      for (var i = 0; i < buffer.length; i++) queue.push({ seq: seq++, t: 0, kind: 'early', data: buffer[i] });
      if (env) queue.push({ seq: seq++, t: Date.now() - start, kind: 'env', data: env });
      flush();
    },
    lines: function () { return buffer.slice(); }
  };
})();
