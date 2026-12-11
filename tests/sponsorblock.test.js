/* The SponsorBlock logic (app/js/sponsorblock.js) with a pretend player. Run: node tests/sponsorblock.test.js */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var assert = require('assert');

var root = path.join(__dirname, '..', 'app', 'js');
var store = {};
var ctx = {
  window: {}, console: console, JSON: JSON, Date: Date, Math: Math, Object: Object, Array: Array, String: String,
  setTimeout: function (fn) { return 1; }, clearTimeout: function () {},
  document: { documentElement: {}, write: function () {} },
  localStorage: { getItem: function (k) { return store[k] || null; }, setItem: function (k, v) { store[k] = v; },
                  removeItem: function (k) { delete store[k]; } }
};
ctx.window = ctx;
vm.createContext(ctx);
['core/profiles.js', 'core/i18n.js', 'core/util.js', 'core/settings.js', 'sponsorblock.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
});
var VT = ctx.VT;
VT.log = { error: function () {} };

function player(t) {
  var p = { t: t, paused: false, seeks: [], buttons: [], highlights: [], toasts: [], viewed: [], skipped: [] };
  p.sb = new VT.SponsorBlock({
    now: function () { return p.t; },
    seek: function (to) { p.seeks.push(to); p.t = to; },
    paused: function () { return p.paused; },
    rate: function () { return 1; },
    onButton: function (s) { p.buttons.push(s ? s.category : null); },
    onHighlight: function (s) { p.highlights.push(s ? s.category : null); },
    onToast: function (h) { p.toasts.push(h); },
    onViewed: function (u) { p.viewed.push(u); },
    onSkipped: function (s, secs) { p.skipped.push([s.category, secs]); }
  });
  return p;
}

var SEGMENTS = [
  { start: 8, end: 14, category: 'sponsor', uuid: 'a' },
  { start: 30, end: 36, category: 'selfpromo', uuid: 'b' },
  { start: 50, end: 50, category: 'poi_highlight', uuid: 'c' },
  { start: 70, end: 71, category: 'filler', uuid: 'd' }     // off by default: never seen
];

// ReVanced's defaults
assert.strictEqual(VT.settings.behaviour('sponsor'), 'skip-once');
assert.strictEqual(VT.settings.behaviour('selfpromo'), 'manual-skip');
assert.strictEqual(VT.settings.behaviour('filler'), 'ignore');

// the highlight is offered at the start, the ignored category is dropped
var p = player(1);
p.sb.setSegments(SEGMENTS);
assert.strictEqual(p.sb.segments.length, 3);
assert.deepStrictEqual(p.highlights, ['poi_highlight']);
p.sb.highlightShowEnd = Date.now() - 1;      // 3.8 s went by
p.t = 5; p.sb.update();
assert.deepStrictEqual(p.highlights, ['poi_highlight', null]);   // hidden after 3.8 s

// sponsor: skipped automatically, once
p.t = 8.05; p.sb.update();
assert.deepStrictEqual(p.seeks, [14]);
assert.deepStrictEqual(p.viewed, ['a']);
assert.strictEqual(p.skipped[0][0], 'sponsor');
p.t = 9; p.sb.update();                       // back inside it: skip-once does not skip again
assert.deepStrictEqual(p.seeks, [14]);
assert.strictEqual(p.buttons[p.buttons.length - 1], 'sponsor');   // the button is offered instead

// selfpromo: a button, then the skip by hand
p.t = 31; p.sb.update();
assert.strictEqual(p.buttons[p.buttons.length - 1], 'selfpromo');
assert.ok(p.sb.skipCurrent());
assert.strictEqual(p.t, 36);
assert.strictEqual(p.buttons[p.buttons.length - 1], null);

// no button in a segment's last 0.8 s
p.sb.reset(); p.buttons.length = 0;
p.sb.setSegments(SEGMENTS);
p.t = 35.5; p.sb.update();
assert.strictEqual(p.buttons.indexOf('selfpromo'), -1);

// undo: back to the start, and left alone ("Saltar todo" mode: the sponsor is always skipped)
var q = player(7);
VT.settings.set('sbMode', 'auto');
assert.strictEqual(VT.settings.behaviour('sponsor'), 'skip');
assert.strictEqual(VT.settings.behaviour('filler'), 'seekbar-only');
q.sb.setSegments(SEGMENTS);
q.t = 8.2; q.sb.update();
assert.strictEqual(q.t, 14);
assert.ok(q.sb.undo());
assert.strictEqual(q.t, 8);
q.sb.update(); q.t = 8.5; q.sb.update();
assert.strictEqual(q.t, 8.5);                 // not skipped again
VT.settings.set('sbMode', 'button');
assert.strictEqual(VT.settings.behaviour('sponsor'), 'manual-skip');
VT.settings.set('sbMode', 'recommended');

// switched off
VT.settings.set('sbEnabled', false);
var s = player(8.5);
s.sb.setSegments(SEGMENTS);
s.sb.update();
assert.deepStrictEqual(s.seeks, []);

console.log('sponsorblock: todo bien');
