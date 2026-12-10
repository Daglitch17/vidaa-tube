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
    back.appendChild(document.createTextNode(VT.t('Volver')));
    back.vtActivate = function () { VT.app.back(); };
    var avatar = el('div.avatar', null, [VT.ui.picture(params.thumb)]);
    var title = el('h1', { text: params.title || '' });
    var sub = el('div.sub');
    var follow = el('div.btn.primary', { 'data-f': true });
    var TABS = [['videos', VT.t('Videos')], ['live', VT.t('En vivo')], ['playlists', VT.t('Listas')]];
    var tab = 'videos';
    var tabs = el('div.tabs', { 'data-group': true }, TABS.map(function (t, i) {
      // the last tab keeps the focus on → instead of jumping down into the videos
      var b = el('div.tab' + (t[0] === tab ? '.on' : ''),
        { 'data-f': true, text: t[1], 'data-nav-right': i === TABS.length - 1 ? 'none' : null });
      b.vtActivate = function () { switchTab(t[0]); };
      b.vtTab = t[0];
      return b;
    }));
    var head = el('div.ch-head', null, [avatar, el('div.info', null, [title, sub, follow]), tabs]);
    var grid = VT.ui.grid({ onFocusIndex: function (i) { if (i >= grid.count - 8) more(); } });
    var status = el('div', { style: 'position:relative' });
    var page = el('div.page.full', { 'data-scrollmode': 'top', 'data-pad': '4' }, [back, head, status, grid.el]);
    var root = el('div.screen', null, [page]);
    var channel = { id: id, title: params.title || '', thumb: params.thumb || '' };
    var cont = null, loading = false, alive = true;

    function drawFollow() {
      var on = VT.lib.isFollowing(id);
      follow.textContent = on ? '✓ ' + VT.t('Siguiendo') : VT.t('Seguir');
      follow.className = 'btn' + (on ? '' : ' primary') + (VT.nav.current() === follow ? ' focus' : '');
    }
    follow.vtActivate = function () {
      if (VT.lib.isFollowing(id)) {
        VT.lib.unfollow(id);
        VT.ui.toast(VT.t('Dejaste de seguir a <b>{name}</b>', { name: u.esc(channel.title) }));
      } else {
        VT.lib.follow(channel);
        VT.ui.toast(VT.t('Ahora sigues a <b>{name}</b>', { name: u.esc(channel.title) }));
      }
      drawFollow();
    };
    drawFollow();

    function fill(items) {
      grid.append(items.map(function (v) {
        if (v.type === 'video') { v.channel = v.channel || channel.title; v.channelId = id; }
        return v;
      }));
    }

    function switchTab(name) {
      if (name === tab && !loading) return;
      tab = name;
      Array.prototype.forEach.call(tabs.children, function (b) {
        b.className = 'tab' + (b.vtTab === tab ? ' on' : '') + (VT.nav.current() === b ? ' focus' : '');
      });
      grid.clear();
      cont = null;
      u.empty(status);
      load();
    }

    function load() {
      status.appendChild(VT.ui.spinner(true));
      loading = true;
      var asked = tab;
      VT.api.channel(id, null, tab).then(function (p) {
        if (!alive || asked !== tab) return;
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
        if (!p.items.length) {
          status.appendChild(el('div.empty', { text: tab === 'playlists' ? VT.t('Este canal no tiene listas públicas.')
            : (tab === 'live' ? VT.t('Este canal no tiene transmisiones.') : VT.t('Este canal no tiene videos.')) }));
        }
        fill(p.items);
      }, function (err) {
        if (!alive || asked !== tab) return;
        loading = false;
        u.empty(status);
        status.appendChild(el('div.empty', { text: VT.t('No se pudo abrir el canal.') + ' ' + u.errorText(err) }));
      });
    }

    function more() {
      if (!cont || loading) return;
      loading = true;
      var asked = tab;
      VT.api.channel(id, cont, tab).then(function (p) {
        if (!alive || asked !== tab) return;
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
