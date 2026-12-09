/* VidaaTube — signing in to YouTube with a code, as YouTube's TV app does: the TV shows a code, you type it at
   youtube.com/activate on your phone. The bridge keeps the session on your computer, never on the TV. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  VT.ui.signIn = function () {
    return new Promise(function (resolve) {
      var alive = true, timer = null, h = null, result = null;
      var body = el('div.signin', null, [VT.ui.spinner(true)]);
      var cancel = VT.ui.button('Cancelar', function () { h.close(); });
      var box = el('div.dialog.wide', null, [el('h2', { text: 'Inicia sesión en YouTube' }), body, el('div', null, [cancel])]);
      h = VT.ui.overlay(box, { onClose: function () {
        alive = false;
        if (timer) clearTimeout(timer);
        resolve(result);
      } });

      function fail(text) {
        u.empty(body);
        body.appendChild(el('p', { text: text }));
        var again = VT.ui.button('Pedir otro código', function () { u.remove(again); begin(); }, true);
        box.lastChild.insertBefore(again, cancel);
        VT.nav.focus(again);
      }

      function poll(every) {
        timer = setTimeout(function () {
          if (!alive) return;
          VT.api.backend.accountPoll().then(function (r) {
            if (!alive) return;
            if (r.state === 'done') {
              result = { signedIn: true, name: r.name || '' };
              VT.api.setAccount(result);
              VT.ui.toast('Sesión iniciada' + (r.name ? ' como <b>' + u.esc(r.name) + '</b>' : ''), 4000);
              h.close();
            } else if (r.state === 'pending') {
              poll(every);
            } else {
              fail('El código expiró. Pide otro para intentarlo de nuevo.');
            }
          }, function (err) {
            if (!alive) return;
            if (err.kind === 'network') { poll(every * 2); return; }
            fail('No se pudo iniciar sesión. ' + u.errorText(err));
          });
        }, every * 1000);
      }

      function begin() {
        u.empty(body);
        body.appendChild(VT.ui.spinner(true));
        VT.api.backend.accountStart().then(function (r) {
          if (!alive) return;
          u.empty(body);
          var site = String(r.url || 'https://www.youtube.com/activate').replace(/^https?:\/\/(www\.)?/, '');
          body.appendChild(el('ol.steps', null, [
            el('li', { html: 'En tu teléfono o computadora abre <b>' + u.esc(site) + '</b>' }),
            el('li', null, ['Escribe este código:', el('br'), el('div.code', { text: r.userCode })]),
            el('li', { text: 'Elige tu cuenta y acepta. Esta pantalla seguirá sola.' })
          ]));
          body.appendChild(el('p.wait', { text: 'Esperando… (el código dura ' + Math.round((r.expiresIn || 1800) / 60) + ' minutos)' }));
          poll(r.interval || 5);
        }, function (err) {
          if (alive) fail('El puente no pudo pedir un código. ' + u.errorText(err));
        });
      }

      begin();
    });
  };

  VT.ui.signOut = function () {
    return VT.ui.confirm('¿Cerrar sesión?', 'El puente olvidará tu cuenta de YouTube. Lo que guardaste en esta TV se queda.',
      'Cerrar sesión').then(function (yes) {
      if (!yes) return false;
      return VT.api.backend.signOut().then(function () {
        VT.api.setAccount({ signedIn: false, name: '' });
        VT.ui.toast('Sesión cerrada');
        return true;
      }, function (err) { VT.ui.toast('No se pudo cerrar la sesión. ' + u.esc(u.errorText(err))); return false; });
    });
  };
})();
