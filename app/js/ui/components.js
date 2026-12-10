/* VidaaTube — the interface's building blocks, shaped like YouTube's TV app: the side rail, shelves of cards,
   grids, side panels for choices, dialogs and toasts. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  var ui = VT.ui = {};

  function picture(url) {
    var img = el('img', { alt: '', loading: 'lazy' });
    img.onerror = function () { img.style.visibility = 'hidden'; };
    if (url) img.src = VT.api.img(url);
    return img;
  }
  ui.picture = picture;

  ui.when = function (item) { return item.published || (item.publishedAt ? u.ago(item.publishedAt) : ''); };

  ui.videoCard = function (item, opts) {
    opts = opts || {};
    var thumb = el('div.thumb', null, [picture(item.thumb)]);
    if (item.live) thumb.appendChild(el('span.badge.live', { text: VT.t('EN VIVO') }));
    else if (item.durationText || item.duration) thumb.appendChild(el('span.badge', { text: item.durationText || u.time(item.duration) }));
    var seen = VT.lib.progress(item.id);
    var d = item.duration || (seen && seen.duration);
    var pct = seen && d && seen.t > 5 ? Math.round(seen.t / d * 100) : (item.watched || 0);
    if (pct > 0) thumb.appendChild(el('div.watched', null, [el('i', { style: 'width:' + Math.min(100, pct) + '%' })]));
    var stats = [item.views, ui.when(item)].filter(function (x) { return x; }).join(' • ');
    var lines = opts.meta ? [el('div', { text: opts.meta })]
      : [item.channel ? el('div', { text: item.channel }) : null, stats ? el('div', { text: stats }) : null];
    var card = el('div.card', { 'data-f': true }, [thumb, el('div.title', { text: item.title }), el('div.meta', null, lines)]);
    card.vtActivate = function () {
      if (opts.onSelect) opts.onSelect(item);
      else ui.openVideo(item);
    };
    card.vtItem = item;
    if (VT.dearrow) VT.dearrow.card(card, item);
    return card;
  };

  /* a playlist, as YouTube TV draws it: the first video's picture with the count on its right side */
  ui.playlistCard = function (item, opts) {
    opts = opts || {};
    var thumb = el('div.thumb', null, [picture(item.thumb),
      el('div.pl-side', null, [el('div.n', { text: (String(item.count || '').match(/\d[\d.,\s]*/) || ['•'])[0].trim() }),
        el('div', { html: u.icon('playlist') })])]);
    var card = el('div.card.pl', { 'data-f': true }, [el('div.stack'), thumb, el('div.title', { text: item.title }),
      el('div.meta', null, [el('div', { text: [item.channel, VT.t('Lista')].filter(function (x) { return x; }).join(' • ') })])]);
    card.vtActivate = function () {
      if (opts.onSelect) opts.onSelect(item);
      else VT.app.open('playlist', { id: item.id, item: item });
    };
    card.vtItem = item;
    return card;
  };

  ui.channelCard = function (item, opts) {
    opts = opts || {};
    var card = el('div.ch-card', { 'data-f': true }, [
      el('div.avatar', null, [picture(item.thumb)]),
      el('div.title', { text: item.title }),
      el('div.meta', { text: item.subs || item.handle || '' })
    ]);
    card.vtActivate = function () {
      if (opts.onSelect) opts.onSelect(item);
      else VT.app.open('channel', { id: item.id, title: item.title, thumb: item.thumb });
    };
    card.vtItem = item;
    return card;
  };

  ui.card = function (item, opts) {
    if (item.type === 'channel') return ui.channelCard(item, opts);
    if (item.type === 'playlist') return ui.playlistCard(item, opts && opts.playlist);
    return ui.videoCard(item, opts);
  };

  ui.openVideo = function (item, extra) {
    VT.app.open('player', u.assign({ id: item.id, item: item }, extra || {}));
  };

  /* a shelf: a titled row of cards that scrolls sideways (arrows at its ends when the pointer is in use) */
  ui.row = function (title, opts) {
    opts = opts || {};
    var scroller = el('div.hscroll');
    var head = el('div.row-title', { text: title });
    var msg = el('div.row-msg');
    msg.style.display = 'none';
    var prev = el('div.row-arrow.prev', { 'data-f': true, text: '‹' });
    var next = el('div.row-arrow.next', { 'data-f': true, text: '›' });
    function page(dir) {
      var step = Math.max(scroller.clientWidth * 0.75, 200);
      scroller.scrollLeft = u.clamp(scroller.scrollLeft + dir * step, 0, scroller.scrollWidth);
    }
    prev.vtActivate = function () { page(-1); };
    next.vtActivate = function () { page(1); };
    var root = el('section.row', { 'data-row': true, 'data-group': true }, [head, scroller, msg, prev, next]);
    var row = {
      el: root, track: scroller, items: [],
      loading: function () {
        u.empty(scroller);
        msg.style.display = 'none';
        scroller.style.display = '';
        for (var i = 0; i < 5; i++) {
          scroller.appendChild(el('div.card.skel', null, [el('div.thumb'), el('div.title'), el('div.meta')]));
        }
      },
      set: function (items) {
        row.items = items;
        u.empty(scroller);
        scroller.scrollLeft = 0;
        if (!items.length) return row.message(opts.empty || VT.t('Nada por aquí todavía.'));
        msg.style.display = 'none';
        scroller.style.display = '';
        items.forEach(function (it) { scroller.appendChild(ui.card(it, opts.card)); });
      },
      add: function (node) { scroller.appendChild(node); },
      message: function (text) {
        u.empty(scroller);
        scroller.style.display = 'none';
        msg.style.display = '';
        msg.textContent = text;
      }
    };
    return row;
  };

  /* a grid of cards that grows (search results, a channel's videos) */
  ui.grid = function (opts) {
    opts = opts || {};
    var root = el('div.grid', { 'data-group': true });
    return {
      el: root,
      count: 0,
      clear: function () { u.empty(root); this.count = 0; },
      append: function (items) {
        var self = this;
        items.forEach(function (it) {
          var card = ui.card(it, opts.card);
          if (opts.onFocusIndex) {
            var index = self.count;
            card.vtFocus = function () { opts.onFocusIndex(index); };
          }
          root.appendChild(card);
          self.count++;
        });
      }
    };
  };

  ui.button = function (label, fn, primary) {
    var b = el('div.btn' + (primary ? '.primary' : ''), { 'data-f': true, text: label });
    b.vtActivate = fn;
    return b;
  };

  /* a message with buttons (errors, empty states) */
  ui.message = function (title, text, actions) {
    return el('div.message', null, [el('h2', { text: title }), el('p', { text: text || '' }),
      el('div', null, (actions || []).map(function (a, i) { return ui.button(a.label, a.fn, i === 0); }))]);
  };

  ui.spinner = function (inline) { return el('div.spinner' + (inline ? '.inline' : '')); };

  /* toasts: one at a time, the newest replaces the last */
  var toastTimer = null;
  ui.toast = function (html, ms) {
    var box = document.getElementById('toasts');
    u.empty(box);
    box.appendChild(el('div.toast', { html: html }));
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { u.empty(box); }, ms || 3500);
  };

  /* an overlay layer (panel or dialog); Back closes it, and so does a click outside it */
  ui.overlay = function (content, opts) {
    opts = opts || {};
    var root = el('div.overlay', null, [content]);
    document.getElementById('layers').appendChild(root);
    var closed = false;
    var layer = VT.nav.push(root, {
      onBack: function () { close(); return true; },
      onKey: opts.onKey,
      onClick: function (e) { if (!content.contains(e.target)) close(); }
    });
    function close(value) {
      if (closed) return;
      closed = true;
      u.remove(root);
      VT.nav.pop(layer);
      if (opts.onClose) opts.onClose(value);
    }
    VT.nav.focusFirst(root);
    return { close: close, root: root, layer: layer };
  };

  /* a side panel to choose from, as YouTube TV's: items [{label, hint, checked, onSelect}] */
  ui.menu = function (title, items, opts) {
    opts = opts || {};
    var list = el('div.opts', { 'data-scroll-y': true, 'data-group': true });
    var handle = null;
    items.forEach(function (it) {
      var row = el('div.opt', { 'data-f': it.inert ? null : true, 'data-autofocus': it.checked ? true : null }, [
        el('span.check', { text: it.checked ? '✓' : '' }),
        it.hint ? el('span.hint', { text: it.hint }) : null,
        el('span', { text: it.label })
      ]);
      row.vtActivate = function () {
        if (!opts.keepOpen) handle.close();
        if (it.onSelect) it.onSelect();
      };
      list.appendChild(row);
    });
    var box = el('div.panel', null, [el('h2', { text: title || '' }), list]);
    handle = ui.overlay(box, { onClose: opts.onClose });
    return handle;
  };

  ui.confirm = function (title, text, okLabel, cancelLabel) {
    return new Promise(function (resolve) {
      var answered = false, h;
      var ok = ui.button(okLabel || VT.t('Sí'), function () { answered = true; h.close(); resolve(true); }, true);
      var no = ui.button(cancelLabel || VT.t('Cancelar'), function () { answered = true; h.close(); resolve(false); });
      no.setAttribute('data-autofocus', '');
      var box = el('div.dialog', null, [el('h2', { text: title }), text ? el('p', { text: text }) : null, el('div', null, [ok, no])]);
      h = ui.overlay(box, { onClose: function () { if (!answered) resolve(false); } });
    });
  };

  /* the side rail of the main screens (YouTube TV's guide): icons, labels while it has the focus */
  var MENU = [
    { id: 'search', label: VT.t('Buscar'), icon: 'search' },
    { id: 'home', label: VT.t('Inicio'), icon: 'home' },
    { id: 'follows', label: VT.t('Siguiendo'), icon: 'subs' },
    { id: 'library', label: VT.t('Biblioteca'), icon: 'library' },
    { id: 'history', label: VT.t('Historial'), icon: 'history' },
    { id: 'settings', label: VT.t('Ajustes'), icon: 'settings', bottom: true }
  ];
  ui.sidebar = function (active) {
    var root = el('nav.rail', { 'data-group': true, 'data-group-fixed': true, 'data-zone': 'side' }, [
      el('div.rail-brand', null, [el('img', { src: 'img/logo.png', alt: '' }), el('span', { text: 'VidaaTube' })])
    ]);
    MENU.forEach(function (m) {
      var item = el('div.rail-item' + (m.id === active ? '.active' : '') + (m.bottom ? '.bottom' : ''), {
        'data-f': true, 'data-nav-left': 'none', id: 'menu-' + m.id,
        html: u.icon(m.icon) + '<span class="lbl">' + m.label + '</span>'
      });
      item.vtActivate = function () { VT.app.go(m.id); };
      item.vtFocus = function () { if (!VT.nav.pointer) root.classList.add('open'); };
      root.appendChild(item);
      if (m.id === active) root._vtLast = item;
    });
    root.addEventListener('mouseenter', function () { root.classList.add('open'); });
    root.addEventListener('mouseleave', function () { root.classList.remove('open'); });
    root.vtClose = function () { root.classList.remove('open'); };
    return root;
  };

  /* a main screen: the rail, and a page that scrolls (mode 'top' keeps the focused row near the top) */
  ui.mainScreen = function (active, mode) {
    var side = ui.sidebar(active);
    var page = el('div.page', { 'data-scrollmode': mode || 'top', 'data-pad': mode === 'keep' ? '8' : '3' });
    var root = el('div.screen', null, [page, side, el('div.rail-scrim')]);
    return { root: root, page: page, side: side };
  };
})();
