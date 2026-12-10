/* VidaaTube — the on-screen keyboard (search, and text settings such as the bridge's address). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  var ROWS = ['abcdefg', 'hijklmn', 'ñopqrst', 'uvwxyz-', '1234567', '890.:/_'];

  /* handlers: {type(char), space(), del(), clear(), go()} */
  VT.ui.keyboard = function (handlers, goLabel, extras) {
    var root = el('div.kbd', { 'data-group': true });
    (extras || []).forEach(function (text) {
      var k = el('div.key.w2x', { 'data-f': true, text: text });
      k.vtActivate = function () { handlers.type(text); };
      root.appendChild(k);
    });
    ROWS.forEach(function (row) {
      for (var i = 0; i < row.length; i++) {
        (function (ch) {
          var k = el('div.key', { 'data-f': true, text: ch });
          k.vtActivate = function () { handlers.type(ch); };
          root.appendChild(k);
        })(row.charAt(i));
      }
    });
    function special(label, cls, fn) {
      var k = el('div.key.' + cls, { 'data-f': true, text: label });
      k.vtActivate = fn;
      root.appendChild(k);
      return k;
    }
    special(VT.t('Espacio'), 'w3', handlers.space);
    special('⌫ ' + VT.t('Borrar'), 'w2', handlers.del);
    special(VT.t('Limpiar'), 'w2', handlers.clear);
    special(goLabel || VT.t('Buscar'), 'w7.go', handlers.go);
    return root;
  };

  /* a dialog to type a text; resolves with the text, or null when cancelled */
  VT.ui.prompt = function (title, value, hint, extras) {
    return new Promise(function (resolve) {
      var text = value || '';
      var shown = el('div.prompt-value');
      function draw() { shown.textContent = text || ' '; }
      draw();
      var done = false;
      var handle;
      var kbd = VT.ui.keyboard({
        type: function (c) { text += c; draw(); },
        space: function () { text += ' '; draw(); },
        del: function () { text = text.slice(0, -1); draw(); },
        clear: function () { text = ''; draw(); },
        go: function () { done = true; handle.close(); resolve(text.trim()); }
      }, VT.t('Listo'), extras);
      var box = el('div.dialog.wide', null, [el('h2', { text: title }), hint ? el('p', { text: hint }) : null, shown, kbd]);
      handle = VT.ui.overlay(box, {
        side: false,
        onClose: function () { if (!done) resolve(null); },
        onKey: function (name, e) {
          var ch = e.key && e.key.length === 1 ? e.key : '';
          if (ch && !e.ctrlKey && !e.metaKey) { text += ch; draw(); return true; }
          if (e.keyCode === 8 && text) { text = text.slice(0, -1); draw(); return true; }
          return false;
        }
      });
    });
  };
})();
