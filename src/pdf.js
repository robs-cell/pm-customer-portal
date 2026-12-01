// Small hand-built PDF writer for order sheets (no libraries). Letter size, Helvetica, Paint Masters header.
import { LOGO_JPG, LOGO_W, LOGO_H, SWOOSH_JPG } from './assets.js';

const b64bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const latin = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/→/g, '->').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
const esc = (s) => latin(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
// rough Helvetica widths (per 1000 em) good enough for cutting long text
const W = (s, size, bold) => { let w = 0; for (const ch of latin(s)) w += /[A-Z0-9#]/.test(ch) ? 667 : /[mwMW]/.test(ch) ? 833 : /[ilj.,:;'| ]/.test(ch) ? 278 : 556; return (w * size * (bold ? 1.05 : 1)) / 1000; };
const fit = (s, size, max, bold) => { s = latin(s); if (W(s, size, bold) <= max) return s; while (s.length > 1 && W(s + '...', size, bold) > max) s = s.slice(0, -1); return s + '...'; };

/**
 * order: { title, number, rows:[{code, descr, uom, qty, bin}], info:[[label, value], ...], footer }
 */
export function orderPdf(order) {
  const PW = 612, PH = 792, M = 40;
  const rows = order.rows || [];
  const cols = [
    { k: 'n', t: '#', x: M, w: 26 },
    { k: 'code', t: 'Item code', x: M + 26, w: 130 },
    { k: 'descr', t: 'Description', x: M + 156, w: 236 },
    { k: 'bin', t: 'Bin', x: M + 392, w: 56 },
    { k: 'uom', t: 'UOM', x: M + 448, w: 40 },
    { k: 'qty', t: 'Qty', x: M + 488, w: 44, right: true },
  ];
  const pages = [];
  let ops = [], y = 0, pageNo = 0;
  const T = (x, yy, size, txt, bold, rgb) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb || '0.067 0.078 0.094'} rg ${x.toFixed(1)} ${yy.toFixed(1)} Td (${esc(txt)}) Tj ET`);
  const R = (x, yy, w, h, rgb) => ops.push(`${rgb} rg ${x} ${yy} ${w} ${h} re f`);
  const Lh = (x1, yy, x2, rgb, wd) => ops.push(`${rgb} RG ${wd || 0.6} w ${x1} ${yy} m ${x2} ${yy} l S`);
  const header = () => {
    // navy band, white logo, swoosh stripe
    R(0, PH - 96, PW, 96, '0.067 0.078 0.094');
    const lh = 66, lw = (LOGO_W / LOGO_H) * lh;
    ops.push(`q ${lw.toFixed(1)} 0 0 ${lh} ${M} ${PH - 84} cm /Im1 Do Q`);
    T(PW - M - W(order.title, 22, true), PH - 50, 22, order.title, true, '1 1 1');
    const sub = order.number || '';
    T(PW - M - W(sub, 11), PH - 70, 11, sub, false, '0.49 0.72 1');
    ops.push(`q ${PW} 0 0 10 0 ${PH - 106} cm /Im2 Do Q`);
    y = PH - 130;
  };
  const tableHead = () => {
    R(M, y - 6, PW - 2 * M, 20, '0.902 0.933 0.976');
    for (const c of cols) T(c.right ? c.x + c.w - W(c.t, 9, true) - 4 : c.x + 4, y, 9, c.t, true, '0.078 0.314 0.604');
    y -= 22;
  };
  const footer = () => {
    Lh(M, 40, PW - M, '0.85 0.886 0.933');
    T(M, 26, 8, order.footer || 'Paint Masters', false, '0.29 0.357 0.439');
    const p = 'Page ' + (pageNo);
    T(PW - M - W(p, 8), 26, 8, p, false, '0.29 0.357 0.439');
  };
  const newPage = (first) => {
    if (ops.length) { footer(); pages.push(ops.join('\n')); }
    ops = []; pageNo++;
    header();
    if (first) {
      // info block in two columns
      const info = order.info || [];
      const half = Math.ceil(info.length / 2);
      let yy = y;
      info.forEach(([label, val], i) => {
        const cx = i < half ? M : M + 270, cy = yy - (i % half) * 30;
        T(cx, cy, 8, String(label).toUpperCase(), true, '0.29 0.357 0.439');
        T(cx, cy - 13, 11, fit(val, 11, 255, true), true);
      });
      y = yy - half * 30 - 10;
    }
    tableHead();
  };
  newPage(true);
  rows.forEach((r, i) => {
    if (y < 70) newPage(false);
    if (i % 2 === 1) R(M, y - 6, PW - 2 * M, 20, '0.965 0.973 0.988');
    const v = { n: String(i + 1), code: r.code, descr: r.descr, bin: r.bin || '', uom: r.uom || '', qty: String(r.qty) };
    for (const c of cols) {
      const bold = c.k === 'qty' || c.k === 'code';
      const t = fit(v[c.k], 10, c.w - 8, bold);
      T(c.right ? c.x + c.w - W(t, 10, bold) - 4 : c.x + 4, y, 10, t, bold);
    }
    y -= 20;
  });
  if (y < 100) newPage(false);
  Lh(M, y + 10, PW - M, '0.067 0.078 0.094', 1);
  const tot = rows.length + ' line' + (rows.length === 1 ? '' : 's') + ' - total qty ' + rows.reduce((a, r) => a + (+r.qty || 0), 0);
  T(PW - M - W(tot, 10, true) - 4, y - 6, 10, tot, true);
  if (order.note) { T(M, y - 30, 8, 'NOTE', true, '0.29 0.357 0.439'); T(M, y - 44, 10, fit(order.note, 10, PW - 2 * M)); }
  footer(); pages.push(ops.join('\n'));

  // ---- assemble ----
  const enc = new TextEncoder();
  const logo = b64bytes(LOGO_JPG), sw = b64bytes(SWOOSH_JPG);
  const objs = []; // each: Uint8Array parts
  const add = (parts) => { objs.push(parts); return objs.length; };
  const s = (x) => enc.encode(x);
  const catalog = add(null), pagesObj = add(null);
  const f1 = add([s('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')]);
  const f2 = add([s('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')]);
  const im1 = add([s(`<< /Type /XObject /Subtype /Image /Width ${LOGO_W} /Height ${LOGO_H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.length} >>\nstream\n`), logo, s('\nendstream')]);
  const im2 = add([s(`<< /Type /XObject /Subtype /Image /Width 1224 /Height 32 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${sw.length} >>\nstream\n`), sw, s('\nendstream')]);
  const kids = [];
  for (const p of pages) {
    const body = Uint8Array.from(p, (c) => c.charCodeAt(0) & 255);
    const content = add([s(`<< /Length ${body.length} >>\nstream\n`), body, s('\nendstream')]);
    kids.push(add([s(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> /XObject << /Im1 ${im1} 0 R /Im2 ${im2} 0 R >> >> /Contents ${content} 0 R >>`)]));
  }
  objs[catalog - 1] = [s(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`)];
  objs[pagesObj - 1] = [s(`<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`)];
  const out = [s('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
  let off = out[0].length; const xref = [];
  objs.forEach((parts, i) => {
    xref.push(off);
    const head = s(`${i + 1} 0 obj\n`), tail = s('\nendobj\n');
    out.push(head, ...parts, tail);
    off += head.length + parts.reduce((a, p) => a + p.length, 0) + tail.length;
  });
  const xr = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${off}\n%%EOF\n`;
  out.push(s(xr));
  const total = out.reduce((a, p) => a + p.length, 0);
  const buf = new Uint8Array(total); let p = 0; for (const x of out) { buf.set(x, p); p += x.length; }
  return buf;
}
