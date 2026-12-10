/* VidaaTube — a playlist: play it all (in order or shuffled), save it on the TV, or pick a video to start from.
   The player then goes on with the list's next video. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  VT.screens.playlist = function (params) {
    var id = params.id;
    var item = params.item || { id: id, title: '' };
    var info = { id: id, title: item.title || '', channel: item.channel || '', count: item.count || '', thumb: item.thumb || '' };
    var alive = true, cont = null, loading = false, videos = [];

    var back = el('div.btn.top-back', { 'data-f': true, html: u.icon('back') });
    back.firstChild.style.cssText = 'display:inline-block;vertical-align:middle;margin:-.4rem 1rem 0 -.8rem';
    back.appendChild(document.createTextNode(VT.t('Volver')));
    back.vtActivate = function () { VT.app.back(); };
    var cover = el('div.pl-cover', null, [VT.ui.picture(info.thumb)]);
    var title = el('h1', { text: info.title || VT.t('Lista') });
    var sub = el('div.sub');
    var playAll = el('div.btn.primary', { 'data-f': true, html: u.icon('play') + '<span>' + u.esc(VT.t('Reproducir todo')) + '</span>' });
    var shuffle = el('div.btn', { 'data-f': true, html: u.icon('shuffle') + '<span>' + u.esc(VT.t('Aleatorio')) + '</span>' });
    var save = el('div.btn', { 'data-f': true });
    var head = el('div.ch-head.pl-head', null, [cover, el('div.info', null, [title, sub, el('div', null, [playAll, shuffle, save])])]);
    var grid = VT.ui.grid({ card: { onSelect: function (v) { play(indexOf(v.id), false); } },
                            onFocusIndex: function (i) { if (i >= grid.count - 8) more(); } });
    var status = el('div', { style: 'position:relative' });
    var page = el('div.page.full', { 'data-scrollmode': 'top', 'data-pad': '4' }, [back, head, status, grid.el]);
    var root = el('div.screen', null, [page]);

    function drawSub() {
      sub.textContent = [info.channel, info.count].filter(function (x) { return x; }).join(' • ');
    }
    function drawSave() {
      var on = VT.lib.isSaved(id);
      save.innerHTML = u.esc(on ? '✓ ' + VT.t('Guardada en esta TV') : VT.t('Guardar en esta TV'));
    }
    save.vtActivate = function () {
      if (VT.lib.isSaved(id)) { VT.lib.unsaveList(id); VT.ui.toast(VT.t('Quitada de tu biblioteca')); }
      else { VT.lib.saveList(info); VT.ui.toast(VT.t('Guardada en <b>Biblioteca</b>')); }
      drawSave();
    };
    drawSub();
    drawSave();

    function indexOf(vid) {
      for (var i = 0; i < videos.length; i++) if (videos[i].id === vid) return i;
      return 0;
    }

    function play(index, shuffled) {
      if (!videos.length) { VT.ui.toast(VT.t('La lista todavía está cargando')); return; }
      var list = videos.slice();
      if (shuffled) {
        for (var i = list.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1)), t = list[i];
          list[i] = list[j];
          list[j] = t;
        }
        index = 0;
      }
      VT.ui.openVideo(list[index], { queue: { id: id, title: info.title, items: list, index: index, shuffled: !!shuffled } });
    }
    playAll.vtActivate = function () { play(0, false); };
    shuffle.vtActivate = function () { play(0, true); };

    function take(p) {
      cont = p.cont;
      var items = p.items.filter(function (v) { return v.type === 'video'; });
      videos = videos.concat(items);
      grid.append(items);
    }

    function load() {
      status.appendChild(VT.ui.spinner(true));
      loading = true;
      VT.api.playlist(id).then(function (p) {
        if (!alive) return;
        loading = false;
        u.empty(status);
        var pl = p.playlist || {};
        info.title = pl.title || info.title;
        info.channel = pl.channel || info.channel;
        info.count = pl.count || info.count;
        if (!info.thumb && p.items[0]) info.thumb = p.items[0].thumb;
        title.textContent = info.title || VT.t('Lista');
        drawSub();
        if (p.items[0] && !cover.firstChild.getAttribute('src')) { u.empty(cover); cover.appendChild(VT.ui.picture(p.items[0].thumb)); }
        if (VT.lib.isSaved(id)) VT.lib.saveList(info);   // keep its name and picture current
        if (!p.items.length) status.appendChild(el('div.empty', { text: VT.t('Esta lista está vacía o es privada.') }));
        take(p);
      }, function (err) {
        if (!alive) return;
        loading = false;
        u.empty(status);
        status.appendChild(el('div.empty', { text: VT.t('No se pudo abrir la lista.') + ' ' + u.errorText(err) }));
      });
    }

    function more() {
      if (!cont || loading) return;
      loading = true;
      VT.api.playlist(id, cont).then(function (p) {
        loading = false;
        if (alive) take(p);
      }, function () { loading = false; });
    }

    return {
      el: root,
      onShow: function (first) {
        if (first) { load(); VT.nav.focus(playAll); } else { drawSave(); VT.nav.restore(); }
      },
      destroy: function () { alive = false; }
    };
  };
})();
