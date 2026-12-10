/* VidaaTube — the player, laid out like YouTube's TV app and driven with the arrows and OK only (the remote of the
   Wanbo Mozart 1S has no colour or media keys), or with the browser's pointer.

   Controls hidden:  OK pause/play (or the SponsorBlock button on screen) · ◀ ▶ seek 10 s · ▲ ▼ show the controls ·
                     Back leave the video.
   Seeking (as YouTube's TV app): ◀ ▶ move a preview of the picture at that point, with its chapter; OK goes there
                     (also by itself after a few seconds), Back cancels and the video goes on; ▲ the chapters,
                     each with its picture (◀ ▶ choose, OK go, ▼ back to the bar, Back cancel).
   Controls shown:   the bar has the focus: ◀ ▶ seek (faster the longer you hold), OK pause/play · ▼ the buttons
                     (−10 s, pause, +10 s, subtitles, speed, quality, more) · ▼ again: more videos and chapters ·
                     ▲ the Back button at the top · Back hides the controls.
   Anywhere:         ≡ (menu key, if the TV hands it over) opens the options · digits 0–9 jump to 0–90 %.
   Extras:           Me gusta / No me gusta (with Return YouTube Dislike's counts), your YouTube history when signed in,
                     the next video of a playlist, live streams (HLS). */
