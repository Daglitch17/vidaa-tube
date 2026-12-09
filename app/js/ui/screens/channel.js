/* VidaaTube — a channel: its videos, and following it (kept on the TV, no account needed, like Playtube). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  VT.screens.channel = function (params) {
    var id = params.id;
    var back = el('div.btn.top-back', { 'data-f': true, html: u.icon('back') });
    back.firstChild.style.cssText = 'display:inline-block;vertical-align:middle;margin:-.4rem 1rem 0 -.8rem';
    back.appendChild(document.createTextNode('Volver'));
    back.vtActivate = function () { VT.app.back(); };
    var avatar = el('div.avatar', null, [VT.ui.picture(params.thumb)]);
    var title = el('h1', { text: params.title || '' });
    var sub = el('div.sub');
    var follow = el('div.btn.primary', { 'data-f': true });
    var head = el('div.ch-head', null, [avatar, el('div.info', null, [title, sub, follow])]);
    var grid = VT.ui.grid({ onFocusIndex: function (i) { if (i >= grid.count - 8) more(); } });
    var status = el('div', { style: 'position:relative' });
    var page = el('div.page.full', { 'data-scrollmode': 'top', 'data-pad': '4' }, [back, head, status, grid.el]);
    var root = el('div.screen', null, [page]);
    var channel = { id: id, title: params.title || '', thumb: params.thumb || '' };
    var cont = null, loading = false, alive = true;

    function drawFollow() {
      var on = VT.lib.isFollowing(id);
      follow.textContent = on ? '✓ Siguiendo' : 'Seguir';
      follow.className = 'btn' + (on ? '' : ' primary') + (VT.nav.current() === follow ? ' focus' : '');
    }
    follow.vtActivate = function () {
      if (VT.lib.isFollowing(id)) {
        VT.lib.unfollow(id);
        VT.ui.toast('Dejaste de seguir a <b>' + u.esc(channel.title) + '</b>');
      } else {
        VT.lib.follow(channel);
        VT.ui.toast('Ahora sigues a <b>' + u.esc(channel.title) + '</b>');
      }
      drawFollow();
    };
    drawFollow();

    function fill(items) {
      grid.append(items.map(function (v) { v.channel = v.channel || channel.title; v.channelId = id; return v; }));
    }

    function load() {
      status.appendChild(VT.ui.spinner(true));
      loading = true;
      VT.api.channel(id).then(function (p) {
        if (!alive) return;
        loading = false;
        u.empty(status);
        var c = p.channel || {};
        channel.title = c.title || channel.title;
        channel.thumb = c.thumb || channel.thumb;
        title.textContent = channel.title;
        sub.textContent = [c.handle, c.subs].filter(function (x) { return x; }).join(' • ');
        if (c.thumb) { u.empty(avatar); avatar.appendChild(VT.ui.picture(c.thumb)); }
        if (VT.lib.isFollowing(id)) VT.lib.follow(channel);   // keep its name and picture current
        cont = p.cont;
        if (!p.items.length) status.appendChild(el('div.empty', { text: 'Este canal no tiene videos.' }));
        fill(p.items);
      }, function (err) {
        if (!alive) return;
        loading = false;
        u.empty(status);
        status.appendChild(el('div.empty', { text: 'No se pudo abrir el canal: ' + err.message }));
      });
    }

    function more() {
      if (!cont || loading) return;
      loading = true;
      VT.api.channel(id, cont).then(function (p) {
        if (!alive) return;
        loading = false;
        cont = p.cont;
        fill(p.items);
      }, function () { loading = false; });
    }

    window.addEventListener('scroll', function onScroll() {
      if (!alive) { window.removeEventListener('scroll', onScroll); return; }
      if (root.classList.contains('hidden')) return;
      if (window.innerHeight + (window.pageYOffset || 0) > document.documentElement.scrollHeight - 600) more();
    });

    return {
      el: root,
      onShow: function (first) {
        if (first) { load(); VT.nav.focus(follow); } else { drawFollow(); VT.nav.restore(); }
      },
      destroy: function () { alive = false; }
    };
  };
})();
