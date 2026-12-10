/* The translations (app/i18n/*.js): every text the app passes to VT.t / VT.tn is in each dictionary, with the same
   {placeholders} and tags, and no dictionary keeps texts the app no longer has. Run: node tests/i18n.test.js
   With --missing <lang> it prints the texts a dictionary lacks, as JSON. */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var app = path.join(__dirname, '..', 'app');
var STR = "'(?:[^'\\\\]|\\\\.)*'";
var CALL = new RegExp('\\b(?:VT\\.)?(tn?)\\(\\s*(' + STR + '(?:\\s*\\+\\s*' + STR + ')*)(?:\\s*,\\s*(' + STR + '))?', 'g');

function unquote(lit) { return vm.runInNewContext(lit); }
function joined(expr) { return expr.match(new RegExp(STR, 'g')).map(unquote).join(''); }

function sources(dir) {
  var out = [];
  fs.readdirSync(dir).forEach(function (name) {
    var p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) out = out.concat(sources(p));
    else if (/\.js$/.test(name)) out.push(p);
  });
  return out;
}

var keys = {}, allCode = '';
sources(path.join(app, 'js')).forEach(function (file) {
  var code = fs.readFileSync(file, 'utf8');
  var m;
  CALL.lastIndex = 0;
  while ((m = CALL.exec(code))) {
    keys[joined(m[2])] = path.relative(app, file);
    if (m[1] === 'tn' && m[3]) keys[unquote(m[3])] = path.relative(app, file);
  }
  allCode += code;
});

function dictionary(lang) {
  var words = null;
  vm.runInNewContext(fs.readFileSync(path.join(app, 'i18n', lang + '.js'), 'utf8'),
    { window: { VT: { i18n: { add: function (d) { words = d; } } } } });
  return words;
}

function marks(text) {
  var vars = (text.match(/\{\w+\}/g) || []).sort().join(' ');
  var tags = (text.match(/<\/?\w+/g) || []).sort().join(' ');
  return vars + ' | ' + tags;
}

var langs = fs.readdirSync(path.join(app, 'i18n')).filter(function (f) { return /^[a-z]{2}\.js$/.test(f); })
  .map(function (f) { return f.slice(0, 2); });

if (process.argv[2] === '--missing') {
  var have = fs.existsSync(path.join(app, 'i18n', process.argv[3] + '.js')) ? dictionary(process.argv[3]) : {};
  console.log(JSON.stringify(Object.keys(keys).filter(function (k) { return !(k in have); }), null, 1));
  process.exit(0);
}

var problems = [];
var count = Object.keys(keys).length;
langs.forEach(function (lang) {
  var words = dictionary(lang);
  Object.keys(keys).forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(words, k)) problems.push(lang + ': falta "' + k + '" (' + keys[k] + ')');
    else if (marks(words[k]) !== marks(k)) problems.push(lang + ': "' + k + '" -> "' + words[k] + '" cambia {…} o <etiquetas>');
  });
  Object.keys(words).forEach(function (k) {
    // texts the app keeps as they are and translates where it shows them (the home topics, the player's modes)
    var quoted = "'" + k.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
    if (!keys[k] && allCode.indexOf(quoted) < 0) problems.push(lang + ': sobra "' + k + '"');
  });
});
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('i18n: ' + count + ' textos en ' + langs.join(', ') + ' — OK');
