/* VidaaTube — search: the on-screen keyboard and suggestions on the left, results on the right (YouTube TV's
   layout). Typing works with the remote, the pointer, or a keyboard. */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;

  var lastQuery = '';

  VT.screens.search = function (params) {
    var side = VT.ui.sidebar('search');
    var query = (params && params.q) || lastQuery || '';
    var shown = el('div.search-query');
    var suggBox = el('div.suggestions', { 'data-group': true });
    var kbd = VT.ui.keyboard({
      type: function (c) { setQuery(query + c); },
      space: function () { setQuery(query + ' '); },
      del: function () { setQuery(query.slice(0, -1)); },
      clear: function () { setQuery(''); },
      go: function () { run(query); }
    });
    var pane = el('div.search-pane', null, [shown, kbd, suggBox]);
    var grid = VT.ui.grid({ onFocusIndex: function (i) { if (i >= grid.count - 8) more(); } });
    var status = el('div');
    var results = el('div.page.search-results', { 'data-scrollmode': 'top', 'data-pad': '4' }, [status, grid.el]);
    var root = el('div.screen', null, [results, pane, side, el('div.rail-scrim')]);
    var cont = null, loading = false, searched = '', token = 0;

    function drawQuery() {
      shown.innerHTML = query ? u.esc(query) + '<span class="caret"></span>'
        : '<span class="ph">' + u.esc(VT.t('Buscar en YouTube')) + '</span><span class="caret"></span>';
    }

    var suggest = u.debounce(function () {
      var q = query.trim();
      if (!q) { u.empty(suggBox); return; }
      VT.api.suggest(q).then(function (list) {
        if (q !== query.trim()) return;
        u.empty(suggBox);
        list.slice(0, 4).forEach(function (s) {
          var row = el('div.sugg', { 'data-f': true, html: u.icon('search') + u.esc(s) });
          row.vtActivate = function () { setQuery(s); run(s); };
          suggBox.appendChild(row);
        });
      }, function () { /* suggestions are a nicety */ });
    }, 280);

    function setQuery(q) {
      query = q;
      drawQuery();
      suggest();
    }

    function run(q) {
      q = (q || '').trim();
      if (!q) return;
      lastQuery = q;
      searched = q;
      cont = null;
      grid.clear();
      VT.nav.scrollTop();
      u.empty(status);
      status.appendChild(VT.ui.spinner(true));
      loading = true;
      var mine = ++token;
      VT.api.search(q).then(function (page) {
        if (mine !== token) return;
        loading = false;
        u.empty(status);
        if (!page.items.length) { status.appendChild(el('div.empty', { text: VT.t('Sin resultados para “{q}”.', { q: q }) })); return; }
        status.appendChild(el('div.row-title', { style: 'padding-top:1.6rem', text: VT.t('Resultados para “{q}”', { q: q }) }));
        grid.append(page.items);
        cont = page.cont;
        var first = grid.el.querySelector('[data-f]');
        if (first && !VT.nav.pointer) VT.nav.focus(first);
      }, function (err) {
        if (mine !== token) return;
        loading = false;
        u.empty(status);
        status.appendChild(el('div.empty', { text: VT.t('No se pudo buscar.') + ' ' + u.errorText(err) }));
      });
    }

    function more() {
      if (!cont || loading) return;
      loading = true;
      var mine = token;
      VT.api.search(searched, cont).then(function (page) {
        if (mine !== token) return;
        loading = false;
        cont = page.cont;
        grid.append(page.items);
      }, function () { loading = false; });
    }

    // the pointer reaching the end of the results loads more
    window.addEventListener('scroll', function onScroll() {
      if (!root.parentNode) { window.removeEventListener('scroll', onScroll); return; }
      if (root.classList.contains('hidden')) return;
      if (window.innerHeight + (window.pageYOffset || 0) > document.documentElement.scrollHeight - 600) more();
    });

    drawQuery();
    if (params && params.q) setTimeout(function () { run(params.q); }, 0);

    return {
      el: root,
      onShow: function (first) {
        if (first) {
          VT.nav.focus(kbd.querySelector('.key'));
          if (query && !(params && params.q)) suggest();
        } else {
          VT.nav.restore();
        }
      },
      onFocus: function (node) { if (!side.contains(node)) side.vtClose(); },
      onKey: function (name, e) {
        // a physical keyboard types into the search (Backspace goes back, as on the remote)
        var ch = e.key && e.key.length === 1 ? e.key : '';
        if (ch && !e.ctrlKey && !e.metaKey && !e.altKey && name !== 'digit') { setQuery(query + ch.toLowerCase()); return true; }
        if (name === 'digit') { setQuery(query + VT.keys.digit(e)); return true; }
        if (e.keyCode === 46) { setQuery(query.slice(0, -1)); return true; }   // Delete
        return false;
      }
    };
  };
})();
