/* Cabinet picture (Rob, Dec 11, 2026; from the Boulware cabinet concept): draws a cabinet's top, left door, center
   and right door from its bin codes, rows top to bottom, spots left to right. Shared in the employee app (Cabinet manager)
   and the Customer Portal (same file in both repos). Plain ES5, no dependencies.
   cabPicture(bins, opts) -> HTML.  bins: [{bin, code, item, unit, par, oh, on}]   opts: {id, tap: 'fnName'} */
(function () {
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NAMES = { T: 'Top', L: 'Left door', C: 'Center', R: 'Right door', F: 'Floor' };
  /* L-1-1, C-6-1a, 1-L1-1, 4-C4-2, 1-T1-1 (doors);  1-3-2, SH-T1-1 (open shelves) */
  function parse(code) {
    var s = String(code || '').trim().toUpperCase(), m;
    if ((m = s.match(/^(?:[A-Z0-9]+-)?([TLCRF])-?(\d+)-(\d+)([A-D]?)$/))) return { s: m[1], r: +m[2], p: +m[3], l: m[4] };
    if ((m = s.match(/^(?:SH|\d+)-(T?)(\d+)-(\d+)([A-D]?)$/))) return { s: m[1] ? 'T' : 'C', r: +m[2], p: +m[3], l: m[4] };
    return null;
  }
  function state(b) {
    if (b.on > 0) return 'on';
    if (b.oh == null || b.oh === '') return 'unk';
    if (b.par != null && b.par !== '' && +b.oh < +b.par) return 'low';
    return 'ok';
  }
  window.CABPIC = window.CABPIC || {};
  window.cabPicture = function (bins, opts) {
    opts = opts || {}; var id = opts.id || ('cp' + Math.random().toString(36).slice(2, 8));
    var secs = {}, other = [];
    (bins || []).forEach(function (b, i) {
      var q = parse(b.bin); if (!q) { other.push(b); return; }
      var S = secs[q.s] = secs[q.s] || {}; var R = S[q.r] = S[q.r] || {}; (R[q.p] = R[q.p] || []).push(b);
    });
    window.CABPIC[id] = bins || [];
    var idx = function (b) { return (bins || []).indexOf(b); };
    var tile = function (L) {
      return '<div class="cpk-spot' + (L.length > 1 ? ' cpk-shared' : '') + '">' + L.map(function (b) {
        var st = state(b);
        return '<button type="button" class="cpk-bin cpk-' + st + '" onclick="' + esc(opts.tap || 'cabPicTap') + '(\'' + id + '\',' + idx(b) + ')" aria-label="' + esc(b.bin + ': ' + (b.code || 'empty') + ' ' + (b.item || '')) + '">' +
          '<b>' + esc(b.code || '—') + '</b><span>' + esc(b.item || '') + '</span><i>' + esc(b.bin) + (b.par != null && b.par !== '' ? ' · par ' + esc(b.par) : '') + (b.oh != null && b.oh !== '' ? ' · has ' + esc(b.oh) : '') + '</i></button>';
      }).join('') + '</div>';
    };
    var section = function (k) {
      var S = secs[k]; if (!S) return '';
      var rows = Object.keys(S).map(Number).sort(function (a, b) { return a - b; });
      var top = rows[rows.length - 1], h = '';
      for (var r = 1; r <= top; r++) {
        var R = S[r] || {}, ps = Object.keys(R).map(Number), mx = ps.length ? Math.max.apply(null, ps) : 0, cells = '';
        for (var p = 1; p <= mx; p++) cells += R[p] ? tile(R[p]) : '<div class="cpk-spot cpk-empty" aria-label="Empty spot"><i>' + k + '-' + r + '-' + p + '</i></div>';
        h += '<div class="cpk-row"><span class="cpk-rn">' + r + '</span>' + (cells || '<div class="cpk-spot cpk-empty"><i>empty shelf</i></div>') + '</div>';
      }
      return '<div class="cpk-sec cpk-' + k + '"><div class="cpk-h">' + NAMES[k] + '</div>' + h + '</div>';
    };
    var has = function (k) { return !!secs[k]; };
    var body = (has('T') ? '<div class="cpk-top">' + section('T') + '</div>' : '') +
      '<div class="cpk-front">' + section('L') + (has('C') ? section('C') : '') + section('R') + '</div>' + (has('F') ? section('F') : '');
    var legend = '<div class="cpk-leg"><span><i class="cpk-ok"></i>Stocked</span><span><i class="cpk-low"></i>Below par</span><span><i class="cpk-on"></i>On order</span><span><i class="cpk-unk"></i>Not counted</span></div>';
    return '<div class="cpk" id="' + id + '">' + (Object.keys(secs).length ? '<div class="cpk-scroll">' + body + '</div>' + legend : '<p class="cpk-note">These bins have no door / shelf codes yet, so there is no picture to draw.</p>') +
      (other.length ? '<div class="cpk-other"><div class="cpk-h">Other spots</div><div class="cpk-row">' + other.map(function (b) { return tile([b]); }).join('') + '</div></div>' : '') + '</div>';
  };
  window.cabPicBin = function (id, i) { return (window.CABPIC[id] || [])[i]; };
  window.CABPIC_CSS = '.cpk{--cpk-line:#C9D4E2;--cpk-ink:#13161B;--cpk-mut:#51657F;--cpk-panel:#EEF3F9}' +
    '.cpk-scroll{overflow-x:auto;padding-bottom:4px}.cpk-top,.cpk-front{min-width:100%;width:max-content}.cpk-front{display:flex;gap:10px;align-items:flex-start}.cpk-front>.cpk-sec{flex:1 1 auto}.cpk-front>.cpk-C{flex-grow:2}.cpk-top{margin-bottom:10px}' +
    '.cpk-sec{border:2px solid #0B2545;border-radius:10px;padding:8px;background:#fff;display:flex;flex-direction:column;gap:6px}.cpk-L,.cpk-R{background:#F7F9FC}' +
    '.cpk-h{font:700 11px/1.2 Poppins,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#0B2545;margin-bottom:2px}' +
    '.cpk-row{display:flex;gap:6px;align-items:stretch;border-bottom:3px solid var(--cpk-line);padding-bottom:6px}.cpk-row:last-child{border-bottom:0;padding-bottom:0}' +
    '.cpk-rn{flex:0 0 14px;font:700 11px Poppins,system-ui,sans-serif;color:var(--cpk-mut);align-self:center;text-align:center}' +
    '.cpk-spot{flex:1 1 auto;min-width:min-content;display:flex;gap:3px}.cpk-shared .cpk-bin{flex:1 1 0}' +
    '.cpk-bin{flex:1 1 0;min-width:86px;max-width:220px;min-height:54px;border:1px solid var(--cpk-line);border-radius:7px;background:#fff;color:var(--cpk-ink);text-align:left;padding:5px 6px;display:flex;flex-direction:column;gap:1px;cursor:pointer;font:inherit}' +
    '.cpk-bin:hover,.cpk-bin:focus-visible{border-color:#1E7FE0;outline:2px solid #1E7FE0;outline-offset:0}' +
    '.cpk-bin b{font:700 12px/1.2 Poppins,system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cpk-bin span{font-size:11px;line-height:1.25;color:var(--cpk-mut);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.cpk-bin i{font-style:normal;font-size:10px;color:var(--cpk-mut);margin-top:auto}' +
    '.cpk-bin.cpk-low{background:#FDECEC;border-color:#C62828}.cpk-bin.cpk-on{background:#E8F2FD;border-color:#1E7FE0}.cpk-bin.cpk-unk{background:#F4F5F7}' +
    '.cpk-empty{min-width:86px;min-height:54px;border:1px dashed var(--cpk-line);border-radius:7px;align-items:center;justify-content:center}.cpk-empty i{font-style:normal;font-size:10px;color:#8A98AB}' +
    '.cpk-leg{display:flex;flex-wrap:wrap;gap:12px;margin-top:8px;font-size:12px;color:var(--cpk-mut)}.cpk-leg span{display:flex;align-items:center;gap:5px}.cpk-leg i{width:12px;height:12px;border-radius:3px;border:1px solid var(--cpk-line);background:#fff;display:inline-block}' +
    '.cpk-leg i.cpk-low{background:#FDECEC;border-color:#C62828}.cpk-leg i.cpk-on{background:#E8F2FD;border-color:#1E7FE0}.cpk-leg i.cpk-unk{background:#F4F5F7}' +
    '.cpk-other{margin-top:10px}.cpk-other .cpk-row{flex-wrap:wrap}.cpk-other .cpk-spot{flex:0 0 150px}.cpk-note{color:var(--cpk-mut);font-size:13px;margin:0}';
  if (!document.getElementById('cpk-css')) { var st = document.createElement('style'); st.id = 'cpk-css'; st.textContent = window.CABPIC_CSS; (document.head || document.documentElement).appendChild(st); }
})();
