/* VidaaTube — moving the focus with the remote's arrows, and the pointer of VIDAA's browser.

   Anything with a data-f attribute can take the focus; the arrows go to the nearest one in their direction inside
   the top layer (a screen, or a panel over it). A data-group remembers its last focused element, so going back into
   a row lands where you left it, as in YouTube's TV app. Scrolling is the browser's own (rows scroll sideways,
   pages scroll the document), so the browser's pointer and wheel move things too; with the arrows the focused card
   stays in the row's first place and the focused row near the top, as on YouTube TV. Elements act through
   el.vtActivate(). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;

  var layers = [];
  var current = null;

  function remPx() {
    return parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 10;
  }

  function visible(el) {
    return !!(el.getClientRects && el.getClientRects().length) && !el.hasAttribute('data-disabled');
  }

  function rect(el) {
    var r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 };
  }

  function groupOf(el) { return u.closest(el.parentNode, 'data-group'); }
  function zoneOf(el) { var z = u.closest(el, 'data-zone'); return z ? z.getAttribute('data-zone') : ''; }
  function hscrollOf(el) {
    return u.closest(el.parentNode, function (n) { return n.classList && n.classList.contains('hscroll'); });
  }

  function top() { return layers[layers.length - 1] || null; }

  function focusables(root) {
    var list = root.querySelectorAll('[data-f]');
    var out = [];
    for (var i = 0; i < list.length; i++) if (visible(list[i])) out.push(list[i]);
    return out;
  }

  /* how far b is from a going in dir; -1 when it is not that way */
  function score(dir, a, b, strict) {
    var primary, overlap, off;
    if (dir === 'left' || dir === 'right') {
      if (dir === 'right' ? !(b.cx > a.cx + 2 && b.l > a.l) : !(b.cx < a.cx - 2 && b.r < a.r)) return -1;
      primary = dir === 'right' ? Math.max(0, b.l - a.r) : Math.max(0, a.l - b.r);
      overlap = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (strict && overlap <= 0) return -1;
      off = overlap > 0 ? 0 : Math.abs(b.cy - a.cy);
      return primary + off * 3;
    }
    if (dir === 'down' ? !(b.cy > a.cy + 2 && b.t > a.t) : !(b.cy < a.cy - 2 && b.b < a.b)) return -1;
    primary = dir === 'down' ? Math.max(0, b.t - a.b) : Math.max(0, a.t - b.b);
    overlap = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    if (strict && overlap <= 0) return -1;
    return primary * 10 + Math.abs(b.cx - a.cx);
  }

  function best(dir, from, candidates, strict) {
    var a = rect(from), bestEl = null, bestScore = Infinity;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c === from) continue;
      var s = score(dir, a, rect(c), strict);
      if (s >= 0 && s < bestScore) { bestScore = s; bestEl = c; }
    }
    return bestEl;
  }

  /* ---- scrolling (animated by hand: smooth scrolling is missing on old engines) ------------------------------ */

  var anims = [];
  function getPos(box, axis) {
    if (!box) return window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
    return axis === 'y' ? box.scrollTop : box.scrollLeft;
  }
  function setPos(box, axis, v) {
    if (!box) { window.scrollTo(0, v); return; }
    if (axis === 'y') box.scrollTop = v; else box.scrollLeft = v;
  }
  function animate(box, axis, to) {
    for (var i = anims.length - 1; i >= 0; i--) {
      if (anims[i].box === box && anims[i].axis === axis) { anims[i].dead = true; anims.splice(i, 1); }
    }
    var from = getPos(box, axis);
    if (Math.abs(to - from) < 1) return;
    var a = { box: box, axis: axis, dead: false };
    anims.push(a);
    var t0 = Date.now(), dur = 180;
    var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
    function step() {
      if (a.dead) return;
      var k = Math.min(1, (Date.now() - t0) / dur);
      setPos(box, axis, from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf(step);
      else { var j = anims.indexOf(a); if (j >= 0) anims.splice(j, 1); }
    }
    raf(step);
  }

  /* a row: the focused card goes to the row's first place */
  function scrollRow(el) {
    var sc = hscrollOf(el);
    if (!sc) return;
    var pad = parseFloat(window.getComputedStyle(sc).paddingLeft) || 0;
    var x = el.getBoundingClientRect().left - sc.getBoundingClientRect().left + sc.scrollLeft - pad;
    animate(sc, 'x', u.clamp(x, 0, Math.max(0, sc.scrollWidth - sc.clientWidth)));
  }

  /* a page (the document) or a panel's list ([data-scroll-y]) */
  function scrollPage(el) {
    var box = u.closest(el.parentNode, 'data-scroll-y');
    var ctx = box || u.closest(el.parentNode, 'data-scrollmode');
    if (!ctx) return;                                    // fixed things (side menu, keyboard) do not scroll
    var mode = ctx.getAttribute('data-scrollmode') || 'keep';
    var pad = parseFloat(ctx.getAttribute('data-pad') || (box ? '1' : '6')) * remPx();
    var anchor = mode === 'top' ? (u.closest(el.parentNode, 'data-row') || el) : el;
    var r = anchor.getBoundingClientRect();
    var viewTop = box ? box.getBoundingClientRect().top : 0;
    var viewH = box ? box.clientHeight : window.innerHeight;
    var cur = getPos(box, 'y');
    var elTop = r.top - viewTop + cur, elBottom = r.bottom - viewTop + cur;
    var target = cur;
    if (mode === 'top') target = elTop - pad;
    else if (elTop - cur < pad) target = elTop - pad;
    else if (elBottom - cur > viewH - pad) target = elBottom - viewH + pad;
    // the first line keeps what is above it (titles, headers) in view
    var first = ctx.querySelector('[data-f]');
    if (first && elTop <= first.getBoundingClientRect().top - viewTop + cur + 2) target = 0;
    var max = box ? box.scrollHeight - box.clientHeight
      : Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight;
    animate(box, 'y', u.clamp(target, 0, Math.max(0, max)));
  }

  var nav = VT.nav = {
    pointer: false,     // true while VIDAA's browser pointer is in use

    push: function (root, opts) {
      var layer = u.assign({ root: root, last: null }, opts || {});
      var below = top();
      if (below && current && below.root.contains(current)) below.last = current;
      layers.push(layer);
      return layer;
    },
    pop: function (layer) {
      var i = layers.indexOf(layer);
      if (i < 0) return;
      var wasTop = i === layers.length - 1;
      layers.splice(i, 1);
      if (wasTop && top()) nav.restore(top());
    },
    restore: function (layer) {
      layer = layer || top();
      if (!layer) return;
      if (layer.last && layer.root.contains(layer.last) && visible(layer.last)) nav.focus(layer.last, { noScroll: true });
      else nav.focusFirst(layer.root);
    },
    top: top,
    current: function () { return current; },
    focus: function (el, opts) {
      if (!el) return;
      if (current && current !== el) {
        current.classList.remove('focus');
        if (current.vtBlur) current.vtBlur();
      }
      current = el;
      el.classList.add('focus');
      var g = groupOf(el);
      if (g && !g.hasAttribute('data-group-fixed')) g._vtLast = el;
      var layer = top();
      if (layer && layer.root.contains(el)) layer.last = el;
      if (!(opts && opts.noScroll)) { scrollRow(el); scrollPage(el); }
      if (el.vtFocus) el.vtFocus();
      if (layer && layer.onFocus) layer.onFocus(el);
    },
    focusFirst: function (root) {
      var t = top();
      root = root || (t && t.root);
      if (!root) return;
      var preferred = root.querySelector('[data-autofocus]');
      if (preferred && visible(preferred)) return nav.focus(preferred);
      var list = focusables(root);
      if (list.length) nav.focus(list[0]);
    },
    move: function (dir) {
      var layer = top();
      if (!layer) return false;
      if (!current || !layer.root.contains(current) || !visible(current)) { nav.focusFirst(layer.root); return true; }
      var explicit = current.getAttribute('data-nav-' + dir);
      if (explicit === 'none') return false;
      if (explicit) {
        var target = document.querySelector(explicit);
        if (target && visible(target)) { nav.enter(target); return true; }
      }
      var inRow = hscrollOf(current);
      var vertical = dir === 'up' || dir === 'down';
      var zone = zoneOf(current);
      var list = focusables(layer.root).filter(function (c) {
        if (vertical && zoneOf(c) !== zone) return false;       // up and down stay in their zone (the side menu)
        var sc = hscrollOf(c);
        if (!sc || sc === inRow) return true;                   // cards out of sight in other rows do not count
        var vr = sc.getBoundingClientRect(), r = c.getBoundingClientRect();
        var left = vr.left + (parseFloat(window.getComputedStyle(sc).paddingLeft) || 0) - 4;
        var cx = (r.left + r.right) / 2;
        return cx > left && cx < vr.right;
      });
      var found = best(dir, current, list, true);
      if (!found) {
        // at the end of a row the arrow stops, except towards something outside every row (the side menu)
        if (inRow && !vertical) found = best(dir, current, list.filter(function (c) { return !hscrollOf(c); }), false);
        else found = best(dir, current, list, false);
      }
      if (!found) return false;
      nav.enter(found);
      return true;
    },
    enter: function (el) {
      var g = groupOf(el);
      if (g && g._vtLast && g._vtLast !== el && !g.contains(current) && g.contains(g._vtLast) && visible(g._vtLast)) {
        el = g._vtLast;
      }
      nav.focus(el);
    },
    activate: function () {
      if (current && current.vtActivate) { current.vtActivate(); return true; }
      return false;
    },
    refresh: function () {
      var layer = top();
      if (!layer) return;
      if (!current || !layer.root.contains(current) || !visible(current)) nav.focusFirst(layer.root);
    },
    scrollTop: function () { window.scrollTo(0, 0); }
  };

  /* ---- the pointer ------------------------------------------------------------------------------------------- */
  var lastX = -1, lastY = -1;
  function setPointer(on) {
    if (nav.pointer === on) return;
    nav.pointer = on;
    document.documentElement.classList[on ? 'add' : 'remove']('pointer');
  }
  document.addEventListener('mousemove', function (e) {
    if (Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY) < 3) return;   // TVs send still "moves"
    lastX = e.clientX; lastY = e.clientY;
    setPointer(true);
  }, true);
  document.addEventListener('keydown', function () { setPointer(false); }, true);
  document.addEventListener('mouseover', function (e) {
    if (!nav.pointer) return;
    var el = u.closest(e.target, 'data-f');
    var layer = top();
    if (el && layer && layer.root.contains(el) && el !== current) nav.focus(el, { noScroll: true });
  });
  document.addEventListener('click', function (e) {
    var el = u.closest(e.target, 'data-f');
    var layer = top();
    if (el && layer && layer.root.contains(el)) {
      e.preventDefault();
      nav.focus(el, { noScroll: true });
      nav.activate();
    } else if (layer && layer.onClick) {
      layer.onClick(e);
    }
  });
})();
