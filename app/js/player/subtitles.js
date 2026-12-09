/* VidaaTube — subtitles drawn by the app (WebVTT), the same with Shaka or a plain video, large enough for a TV. */
(function () {
  'use strict';
  var VT = window.VT;

  function seconds(stamp) {
    var p = stamp.trim().split(':');
    var s = 0;
    for (var i = 0; i < p.length; i++) s = s * 60 + parseFloat(p[i].replace(',', '.'));
    return s;
  }

  function parse(text) {
    var cues = [];
    var blocks = text.replace(/\r/g, '').split(/\n\n+/);
    for (var i = 0; i < blocks.length; i++) {
      var lines = blocks[i].split('\n');
      for (var j = 0; j < lines.length; j++) {
        var m = /^\s*([\d:.,]+)\s+-->\s+([\d:.,]+)/.exec(lines[j]);
        if (!m) continue;
        var body = lines.slice(j + 1).join('\n')
          .replace(/<[^>]+>/g, '')           // voice and style tags
          .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
          .trim();
        if (body) cues.push({ start: seconds(m[1]), end: seconds(m[2]), text: body });
        break;
      }
    }
    cues.sort(function (a, b) { return a.start - b.start; });
    return cues;
  }

  function Subtitles(box) {
    this.box = box;
    this.cues = [];
    this.shown = '';
  }

  Subtitles.prototype.load = function (url) {
    var self = this;
    return VT.u.http('GET', url, { json: false, timeout: 15000 }).then(function (text) {
      self.cues = parse(text);
      self.shown = null;
      return self.cues.length;
    });
  };

  Subtitles.prototype.clear = function () {
    this.cues = [];
    this.render(-1);
  };

  Subtitles.prototype.render = function (t) {
    var lines = [];
    for (var i = 0; i < this.cues.length; i++) {
      var c = this.cues[i];
      if (c.start > t) break;
      if (t < c.end) lines.push(c.text);
    }
    var text = lines.join('\n');
    if (text === this.shown) return;
    this.shown = text;
    VT.u.empty(this.box);
    if (text) this.box.appendChild(VT.u.el('span', { text: text }));
  };

  Subtitles.parse = parse;
  VT.Subtitles = Subtitles;
})();