(function () {
  'use strict';
  var VT = window.VT;
  var u = VT.u;
  var el = u.el;
  var S = VT.settings;

  var UI_MS = 5000;
  var SEEK_COMMIT_MS = 3000;        // a seek not confirmed with OK happens by itself after this (Back cancels it)
  var UNDO_MS = 6000;
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  // how often the part watched goes to your YouTube history: every 2 minutes, as Playtube since its 1.2.0 (with a
  // part every 30 s a signed-in console was refused by YouTube's bot check after a few hours of autoplay)
  var REPORT_MS = 120000;
  var playedIds = VT.playedThisSession = {};  // videos played since the app started: autoplay does not go back to them

  /* a client playback nonce, as YouTube's players make one per playback */
  function cpn() {
    var abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', out = '';
    for (var i = 0; i < 16; i++) out += abc.charAt(Math.floor(Math.random() * 64));
    return out;
  }

  function button(icon, tip, cls) {
    var b = el('div.pbtn' + (cls ? '.' + cls : ''), { 'data-f': true, html: u.icon(icon) });
    b.appendChild(el('span.tip', { text: tip }));
    return b;
  }

  VT.screens.player = function (params) {
    var id = params.id;
    var item = params.item || { id: id, title: '' };
    var queue = params.queue || null;       // {id, title, items, index, shuffled}

    // ---- the page ----------------------------------------------------------------------------------------------
    var video = el('video', { preload: 'auto', playsinline: true });
    var subsBox = el('div.subs');
    var flash = el('div.p-flash');
    var spinner = el('div.spinner.p-spinner.on');

    var backBtn = el('div.p-back', { 'data-f': true, html: u.icon('back') + u.esc(VT.t('Volver')) });
    var avatar = el('div.p-avatar');
    var daTitle = item.dearrowTitle || '';
    var title = el('div.p-title', { text: daTitle || item.title || '' });
    var subline = el('div.p-sub', { text: item.channel || '' });
    var info = el('div.p-info', null, [avatar, el('div.p-titles', null, [title, subline])]);
    var buf = el('div.buf'), played = el('div.played'), knob = el('div.knob'), target = el('div.target');
    var pvImg = el('div.pv-img'), pvChapter = el('div.pv-chap'), pvTime = el('div.pv-time');
    var preview = el('div.p-preview', null, [pvImg, pvChapter, pvTime]);
    var seekHint = el('div.p-seekhint');
    var chapStrip = el('div.p-chapters');
    var marks = el('div');
    var bar = el('div.bar', null, [buf, marks, played, knob, target]);
    var scrub = el('div.p-scrub', { 'data-f': true, 'data-nav-down': '#p-play' }, [preview, bar, seekHint]);
    var nowText = el('span.now', { text: '0:00' }), chapterText = el('span.chapter'), durText = el('span.dur');
    var times = el('div.p-times', null, [nowText, chapterText, durText]);

    var rewindBtn = button('rewind', VT.t('Retroceder 10 s'));
    var playBtn = button('pause', VT.t('Pausa'));
    playBtn.id = 'p-play';
    var forwardBtn = button('forward', VT.t('Adelantar 10 s'));
    var likeBtn = el('div.pbtn.text.p-like', { 'data-f': true, html: u.icon('like') + '<span class="v"></span>' });
    likeBtn.appendChild(el('span.tip', { text: VT.t('Me gusta') }));
    var dislikeBtn = el('div.pbtn.text.p-like', { 'data-f': true, html: u.icon('dislike') + '<span class="v"></span>' });
    dislikeBtn.appendChild(el('span.tip', { text: VT.t('No me gusta') }));
    var moreBtn = button('more', VT.t('Más opciones'), 'right');
    var qualityBtn = el('div.pbtn.text.right', { 'data-f': true, html: u.icon('hd') + '<span class="v">' + u.esc(VT.t('Auto')) + '</span>' });
    qualityBtn.appendChild(el('span.tip', { text: VT.t('Calidad') }));
    var speedBtn = el('div.pbtn.text.right', { 'data-f': true, html: u.icon('speed') + '<span class="v">1x</span>' });
    speedBtn.appendChild(el('span.tip', { text: VT.t('Velocidad') }));
    var ccBtn = el('div.pbtn.text.right', { 'data-f': true, html: u.icon('cc') + '<span class="v">' + u.esc(VT.t('No')) + '</span>' });
    ccBtn.appendChild(el('span.tip', { text: VT.t('Subtítulos') }));
    // floated right: the first in the DOM is the rightmost
    var buttons = el('div.p-buttons', { 'data-group': true },
      [rewindBtn, playBtn, forwardBtn, likeBtn, dislikeBtn, moreBtn, qualityBtn, speedBtn, ccBtn]);
    var moreHint = el('div.p-more', { 'data-f': true, html: u.esc(queue ? VT.t('Lista y más videos') : VT.t('Más videos')) + ' ' + u.icon('down') });
    var bottom = el('div.p-bottom', null, [info, scrub, times, buttons, moreHint]);
    var uiBox = el('div.p-ui', null, [el('div.p-shade-top'), el('div.p-shade-bottom'), backBtn, chapStrip, bottom]);

    var pill = el('div.p-pill', { 'data-f': true });
    var nextBox = el('div.p-next');
    var stats = el('div.p-stats');
    var panel = el('div.p-panel');
    var errorBox = el('div');
    var root = el('div.screen.player', null,
      [video, subsBox, flash, spinner, uiBox, pill, nextBox, stats, panel, errorBox]);

    var engine = new VT.Engine(video);
    var subs = new VT.Subtitles(subsBox);
    var meta = null, next = null;
    var alive = true, uiOn = false, panelOn = false, statsOn = false, failed = false, chaptersOn = false;
    var story = null;                                            // the seek previews (storyboard), when there are
    var uiTimer = null, tick = null, saveTimer = null, nextTimer = null, flashTimer = null;
    var seekTo = null, seekTimer = null, seekCount = 0, seekLast = 0;
    var retries = 0, subTrack = -1, speed = +S.get('speed') || 1;
    var pillKind = '', skipSeg = null, highlightSeg = null, undoUntil = 0, undoTimer = null;
    var votes = null, state = null;          // {likes, dislikes} from Return YouTube Dislike; your rating
    var report = { cpn: cpn(), started: false, from: 0, last: 0, timer: null };

    function isTop() { var t = VT.nav.top(); return !!t && t.root === root; }

    // ---- SponsorBlock ----------------------------------------------------------------------------------------
    var sb = new VT.SponsorBlock({
      now: function () { return engine.time(); },
      seek: function (t) { engine.seek(t); },
      paused: function () { return engine.paused(); },
      rate: function () { return engine.rate(); },
      onButton: function (seg) { skipSeg = seg; drawPill(); },
      onHighlight: function (seg) { highlightSeg = seg; drawPill(); },
      onToast: function (html) { VT.ui.toast(html, 3500); },
      onViewed: function (uuid) { VT.api.viewed(uuid); },
      onSkipped: function (seg, seconds) {
        VT.lib.addSkip(seconds);
        undoUntil = Date.now() + UNDO_MS;
        if (undoTimer) clearTimeout(undoTimer);
        undoTimer = setTimeout(drawPill, UNDO_MS + 50);
        drawPill();
      }
    });

    /* the one button SponsorBlock puts on screen: skip, go to the highlight, or undo the last skip */
    function drawPill() {
      var kind = failed ? '' : (skipSeg ? 'skip' : (highlightSeg ? 'highlight' : (Date.now() < undoUntil && sb.undoSegment ? 'undo' : '')));
      pillKind = kind;
      if (!kind || panelOn) {
        pill.className = 'p-pill' + (VT.nav.current() === pill ? ' focus' : '');
        if (VT.nav.current() === pill && uiOn) VT.nav.focus(scrub, { noScroll: true });
        return;
      }
      var seg = kind === 'skip' ? skipSeg : (kind === 'highlight' ? highlightSeg : sb.undoSegment);
      var cat = S.category(seg.category) || { label: seg.category, color: '#fff' };
      var label = kind === 'skip' ? VT.t('Saltar {what}', { what: cat.label.toLowerCase() })
        : (kind === 'highlight' ? VT.t('Ir al momento destacado') : VT.t('Deshacer salto de {what}', { what: cat.label.toLowerCase() }));
      pill.innerHTML = '<span class="dot" style="background:' + cat.color + '"></span>' + u.esc(label) +
        (uiOn ? '' : '<small>OK</small>');
      pill.className = 'p-pill on' + (VT.nav.current() === pill ? ' focus' : '');
    }
    function pillAction() {
      if (pillKind === 'undo') {
        if (sb.undo()) VT.ui.toast(VT.t('Salto deshecho'));
        undoUntil = 0;
      } else {
        sb.skipCurrent();
      }
      drawPill();
    }
    pill.vtActivate = pillAction;

    function drawMarks() {
      u.empty(marks);
      var d = engine.duration() || (meta && meta.duration) || 0;
      if (!d) return;
      sb.visible().forEach(function (s) {
        var cat = S.category(s.category);
        var color = cat ? cat.color : '#fff';
        if (s.category === 'poi_highlight') {
          marks.appendChild(el('div.poi', { style: 'left:' + (s.start / d * 100) + '%;background:' + color }));
        } else {
          marks.appendChild(el('div.seg', { style: 'left:' + (s.start / d * 100) + '%;width:' +
            Math.max(0.3, (s.end - s.start) / d * 100) + '%;background:' + color }));
        }
      });
      ((next && next.chapters) || []).forEach(function (c, i) {
        if (i > 0) marks.appendChild(el('div.chap', { style: 'left:' + (c.start / d * 100) + '%' }));
      });
    }

    // ---- showing the controls ----------------------------------------------------------------------------------
    function showUI(focusBar) {
      if (failed) return;
      preloadStory();
      var was = uiOn;
      uiOn = true;
      root.classList.add('ui');
      drawUI();
      drawPill();
      if ((focusBar || !was) && !VT.nav.pointer && isTop() && !panelOn) VT.nav.focus(scrub, { noScroll: true });
      bump();
    }
    function bump() {
      if (uiTimer) clearTimeout(uiTimer);
      uiTimer = setTimeout(function () {
        if (!engine.paused() && seekTo === null && !panelOn && !chaptersOn && isTop()) hideUI();
        else bump();
      }, UI_MS);
    }
    function hideUI() {
      uiOn = false;
      root.classList.remove('ui');
      if (uiTimer) { clearTimeout(uiTimer); uiTimer = null; }
      drawPill();
    }

    function doFlash(icon) {
      flash.innerHTML = u.icon(icon);
      flash.className = 'p-flash on';
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(function () { flash.className = 'p-flash'; }, 450);
    }
    function toggle() {
      var wasPaused = engine.paused();
      engine.toggle();
      doFlash(wasPaused ? 'play' : 'pause');
    }

    function chapterAt(t) {
      var chs = (next && next.chapters) || [], found = null;
      for (var i = 0; i < chs.length; i++) if (chs[i].start <= t) found = chs[i];
      return found;
    }

    function drawUI() {
      var d = engine.duration(), t = seekTo !== null ? seekTo : engine.time();
      var pct = d ? u.clamp(t / d * 100, 0, 100) : 0;
      var live = engine.isLive();
      if (live) {
        var r = engine.range(), span = Math.max(1, r.end - r.start), behind = Math.max(0, r.end - t);
        pct = u.clamp((t - r.start) / span * 100, 0, 100);
        nowText.textContent = behind < 15 ? '' : '−' + u.time(behind);
        durText.innerHTML = '<span class="live-dot' + (behind < 15 ? ' at' : '') + '"></span>' + u.esc(VT.t('EN VIVO'));
      } else {
        nowText.textContent = u.time(t);
        durText.textContent = u.time(d);
      }
      root.classList[live ? 'add' : 'remove']('live');
      played.style.width = pct + '%';
      knob.style.left = pct + '%';
      buf.style.width = (d ? u.clamp(engine.bufferedEnd() / d * 100, 0, 100) : 0) + '%';
      var ch = chapterAt(t), seg = sb.segmentAt(t);
      chapterText.textContent = seg ? '• ' + (S.category(seg.category) || {}).label : (ch ? '• ' + ch.title : '');
      drawPreview(pct, live);
      var paused = engine.paused();
      if (playBtn.vtPaused !== paused) {
        playBtn.vtPaused = paused;
        playBtn.firstChild.outerHTML = u.icon(paused ? 'play' : 'pause');
        playBtn.lastChild.textContent = paused ? VT.t('Reproducir') : VT.t('Pausa');
      }
      var h = engine.height();
      qualityBtn.querySelector('.v').textContent = (engine.fixedHeight ? engine.fixedHeight + 'p' : VT.t('Auto')) +
        (h && !engine.fixedHeight ? ' · ' + h + 'p' : '');
      speedBtn.querySelector('.v').textContent = speed + 'x';
      var caps = (meta && meta.captions) || [];
      ccBtn.querySelector('.v').textContent = subTrack >= 0 ? (caps[subTrack].lang || VT.t('Sí')).toUpperCase() : VT.t('No');
      if (statsOn) drawStats();
    }

    function drawStats() {
      var s = engine.stats();
      var lines = [
        ['video', id],
        [VT.t('cliente'), meta ? meta.client : '-'],
        [VT.t('modo'), VT.t(s.mode) + (meta && meta.codec ? ' · ' + VT.t('pedido {codec}', { codec: meta.codec }) : '')],
        [VT.t('tamaño'), s.size + (meta && meta.heights && meta.heights.length ? ' · ' + VT.t('opciones {list}', { list: meta.heights.join('/') }) : '')],
        [VT.t('códecs'), s.codecs || (meta && meta.videoCodec) || '-'],
        [VT.t('red'), s.bandwidth || '-'],
        [VT.t('búfer'), s.buffer],
        [VT.t('perdidos'), s.dropped || '-'],
        [VT.t('anuncios'), VT.t('{n} bloqueados en este video', { n: meta ? meta.adsBlocked : 0 })],
        ['sponsor', VT.t('{n} segmentos', { n: sb.segments.length })],
        [VT.t('velocidad'), engine.rate() + 'x']
      ];
      stats.innerHTML = lines.map(function (l) {
        return '<div><b>' + l[0] + '</b>' + u.esc(String(l[1])) + '</div>';
      }).join('');
    }

    // ---- the preview of where a seek goes (YouTube's storyboard pictures) -----------------------------------
    /* paints the storyboard picture of second t into a box, scaled to its width */
    function paintFrame(box, t) {
      if (!story || !story.sheets || !story.sheets.length) { box.className = box.className.replace(/ ?has-pic/, ''); return false; }
      var per = story.cols * story.rows;
      var index = Math.max(0, Math.min(story.count - 1, Math.floor(t * 1000 / story.interval)));
      var sheet = Math.min(story.sheets.length - 1, Math.floor(index / per));
      var cell = index % per, col = cell % story.cols, row = Math.floor(cell / story.cols);
      var w = box.clientWidth || 320, h = w * story.height / story.width;
      box.style.backgroundImage = 'url("' + VT.api.img(story.sheets[sheet]) + '")';
      box.style.backgroundSize = (w * story.cols) + 'px auto';
      box.style.backgroundPosition = (-col * w) + 'px ' + (-row * h) + 'px';
      if (box.className.indexOf('has-pic') < 0) box.className += ' has-pic';
      return true;
    }
    /* the sheets, fetched ahead so the preview shows at once */
    function preloadStory() {
      if (!story || story.loaded) return;
      story.loaded = true;
      story.sheets.slice(0, 40).forEach(function (src) { var img = new Image(); img.src = VT.api.img(src); });
    }

    function drawPreview(pct, live) {
      if (seekTo === null || chaptersOn) {
        preview.className = 'p-preview';
        seekHint.className = 'p-seekhint';
        return;
      }
      var w = bar.clientWidth || 1;
      var half = (preview.offsetWidth || 320) / 2;
      preview.style.left = Math.max(half, Math.min(w - half, w * pct / 100)) + 'px';
      preview.className = 'p-preview on';
      var pic = !live && paintFrame(pvImg, seekTo);
      pvImg.style.display = pic ? '' : 'none';
      var ch = !live && chapterAt(seekTo);
      pvChapter.textContent = ch ? ch.title : '';
      pvTime.textContent = live ? '−' + u.time(Math.max(0, engine.range().end - seekTo)) : u.time(seekTo);
      var chs = (next && next.chapters) || [];
      seekHint.textContent = VT.t('OK para ir · Atrás para cancelar') + (chs.length > 1 ? ' · ▲ ' + VT.t('capítulos') : '');
      seekHint.className = 'p-seekhint on';
    }

    // ---- the chapters, each with its picture (▲ from the bar) -----------------------------------------------
    function chapterCard(c, onSelect) {
      var pic = el('div.pc-img');
      var card = el('div.pc-card', { 'data-f': true }, [pic, el('div.pc-t', { text: u.time(c.start) }),
        el('div.pc-n', { text: c.title })]);
      card.vtActivate = function () { onSelect(c); };
      card.vtPaint = function () { paintFrame(pic, c.start + Math.min(2, Math.max(0, (c.end || c.start + 4) - c.start) / 2)); };
      return card;
    }
    function openChapters() {
      var chs = (next && next.chapters) || [];
      if (chs.length < 2 || engine.isLive()) return false;
      if (seekTimer) { clearTimeout(seekTimer); seekTimer = null; }
      var from = seekTo !== null ? seekTo : engine.time();
      var current = chapterAt(from) || chs[0];
      u.empty(chapStrip);
      var row = VT.ui.row(VT.t('Capítulos'));
      var focusCard = null, cards = [];
      chs.forEach(function (c, i) {
        var withEnd = { start: c.start, end: i + 1 < chs.length ? chs[i + 1].start : engine.duration(), title: c.title };
        var card = chapterCard(withEnd, function () {
          seekTo = c.start;
          closeChapters(true);
          commitSeek();
        });
        card.vtFocus = function () { seekTo = c.start; drawUI(); };
        row.add(card);
        cards.push(card);
        if (c === current) focusCard = card;
      });
      chapStrip.appendChild(row.el);
      chaptersOn = true;
      root.classList.add('chapters');
      cards.forEach(function (card) { card.vtPaint(); });
      VT.nav.focus(focusCard || cards[0]);
      bump();
      return true;
    }
    /* keep: the chapter chosen stays as the seek's target (▼), else the seek is cancelled (Back) */
    function closeChapters(keep) {
      chaptersOn = false;
      root.classList.remove('chapters');
      u.empty(chapStrip);
      if (!keep) {
        seekTo = null;
      } else if (seekTo !== null) {
        if (seekTimer) clearTimeout(seekTimer);
        seekTimer = setTimeout(commitSeek, SEEK_COMMIT_MS);
      }
      VT.nav.focus(scrub, { noScroll: true });
      drawUI();
      bump();
    }

    // ---- seeking -------------------------------------------------------------------------------------------
    function seekBy(dir) {
      var now = Date.now();
      seekCount = now - seekLast < 700 ? seekCount + 1 : 0;
      seekLast = now;
      var step = seekCount < 4 ? 10 : (seekCount < 12 ? 30 : 60);
      var base = seekTo !== null ? seekTo : engine.time();
      var d = engine.duration();
      if (engine.isLive()) {
        var r = engine.range();
        seekTo = u.clamp(base + dir * step, r.start, r.end);
      } else {
        seekTo = u.clamp(base + dir * step, 0, d ? d - 1 : base + dir * step);
      }
      drawUI();
      bump();
      if (seekTimer) clearTimeout(seekTimer);
      seekTimer = setTimeout(commitSeek, SEEK_COMMIT_MS);
    }
    function commitSeek() {
      if (seekTimer) { clearTimeout(seekTimer); seekTimer = null; }
      if (seekTo === null) return;
      var t = seekTo;
      seekTo = null;
      engine.seek(t);
      drawUI();
    }
    function jumpTo(fraction) {
      if (engine.isLive()) {
        var r = engine.range();
        engine.seek(r.start + (r.end - r.start) * fraction);
        showUI(true);
        return;
      }
      var d = engine.duration();
      if (!d) return;
      engine.seek(d * fraction);
      showUI(true);
    }
    function seekChapter(dir) {
      var chs = (next && next.chapters) || [];
      if (!chs.length) { seekBy(dir * 6); return; }
      var t = engine.time(), goal = null;
      for (var i = 0; i < chs.length; i++) {
        if (dir > 0 && chs[i].start > t + 1) { goal = chs[i]; break; }
        if (dir < 0 && chs[i].start < t - 3) goal = chs[i];
      }
      if (goal) { engine.seek(goal.start); VT.ui.toast(VT.t('Capítulo: <b>{name}</b>', { name: u.esc(goal.title) })); showUI(); }
    }

    // ---- Me gusta / No me gusta (counts from Return YouTube Dislike; rating with your account) ------------------
    function drawLikes() {
      var rating = state ? state.rating : 'none';
      likeBtn.querySelector('.v').textContent = votes ? u.count(Math.max(0, votes.likes)) : '';
      dislikeBtn.querySelector('.v').textContent = votes ? u.count(Math.max(0, votes.dislikes)) : '';
      likeBtn.classList[rating === 'like' ? 'add' : 'remove']('on');
      dislikeBtn.classList[rating === 'dislike' ? 'add' : 'remove']('on');
      likeBtn.classList[votes ? 'remove' : 'add']('bare');
      dislikeBtn.classList[votes ? 'remove' : 'add']('bare');
    }
    function setRating(from, to) {
      state = state || { rating: 'none' };
      if (votes) {
        if (from === 'like') votes.likes--;
        if (from === 'dislike') votes.dislikes--;
        if (to === 'like') votes.likes++;
        if (to === 'dislike') votes.dislikes++;
      }
      state.rating = to;
      drawLikes();
    }
    function rate(r) {
      bump();
      if (!VT.api.signedIn()) {
        VT.ui.toast(VT.api.canAccount() ? VT.t('Inicia sesión en <b>Ajustes › Cuenta de YouTube</b> para calificar videos')
          : VT.t('Calificar videos necesita el puente y tu cuenta de YouTube'));
        return;
      }
      var old = state ? state.rating : 'none';
      var to = old === r ? 'none' : r;
      setRating(old, to);
      VT.api.rate(id, to).then(function () {
        VT.ui.toast(to === 'like' ? VT.t('Te gusta este video') : (to === 'dislike' ? VT.t('No te gusta este video') : VT.t('Calificación quitada')));
      }, function (err) {
        setRating(to, old);
        VT.ui.toast(VT.t('No se pudo calificar.') + ' ' + u.esc(u.errorText(err)));
      });
    }
    likeBtn.vtActivate = function () { rate('like'); };
    dislikeBtn.vtActivate = function () { rate('dislike'); };
    drawLikes();

    // ---- your YouTube history: the start, then the parts watched, as YouTube's own players report them ------------
    function reporting() {
      return VT.api.signedIn() && meta && !meta.live && !failed;
    }
    function sendWatch(upTo) {
      if (!report.started || !reporting()) return;
      var et = upTo != null ? upTo : engine.time();
      if (et <= report.from + 0.5) return;
      VT.api.watch({ id: id, cpn: report.cpn, st: report.from.toFixed(3), et: et.toFixed(3),
                     state: engine.paused() ? 'paused' : 'playing' }).catch(function (err) {
        VT.log.warn('historial de YouTube:', err.message);
      });
      report.from = et;
    }
    function startReport() {
      if (report.started || !reporting()) return;
      report.started = true;
      report.from = report.last = engine.time();
      VT.api.watch({ id: id, cpn: report.cpn, event: 'start', t: report.from.toFixed(3) }).catch(function (err) {
        VT.log.warn('historial de YouTube:', err.message);
      });
      report.timer = setInterval(function () { if (!engine.paused()) sendWatch(); }, REPORT_MS);
    }

    // ---- the buttons ---------------------------------------------------------------------------------------------
    backBtn.vtActivate = function () { VT.app.back(); };
    scrub.vtActivate = function () { if (seekTo !== null) commitSeek(); else toggle(); drawUI(); };
    function cancelSeek() {
      seekTo = null;
      if (seekTimer) { clearTimeout(seekTimer); seekTimer = null; }
      drawUI();
      VT.ui.toast(VT.t('Sigue donde ibas'), 1500);
    }
    // with the pointer: a click on the bar seeks there
    scrub.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var r = bar.getBoundingClientRect();
      if (r.width > 0) jumpTo(u.clamp((e.clientX - r.left) / r.width, 0, 0.999));
    });
    rewindBtn.vtActivate = function () { engine.seek(engine.time() - 10); drawUI(); bump(); };
    forwardBtn.vtActivate = function () { engine.seek(engine.time() + 10); drawUI(); bump(); };
    playBtn.vtActivate = function () { toggle(); drawUI(); bump(); };
    ccBtn.vtActivate = function () { subtitlesMenu(); };
    speedBtn.vtActivate = function () { speedMenu(); };
    qualityBtn.vtActivate = function () { qualityMenu(); };
    moreBtn.vtActivate = function () { optionsMenu(); };
    moreHint.vtActivate = function () { openPanel(); };

    function qualityMenu() {
      var heights = engine.heights();
      var items = [{ label: VT.t('Automática'), hint: engine.height() ? VT.t('ahora {h}p', { h: engine.height() }) : '',
                     checked: !engine.fixedHeight, onSelect: function () { engine.setHeight(0); drawUI(); } }];
      heights.forEach(function (h) {
        items.push({ label: h + 'p', hint: h >= 720 ? 'HD' : '', checked: engine.fixedHeight === h,
                     onSelect: function () { engine.setHeight(h); VT.ui.toast(VT.t('Calidad: <b>{h}p</b>', { h: h })); drawUI(); } });
      });
      if (heights.length < 2) items.push({ label: VT.t('Este video solo tiene una calidad disponible aquí'), inert: true });
      VT.ui.menu(VT.t('Calidad'), items);
    }

    function speedMenu() {
      VT.ui.menu(VT.t('Velocidad'), SPEEDS.map(function (r) {
        return { label: r === 1 ? VT.t('Normal') : r + 'x', checked: speed === r,
                 onSelect: function () {
                   speed = r;
                   engine.setRate(r);
                   if (!engine.isLive()) S.set('speed', r);       // the next videos keep it
                   drawUI();
                 } };
      }));
    }

    function subtitlesMenu() {
      var caps = (meta && meta.captions) || [];
      if (!caps.length) { VT.ui.toast(VT.t('Este video no tiene subtítulos')); return; }
      VT.ui.menu(VT.t('Subtítulos'), [{ label: VT.t('Desactivados'), checked: subTrack < 0, onSelect: function () { setSubtitles(-1); } }]
        .concat(caps.map(function (c, i) {
          return { label: (c.name || c.lang) + (c.auto ? ' ' + VT.t('(automáticos)') : ''), checked: subTrack === i,
                   onSelect: function () { setSubtitles(i); } };
        })));
    }

    function optionsMenu() {
      if (!meta) return;
      var caps = meta.captions || [];
      var items = [
        { label: VT.t('Calidad'), hint: engine.fixedHeight ? engine.fixedHeight + 'p' : VT.t('Automática'), onSelect: qualityMenu },
        { label: VT.t('Velocidad'), hint: speed + 'x', onSelect: speedMenu },
        { label: VT.t('Subtítulos'), hint: subTrack >= 0 ? (caps[subTrack].name || caps[subTrack].lang) : (caps.length ? VT.t('No') : VT.t('No hay')),
          onSelect: subtitlesMenu },
        { label: 'SponsorBlock', hint: S.get('sbEnabled') ? VT.t('Activado') : VT.t('Desactivado'), onSelect: function () {
          S.set('sbEnabled', !S.get('sbEnabled'));
          VT.ui.toast(S.get('sbEnabled') ? VT.t('SponsorBlock activado') : VT.t('SponsorBlock desactivado'));
          if (S.get('sbEnabled') && !sb.segments.length) loadSegments(); else sb.update();
          drawMarks();
        } },
        { label: VT.t('Información técnica'), hint: statsOn ? VT.t('Visible') : '', onSelect: function () {
          statsOn = !statsOn; stats.className = 'p-stats' + (statsOn ? ' on' : ''); if (statsOn) drawStats();
        } }
      ];
      if (engine.isLive()) {
        items.unshift({ label: VT.t('Ir al momento en vivo'), onSelect: function () { engine.goLive(); showUI(true); } });
      }
      if (queue) {
        var nextUp = queue.items[queue.index + 1];
        items.unshift({ label: VT.t('Ver la lista'), hint: VT.t('{i} de {n}', { i: queue.index + 1, n: queue.items.length }), onSelect: openPanel });
        if (nextUp) items.unshift({ label: VT.t('Siguiente de la lista'), hint: nextUp.title, onSelect: function () { goQueue(queue.index + 1); } });
      }
      if (VT.api.signedIn()) {
        items.push({ label: VT.t('Guardar en Ver más tarde'), onSelect: function () {
          VT.api.watchLater(id).then(function () { VT.ui.toast(VT.t('Guardado en <b>Ver más tarde</b>')); },
            function (err) { VT.ui.toast(VT.t('No se pudo guardar.') + ' ' + u.esc(u.errorText(err))); });
        } });
      }
      var cid = meta.channelId || item.channelId;
      if (cid && VT.api.signedIn() && state && state.subscribed !== null && state.subscribed !== undefined) {
        var subscribed = state.subscribed;
        items.push({ label: subscribed ? VT.t('Cancelar suscripción en YouTube') : VT.t('Suscribirse en YouTube'), hint: meta.channel,
          onSelect: function () {
            VT.api.subscribe(state.channelId || cid, !subscribed).then(function () {
              state.subscribed = !subscribed;
              VT.ui.toast(subscribed ? VT.t('Suscripción cancelada') : VT.t('Te suscribiste a <b>{name}</b>', { name: u.esc(meta.channel) }));
            }, function (err) { VT.ui.toast(VT.t('No se pudo cambiar la suscripción.') + ' ' + u.esc(u.errorText(err))); });
          } });
      }
      if (cid) {
        items.push({ label: VT.t('Ir al canal'), hint: meta.channel, onSelect: function () {
          save();
          VT.app.open('channel', { id: cid, title: meta.channel, thumb: next && next.owner ? next.owner.thumb : '' });
        } });
        var following = VT.lib.isFollowing(cid);
        items.push({ label: following ? VT.t('Dejar de seguir en esta TV') : VT.t('Seguir en esta TV'), hint: meta.channel, onSelect: function () {
          if (following) VT.lib.unfollow(cid);
          else VT.lib.follow({ id: cid, title: meta.channel, thumb: next && next.owner ? next.owner.thumb : '' });
          var who = { name: u.esc(meta.channel) };
          VT.ui.toast(following ? VT.t('Dejaste de seguir a <b>{name}</b>', who) : VT.t('Ahora sigues a <b>{name}</b>', who));
        } });
      }
      VT.ui.menu(VT.t('Opciones'), items);
    }

    // ---- more videos and chapters (below the controls) ------------------------------------------------------
    function openPanel() {
      if (!next || panelOn) return;
      commitSeek();
      u.empty(panel);
      var first = null;
      if (next.chapters && next.chapters.length) {
        var crow = VT.ui.row(VT.t('Capítulos'));
        var current = chapterAt(engine.time());
        var painted = [];
        next.chapters.forEach(function (c, i) {
          var withEnd = { start: c.start, end: i + 1 < next.chapters.length ? next.chapters[i + 1].start : engine.duration(),
                          title: c.title };
          var card = chapterCard(withEnd, function () { engine.seek(c.start); closePanel(); });
          crow.add(card);
          painted.push(card);
          if (current === c) first = card;
        });
        panel.appendChild(crow.el);
        setTimeout(function () { painted.forEach(function (card) { card.vtPaint(); }); }, 0);
      }
      if (queue) {
        var named = { name: queue.title || '' };
        var qrow = VT.ui.row((queue.shuffled ? VT.t('Lista (aleatoria): {name}', named) : VT.t('Lista: {name}', named)) +
          ' · ' + VT.t('{i} de {n}', { i: queue.index + 1, n: queue.items.length }));
        queue.items.forEach(function (v, i) {
          var card = VT.ui.videoCard(v, { onSelect: function () { goQueue(i); } });
          if (i === queue.index) card.className += ' now';
          qrow.add(card);
          if (i === queue.index + 1 && !first) first = card;
        });
        panel.appendChild(qrow.el);
        if (!first) first = qrow.track.querySelector('[data-f]');
      }
      var rrow = VT.ui.row(VT.t('Más videos'), { card: { onSelect: function (v) { playOther(v); } } });
      rrow.set(next.related.slice(0, 20));
      panel.appendChild(rrow.el);
      panelOn = true;
      root.classList.add('panel');
      drawPill();
      bump();
      VT.nav.focus(first || rrow.track.querySelector('[data-f]') || panel.querySelector('[data-f]'));
    }
    function closePanel() {
      panelOn = false;
      root.classList.remove('panel');
      showUI(false);
      VT.nav.focus(buttons.querySelector('.pbtn'), { noScroll: true });
    }

    function playOther(v) {
      save();
      VT.app.replace('player', { id: v.id, item: v });
    }
    function goQueue(i) {
      var v = queue && queue.items[i];
      if (!v) return;
      save();
      VT.app.replace('player', { id: v.id, item: v, queue: u.assign({}, queue, { index: i }) });
    }

    // ---- the end -------------------------------------------------------------------------------------------
    function onEnded() {
      var d = (meta && meta.duration) || 0, at = engine.time();
      if (meta && !meta.live && d > 30 && at < d - 15 && retries < 3) {
        // YouTube cut the stream on the way: not the end, start again from where it was (Playtube 1.2.0)
        VT.log.warn('el video terminó antes de tiempo en', at, 'de', d, '-> de nuevo');
        retries++;
        engine.unload();
        start(true, at);
        return;
      }
      save(true);
      sendWatch();
      if (!queue && (!next || !next.related || !next.related.length) && S.get('autoplay') && !onEnded.asked) {
        // the page of more videos never came: asked again, for what plays next
        onEnded.asked = true;
        VT.api.next(id).then(function (n) { if (alive) { next = n; if (n.related.length) onEnded(); } }, function () {});
      }
      var inList = queue && queue.items[queue.index + 1];
      var fresh = next && next.related ? next.related.filter(function (v) { return !v.live && !playedIds[v.id]; }) : [];
      var up = inList || fresh[0] || (next && next.related && next.related.filter(function (v) { return !v.live; })[0]);
      if (!up || (!inList && !S.get('autoplay'))) { showUI(true); return; }
      var left = 6;
      function draw() {
        nextBox.innerHTML = '<div class="lbl">' + u.esc((inList ? VT.t('Siguiente en la lista en {n} s', { n: left }) : VT.t('Siguiente en {n} s', { n: left })) +
          ' · ' + VT.t('OK para verlo ya · Atrás para quedarte')) + '</div><div class="t">' + u.esc(up.dearrowTitle || up.title) + '</div>';
      }
      draw();
      nextBox.className = 'p-next on';
      nextBox.vtUp = up;
      nextBox.vtGo = inList ? function () { goQueue(queue.index + 1); } : function () { playOther(up); };
      nextTimer = setInterval(function () {
        left--;
        if (left <= 0) { var go = nextBox.vtGo; cancelNext(); go(); } else draw();
      }, 1000);
    }
    function cancelNext() {
      if (nextTimer) { clearInterval(nextTimer); nextTimer = null; }
      nextBox.className = 'p-next';
      var up = nextBox.vtUp;
      nextBox.vtUp = null;
      return up;
    }

    // ---- history ---------------------------------------------------------------------------------------------
    function save(ended) {
      if (!meta || failed || meta.live) return;
      var d = engine.duration() || meta.duration;
      if (!d) return;
      VT.lib.remember({ id: id, title: meta.title || item.title, channel: meta.channel || item.channel,
                        channelId: meta.channelId || item.channelId, duration: Math.round(d),
                        t: Math.round(ended ? d : engine.time()) });
    }

    // ---- loading -------------------------------------------------------------------------------------------
    function fail(message, titleText) {
      failed = true;
      hideUI();
      skipSeg = highlightSeg = null;
      undoUntil = 0;
      drawPill();
      cancelNext();
      spinner.className = 'spinner p-spinner';
      u.empty(errorBox);
      errorBox.appendChild(VT.ui.message(titleText || VT.t('No se pudo reproducir'), message, [
        { label: VT.t('Reintentar'), fn: function () { u.empty(errorBox); failed = false; start(true); } },
        { label: VT.t('Volver'), fn: function () { VT.app.back(); } }
      ]));
      VT.nav.focusFirst(errorBox);
    }

    function start(fresh, at) {
      spinner.className = 'spinner p-spinner on';
      VT.api.video(id, { maxHeight: S.get('maxHeight'), codec: S.codec(), fresh: fresh }).then(function (m) {
        if (!alive) return;
        meta = m;
        story = m.storyboard && m.storyboard.sheets && m.storyboard.sheets.length ? m.storyboard : null;
        title.textContent = daTitle || m.title || item.title;
        subline.textContent = m.channel || item.channel || '';
        var startAt = at || params.t || 0;
        var seen = VT.lib.progress(id);
        var resumed = false;
        if (!at && !params.t && seen && seen.t > 10 && m.duration && seen.t < m.duration - 20) {
          startAt = seen.t;
          resumed = true;
        }
        VT.log.info('reproduciendo', id, m.client, m.mode, (m.heights || []).join('/'));
        return engine.load(m, startAt).then(function () {
          if (!alive) return;
          spinner.className = 'spinner p-spinner';
          showUI(true);
          if (resumed) VT.ui.toast(VT.t('Continuando desde <b>{time}</b>', { time: u.time(startAt) }), 3500);
          if ((S.get('subtitles') || (S.get('subtitleChoice') && S.get('subtitleChoice') !== 'off')) && subTrack < 0) {
            autoSubtitles();
          } else if (subTrack >= 0) {
            setSubtitles(subTrack, true);
          }
          if (m.live) speed = 1;
          if (speed !== 1) engine.setRate(speed);
          playedIds[id] = true;
          drawMarks();
        });
      }).catch(function (err) {
        if (!alive) return;
        VT.log.warn('no se pudo reproducir', id, err && err.kind, err && err.message);
        var kind = err && err.kind;
        // the bot check flags the connection, not the video: its own words ("sign in to confirm...") would send
        // you to a sign-in that changes nothing (Playtube's lesson)
        fail(u.errorText(err), kind === 'blocked' ? VT.t('YouTube bloquea tu conexión por ahora')
          : (kind === 'age' ? VT.t('Video con restricción de edad') : (kind === 'network' ? VT.t('Sin conexión') : null)));
      });
    }

    function loadSegments() {
      var cats = S.CATEGORIES.filter(function (c) { return S.behaviour(c.id) !== 'ignore'; }).map(function (c) { return c.id; });
      if (!cats.length) return;
      VT.api.segments(id, cats).then(function (list) {
        if (!alive) return;
        sb.setSegments(list);
        drawMarks();
        if (sb.segments.length) VT.log.info('sponsorblock:', sb.segments.length, 'segmentos');
      }, function (err) { VT.log.warn('sponsorblock:', err.message); });
    }

    function loadExtras() {
      VT.api.next(id).then(function (n) {
        if (!alive) return;
        next = n;
        if (n.owner && n.owner.thumb) { u.empty(avatar); avatar.appendChild(VT.ui.picture(n.owner.thumb)); }
        var extra = [meta ? meta.channel : item.channel, n.views, n.date].filter(function (x) { return x; });
        subline.textContent = extra.join(' • ');
        drawMarks();
      }, function (err) { VT.log.warn('relacionados:', err.message); next = { related: [], chapters: [] }; });
      if (S.get('sbEnabled') && !item.live) loadSegments();
      VT.api.votes(id).then(function (v) {                     // Return YouTube Dislike's counts
        if (!alive || !v) return;
        votes = { likes: v.likes || 0, dislikes: v.dislikes || 0 };
        if (state && state.rating === 'like' && !votes.likes) votes.likes = 1;
        drawLikes();
      }, function (err) { VT.log.warn('return youtube dislike:', err.message); });
      if (VT.api.signedIn()) {
        VT.api.state(id).then(function (st) { if (alive) { state = st; drawLikes(); } },
          function (err) { VT.log.warn('estado del video:', err.message); });
      }
      if (!daTitle) {
        VT.dearrow.title(id).then(function (t) { if (alive && t) { daTitle = t; title.textContent = t; } });
      }
    }

    // ---- subtitles ---------------------------------------------------------------------------------------------
    function autoSubtitles() {
      var tracks = (meta && meta.captions) || [];
      var choice = S.get('subtitleChoice');
      if (choice === 'off') return;
      var lang = choice || String(S.get('lang')).split('-')[0];
      for (var i = 0; i < tracks.length; i++) if (tracks[i].lang.indexOf(lang) === 0 && !tracks[i].auto) return setSubtitles(i, true);
      for (var j = 0; j < tracks.length; j++) if (tracks[j].lang.indexOf(lang) === 0) return setSubtitles(j, true);
    }

    function setSubtitles(i, quiet) {
      subTrack = i;
      drawUI();
      if (!quiet) S.set('subtitleChoice', i < 0 ? 'off' : (meta.captions[i].lang || '').split('-')[0]);
      if (i < 0) { subs.clear(); if (!quiet) VT.ui.toast(VT.t('Subtítulos desactivados')); return; }
      var track = meta.captions[i];
      subs.load(track.url).then(function (n) {
        var named = { name: u.esc(track.name || track.lang) };
        if (!quiet) VT.ui.toast(n ? VT.t('Subtítulos: <b>{name}</b>', named) : VT.t('Subtítulos: <b>{name}</b> (vacíos)', named));
      }, function (err) { VT.ui.toast(VT.t('No se pudieron cargar los subtítulos.') + ' ' + u.esc(u.errorText(err))); });
    }

    // ---- the video element -----------------------------------------------------------------------------------
    video.addEventListener('waiting', function () { if (!failed) spinner.className = 'spinner p-spinner on'; });
    video.addEventListener('playing', function () { spinner.className = 'spinner p-spinner'; drawUI(); startReport(); });
    video.addEventListener('pause', function () { sendWatch(); if (!failed && isTop()) showUI(false); });
    video.addEventListener('seeking', function () {
      if (report.started) { sendWatch(report.last); report.from = engine.time(); }
    });
    video.addEventListener('play', function () { cancelNext(); drawUI(); });
    video.addEventListener('seeked', function () { sb.update(); });
    video.addEventListener('ended', onEnded);
    video.addEventListener('loadedmetadata', drawMarks);
    root.addEventListener('mousemove', function () { if (VT.nav.pointer && !failed) showUI(false); });

    engine.on('error', function (e) {
      if (!alive || !e.fatal || failed) return;
      var at = engine.time();
      retries++;
      if (retries === 1) {             // an expired address: ask the source again, from the same second
        VT.log.warn('error fatal, pidiendo el video de nuevo en', at);
        engine.unload();
        start(true, at);
      } else if (retries === 2 && meta && meta.progressive && engine.mode === 'dash') {
        VT.log.warn('error fatal otra vez, usando el archivo 360p');
        engine.unload();
        engine._loadPlain(meta.progressive, at, 'progresivo (respaldo)').catch(function (err) { fail(u.errorText(err)); });
      } else {
        fail(VT.t('La TV no pudo seguir reproduciendo este video ({code}). Vuelve a intentarlo; si pasa con todos los ' +
                  'videos, baja la calidad máxima en Ajustes.', { code: e.code || '?' }));
      }
    });

    // ---- keys --------------------------------------------------------------------------------------------------
    function onKey(name, e) {
      if (failed) return false;                                    // the error's buttons; Back leaves
      if (nextTimer) {
        if (name === 'enter') { var go = nextBox.vtGo; cancelNext(); go(); return true; }
        if (name === 'back') { cancelNext(); showUI(true); return true; }
      }
      switch (name) {                                              // keys other remotes have
        case 'menu': case 'blue': optionsMenu(); return true;
        case 'digit': var n = VT.keys.digit(e); if (n >= 0) jumpTo(n / 10); return true;
        case 'playPause': toggle(); showUI(); return true;
        case 'play': engine.play(); showUI(); return true;
        case 'pause': engine.pause(); showUI(); return true;
        case 'stop': VT.app.back(); return true;
        case 'ff': showUI(true); seekBy(1); return true;
        case 'rw': showUI(true); seekBy(-1); return true;
        case 'chUp': seekChapter(1); return true;
        case 'chDown': seekChapter(-1); return true;
        case 'green': if (pillKind) pillAction(); return true;
        case 'yellow': if (sb.undo()) VT.ui.toast(VT.t('Salto deshecho')); return true;
        case 'red': statsOn = !statsOn; stats.className = 'p-stats' + (statsOn ? ' on' : ''); if (statsOn) drawStats(); return true;
      }
      if (chaptersOn) {
        bump();
        if (name === 'back') { closeChapters(false); VT.ui.toast(VT.t('Sigue donde ibas'), 1500); return true; }
        if (name === 'down') { closeChapters(true); return true; }
        if (name === 'up') return true;
        return false;                                              // ◀ ▶ among the chapters, OK goes
      }
      if (panelOn) {
        bump();
        if (name === 'back') { closePanel(); return true; }
        if (name === 'up') {
          var rows = panel.querySelectorAll('.row'), cur = VT.nav.current();
          if (!cur || !rows.length || rows[0].contains(cur)) { closePanel(); return true; }
        }
        return false;                                              // moving among the cards
      }
      if (!uiOn) {
        if (name === 'enter') {
          if (pillKind) pillAction();
          else { toggle(); showUI(true); }
          return true;
        }
        if (name === 'left' || name === 'right') { showUI(true); seekBy(name === 'right' ? 1 : -1); return true; }
        if (name === 'up' || name === 'down') { showUI(true); return true; }
        return name !== 'back';                                    // Back leaves the video
      }
      bump();
      var cur2 = VT.nav.current();
      if (cur2 === scrub) {
        if (name === 'left' || name === 'right') { seekBy(name === 'right' ? 1 : -1); return true; }
        if (name === 'enter') { scrub.vtActivate(); return true; }
        if (name === 'up' && openChapters()) return true;
      }
      if (name === 'down' && cur2 && (buttons.contains(cur2) || cur2 === moreHint)) { openPanel(); return true; }
      if (name === 'back') {
        if (seekTo !== null) { cancelSeek(); return true; }
        hideUI();
        return true;
      }
      return false;                                                // arrows and OK among the buttons
    }

    return {
      el: root,
      onShow: function (first) {
        if (!first) { VT.nav.restore(); showUI(false); return; }
        start(false);
        loadExtras();
        tick = setInterval(function () {
          if (!alive) return;
          sb.update();
          if (subs.cues.length) subs.render(engine.time());
          if (uiOn) drawUI();
          if (pillKind === 'undo' && Date.now() > undoUntil) drawPill();
          if (!video.seeking) report.last = engine.time();
        }, 150);
        saveTimer = setInterval(function () { if (!engine.paused()) save(); }, 5000);
      },
      onHide: function () { engine.pause(); save(); },
      onKey: onKey,
      onClick: function () {                                       // a click on the picture
        if (failed) return;
        if (!uiOn) showUI(false); else { toggle(); drawUI(); }
      },
      destroy: function () {
        save();
        sendWatch(report.last);
        if (report.timer) clearInterval(report.timer);
        alive = false;
        clearInterval(tick);
        clearInterval(saveTimer);
        if (uiTimer) clearTimeout(uiTimer);
        if (seekTimer) clearTimeout(seekTimer);
        if (undoTimer) clearTimeout(undoTimer);
        cancelNext();
        sb.reset();
        engine.unload();
      }
    };
  };
})();
