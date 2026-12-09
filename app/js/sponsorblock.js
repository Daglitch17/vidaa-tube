/* VidaaTube — SponsorBlock while a video plays.

   A port of ReVanced's SegmentPlaybackController (revanced-integrations, youtube/sponsorblock): the same
   behaviours per category (skip, skip once, show a button, only on the bar, off), the same rules — a skip button
   shown for 3.8 s when a segment starts, not shown in its last 0.8 s, the innermost of nested segments, the
   highlight offered at the start, a repeated skip of the same segment ignored for 0.5 s, the segments skipped
   with it counted as skipped, a toast that groups skips 0.25 s apart, a "viewed" report to SponsorBlock.
   Where ReVanced is told the time every second and schedules a timer for the next skip, this is asked every
   0.15 s and schedules the same timer, so a skip lands at the segment's start. Added: undo the last skip. */
(function () {
  'use strict';
  var VT = window.VT;
  var S = VT.settings;

  var BUTTON_MS = 3800;             // DURATION_TO_SHOW_SKIP_BUTTON
  var NEAR_END = 0.8;               // minMillisOfSegmentRemainingThreshold
  var SAME_SKIP_MS = 500;           // minTimeBetweenSkippingSameSegment
  var TOAST_GROUP_MS = 250;         // delayToToastMilliseconds
  var UNDO_MS = 8000;

  function contains(a, b) { return a.start <= b.start && b.end <= a.end; }
  function endIsNear(s, t, threshold) { return Math.abs(s.end - t) <= threshold; }

  function SponsorBlock(h) {
    // h: {now(), seek(t), paused(), rate(), onButton(seg), onHighlight(seg), onToast(text), onViewed(uuid),
    //     onSkipped(seg, seconds)}
    this.h = h;
    this.reset();
  }

  var P = SponsorBlock.prototype;

  P.reset = function () {
    if (this.timer) clearTimeout(this.timer);
    if (this.buttonShown) this.h.onButton(null);
    if (this.highlightShown) this.h.onHighlight(null);
    this.buttonShown = null;
    this.segments = [];
    this.highlight = null;
    this.current = null;
    this.hidden = [];
    this.buttonEnd = 0;
    this.highlightShowEnd = 0;
    this.highlightShown = null;
    this.lastSkipped = null;
    this.lastSkippedAt = 0;
    this.undoSegment = null;
    this.undoUntil = 0;
    this.toastCount = 0;
    this.toastSegment = null;
    this.timer = null;
  };

  P.enabled = function () { return !!S.get('sbEnabled'); };

  P.shouldAutoSkip = function (s) {
    var b = s.behaviour;
    return (b === 'skip' || b === 'skip-once') && !(s.didAuto && b === 'skip-once') && !s.unskipped;
  };

  /* list: [{start, end, category, uuid}] as the source gives them */
  P.setSegments = function (list) {
    this.reset();
    var min = +S.get('sbMinDuration') || 0;
    var segs = [];
    (list || []).forEach(function (s) {
      var behaviour = S.behaviour(s.category);
      if (behaviour === 'ignore') return;
      var highlight = s.category === 'poi_highlight';
      if (!highlight && s.end - s.start < min) return;
      segs.push({ start: s.start, end: highlight ? s.start : s.end, category: s.category, uuid: s.uuid,
                  behaviour: behaviour, didAuto: false, unskipped: false });
    });
    segs.sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    this.segments = segs;
    for (var i = 0; i < segs.length; i++) if (segs[i].category === 'poi_highlight') { this.highlight = segs[i]; break; }
    if (this.highlight) {
      var t = this.h.now();
      if (t < this.highlight.start) {
        if (this.shouldAutoSkip(this.highlight)) this.skip(this.highlight, false);
        // loading took time: offer the highlight for a few seconds after the segments arrive
        else this.highlightShowEnd = Date.now() + Math.min(BUTTON_MS, (this.highlight.start - t) * 1000);
      }
    }
    this.update();
  };

  /* what the bar draws: every segment that is not off */
  P.visible = function () { return this.segments; };

  P.update = function () {
    var h = this.h, self = this;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.enabled() || !this.segments.length) { this._button(null); this._highlight(null); return; }
    var t = h.now();
    this.hidden = this.hidden.filter(function (s) { return s.start <= t && t < s.end; });
    var rate = h.rate() || 1;
    var lookAhead = rate * 1.2;
    var found = null, upcoming = null;
    for (var i = 0; i < this.segments.length; i++) {
      var s = this.segments[i];
      if (s.behaviour === 'seekbar-only' || s.category === 'poi_highlight') continue;
      if (s.end <= t) continue;                       // past this segment
      if (s.start <= t) {                             // inside it
        if (this.shouldAutoSkip(s)) { this.skip(s, false); return; }
        if (!found || contains(found, s)) {
          if (this.current === s || !endIsNear(s, t, NEAR_END)) found = s;
        }
        continue;                                     // a nested one may follow
      }
      if (t + lookAhead < s.start) break;              // nothing close enough
      if (this.shouldAutoSkip(s)) { upcoming = s; break; }
    }

    var hl = this.highlight;
    if (hl && (t < BUTTON_MS / 1000 || (this.highlightShowEnd && Date.now() < this.highlightShowEnd)) && t < hl.start) {
      this._highlight(hl);
    } else {
      this.highlightShowEnd = 0;
      this._highlight(null);
    }

    if (found && this.hidden.indexOf(found) >= 0) found = null;
    if (this.current !== found) {
      this._setCurrent(found);
    } else if (found && this.buttonEnd && this.buttonEnd <= Date.now()) {
      this.buttonEnd = 0;                              // auto-hide the skip button
      this.hidden.push(found);
      this._button(null);
    }

    if (upcoming && !h.paused()) {                     // skip right at the start, not up to 0.15 s late
      this.timer = setTimeout(function () { self.timer = null; self.update(); },
        Math.max(0, (upcoming.start - t) / rate * 1000));
    }
  };

  P._setCurrent = function (seg) {
    this.current = seg;
    if (seg) {
      this.buttonEnd = S.get('sbAutoHideButton') ? Date.now() + BUTTON_MS : 0;
      this._button(seg);
    } else {
      this.buttonEnd = 0;
      this._button(null);
    }
  };

  P._button = function (seg) {
    if (this.buttonShown !== seg) { this.buttonShown = seg; this.h.onButton(seg); }
  };

  P._highlight = function (seg) {
    if (this.highlightShown !== seg) { this.highlightShown = seg; this.h.onHighlight(seg); }
  };

  P.skip = function (seg, manual) {
    var h = this.h, self = this;
    this._highlight(null);
    this._button(null);
    var now = Date.now();
    if (this.lastSkipped === seg && now - this.lastSkippedAt < Math.max(SAME_SKIP_MS, SAME_SKIP_MS / (h.rate() || 1))) return;
    this.lastSkipped = seg;
    this.lastSkippedAt = now;
    this.current = null;
    if (seg === this.highlight) this.highlightShowEnd = 0;
    var from = h.now();
    var highlight = seg.category === 'poi_highlight';
    h.seek(highlight ? seg.start : seg.end);
    var paused = h.paused();
    if (!manual) {
      for (var i = 0; i < this.segments.length; i++) {
        var o = this.segments[i];
        if (seg.end < o.start) break;
        if (o === seg || (o.category !== 'poi_highlight' && contains(seg, o))) {
          o.didAuto = true;
          if (S.get('sbToast') && !paused) this._toast(o);
        }
      }
    }
    if (!highlight) {
      h.onSkipped(seg, seg.end - Math.max(from, seg.start));
      this.undoSegment = seg;
      this.undoUntil = now + UNDO_MS;
    }
    if (!paused && S.get('sbTrackSkips') && seg.uuid) h.onViewed(seg.uuid);
    setTimeout(function () { self.update(); }, 0);
  };

  P._toast = function (seg) {
    var self = this;
    this.toastCount++;
    if (this.toastCount > 1) return;                   // a toast is already on its way
    this.toastSegment = seg;
    setTimeout(function () {
      if (!self.toastSegment) return;
      var cat = S.category(self.toastSegment.category);
      self.h.onToast(self.toastCount === 1
        ? 'Se saltó: <b>' + (cat ? cat.label : self.toastSegment.category) + '</b>'
        : 'Se saltaron <b>' + self.toastCount + ' segmentos</b>');
      self.toastCount = 0;
      self.toastSegment = null;
    }, TOAST_GROUP_MS);
  };

  /* the skip button, or the highlight, by hand (OK or the green key) */
  P.skipCurrent = function () {
    if (this.current) { this.skip(this.current, true); return true; }
    if (this.highlightShown) { this.skip(this.highlightShown, true); return true; }
    return false;
  };

  /* go back to the start of the last segment skipped, and leave it alone this time */
  P.undo = function () {
    var seg = this.undoSegment;
    if (!seg || Date.now() > this.undoUntil) return false;
    seg.unskipped = true;
    this.undoSegment = null;
    this.hidden.push(seg);
    this.h.seek(seg.start);
    return true;
  };

  /* the segment the time is in (for the bar's label) */
  P.segmentAt = function (t) {
    for (var i = 0; i < this.segments.length; i++) {
      var s = this.segments[i];
      if (s.category !== 'poi_highlight' && s.start <= t && t < s.end) return s;
    }
    return null;
  };

  VT.SponsorBlock = SponsorBlock;
})();
