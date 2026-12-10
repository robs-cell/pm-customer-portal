// Billables invoice PDF (Dec 10, 2026). Hand-built like pdf.js, but on the SHOP's letterhead (text), not the Paint Masters header.
// Page 1+: the invoice. After that: job photos (JPEG), two to a page.

const latin = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[™®©]/g, '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
const esc = (s) => latin(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
// real Helvetica / Helvetica-Bold widths for characters 32 to 126, so right-aligned money lines up
const WN = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const WB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const W = (s, size, bold) => { let w = 0; const t = bold ? WB : WN; for (const ch of latin(s)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? t[c - 32] : 556; } return (w * size) / 1000; };
const wrap = (s, size, max, bold, maxLines) => {
  const words = latin(s).split(/\s+/).filter(Boolean), out = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (W(t, size, bold) <= max || !line) line = t; else { out.push(line); line = w; } }
  if (line) out.push(line);
  if (maxLines && out.length > maxLines) { out.length = maxLines; let l = out[maxLines - 1]; while (l.length > 1 && W(l + '...', size, bold) > max) l = l.slice(0, -1); out[maxLines - 1] = l + '...'; }
  return out;
};
const money = (n) => '$' + (Math.round((+n || 0) * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const qty = (n) => String(Math.round((+n || 0) * 100) / 100);

// width, height and channel count from a JPEG's frame header
export function jpegInfo(b) {
  if (!b || b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xFF) { i++; continue; }
    if ((m >= 0xD0 && m <= 0xD9) || m === 0x01) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], n: b[i + 9] };
    i += 2 + len;
  }
  return null;
}

/**
 * inv: { shop, head:[lines], number, date, insurer, claim, adjuster, vehicle, ro, vin, repair,
 *        rows:[{part, name, reason, qty, price}], subtotal, taxPct, tax, total, photos:[{label, bytes}] }
 */
export function billPdf(inv) {
  const PW = 612, PH = 792, M = 48, INK = '0.067 0.078 0.094', MUT = '0.29 0.357 0.439', BLUE = '0.102 0.435 0.82', BG = '0.953 0.965 0.98', LINE = '0.851 0.886 0.933';
  const pages = []; let ops = [], y = 0, pageNo = 0;
  const T = (x, yy, size, txt, bold, rgb) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb || INK} rg ${x.toFixed(1)} ${yy.toFixed(1)} Td (${esc(txt)}) Tj ET`);
  const TR = (xr, yy, size, txt, bold, rgb) => T(xr - W(txt, size, bold), yy, size, txt, bold, rgb);
  const R = (x, yy, w, h, rgb) => ops.push(`${rgb} rg ${x} ${yy.toFixed(1)} ${w} ${h} re f`);
  const Lh = (x1, yy, x2, rgb, wd) => ops.push(`${rgb} RG ${wd || 0.6} w ${x1} ${yy.toFixed(1)} m ${x2} ${yy.toFixed(1)} l S`);
  const footer = () => { Lh(M, 44, PW - M, LINE); T(M, 30, 8, 'Page ' + pageNo, false, MUT); TR(PW - M, 30, 8, 'Prepared with Paint Masters - Refinish Made Easy', false, MUT); };
  const flush = () => { if (ops.length) { footer(); pages.push({ ops: ops.join('\n'), img: null }); } ops = []; };
  const cols = { part: M, name: M + 62, qty: 424, price: 490, amt: PW - M };
  const tableHead = () => {
    Lh(M, y - 6, PW - M, INK, 1.2);
    T(cols.part, y, 8, 'PART #', true, MUT); T(cols.name, y, 8, 'MATERIAL AND REASON', true, MUT);
    TR(cols.qty, y, 8, 'QTY', true, MUT); TR(cols.price, y, 8, 'LIST', true, MUT); TR(cols.amt, y, 8, 'AMOUNT', true, MUT);
    y -= 22;
  };
  const newPage = (first, bare) => {
    flush(); pageNo++;
    if (first) {
      // shop letterhead (left) and the title (right)
      T(M, PH - 62, 20, wrap(inv.shop, 20, 300, true, 1)[0] || '', true);
      let hy = PH - 78; for (const l of (inv.head || []).slice(0, 4)) { T(M, hy, 10, wrap(l, 10, 300, false, 1)[0] || '', false, MUT); hy -= 13; }
      TR(PW - M, PH - 58, 16, 'MATERIALS INVOICE', true);
      TR(PW - M, PH - 74, 10, 'Not-included materials', false, MUT);
      TR(PW - M, PH - 87, 10, 'Invoice ' + inv.number + '  -  ' + inv.date, false, MUT);
      y = Math.min(hy, PH - 100) - 4;
      R(M, y, PW - 2 * M, 3, BLUE); y -= 16;
      // bill to / vehicle
      const bw = (PW - 2 * M - 16) / 2, bh = 74;
      R(M, y - bh, bw, bh, BG); R(M + bw + 16, y - bh, bw, bh, BG);
      const box = (x, label, lines) => { T(x + 12, y - 16, 8, label, true, MUT); let yy = y - 31; lines.filter(Boolean).slice(0, 3).forEach((l, i) => { T(x + 12, yy, 10.5, wrap(l, 10.5, bw - 24, i === 0, 1)[0] || '', i === 0); yy -= 15; }); };
      box(M, 'BILL TO', [inv.insurer || 'Insurance company', inv.claim ? 'Claim ' + inv.claim : '', inv.adjuster ? 'Adjuster: ' + inv.adjuster : '']);
      box(M + bw + 16, 'VEHICLE', [[inv.vehicle, inv.ro ? 'RO ' + inv.ro : ''].filter(Boolean).join('  -  '), inv.vin ? 'VIN ' + inv.vin : '', inv.repair ? 'Repair: ' + inv.repair : '']);
      y -= bh + 26;
    } else {
      T(M, PH - 56, 11, inv.shop + '  -  Invoice ' + inv.number + (inv.ro ? '  -  RO ' + inv.ro : ''), true); y = PH - 84;
    }
    if (!bare) tableHead();
  };
  newPage(true);
  const nameW = cols.qty - 44 - cols.name;
  for (const r of inv.rows || []) {
    const nl = wrap(r.name, 10, nameW, true, 2), rl = wrap(r.reason || '', 9, nameW, false, 2);
    const h = nl.length * 13 + rl.length * 12 + 8;
    if (y - h < 70) newPage(false);
    T(cols.part, y, 10, r.part, true);
    let yy = y; for (const l of nl) { T(cols.name, yy, 10, l, true); yy -= 13; }
    for (const l of rl) { T(cols.name, yy, 9, l, false, MUT); yy -= 12; }
    TR(cols.qty, y, 10, qty(r.qty)); TR(cols.price, y, 10, money(r.price)); TR(cols.amt, y, 10, money(r.qty * r.price), true);
    y -= h; Lh(M, y + 8, PW - M, LINE); y -= 6;
  }
  // totals
  const tl = inv.tax > 0 ? 3 : 2;
  if (y - (tl * 18 + 40) < 60) newPage(false, true);
  y -= 8;
  const tx = PW - M - 230;
  T(tx, y, 10.5, 'Subtotal', false, MUT); TR(PW - M, y, 10.5, money(inv.subtotal), false, MUT); y -= 17;
  if (inv.tax > 0) { T(tx, y, 10.5, 'Tax (' + qty(inv.taxPct) + '%)', false, MUT); TR(PW - M, y, 10.5, money(inv.tax), false, MUT); y -= 17; }
  Lh(tx, y + 6, PW - M, INK, 1.2); y -= 12;
  T(tx, y, 14, 'Total due', true); TR(PW - M, y, 14, money(inv.total), true); y -= 30;
  // note
  const note = wrap('These materials were used on this vehicle and are not included in the repair estimate. Prices are manufacturer list price. Each line shows why it was needed. Repair procedure references are available from the shop on request.' + ((inv.photos || []).length ? ' Photos of the work follow this page.' : ''), 9.5, PW - 2 * M - 28, false, 5);
  const nh = note.length * 13 + 18;
  if (y - nh < 60) newPage(false, true);
  R(M, y - nh + 10, PW - 2 * M, nh, BG);
  let ny = y - 6; for (const l of note) { T(M + 14, ny, 9.5, l, false, '0.231 0.271 0.322'); ny -= 13; }
  flush();

  // photo pages, two per page
  const ph = (inv.photos || []).map((p) => ({ ...p, info: jpegInfo(p.bytes) })).filter((p) => p.info && p.info.w > 0 && p.info.h > 0 && (p.info.n === 3 || p.info.n === 1));
  const imgs = [];
  for (let i = 0; i < ph.length; i += 2) {
    ops = []; pageNo++;
    T(M, PH - 56, 11, inv.shop + '  -  Invoice ' + inv.number + (inv.ro ? '  -  RO ' + inv.ro : '') + '  -  Photos', true);
    const used = [];
    ph.slice(i, i + 2).forEach((p, k) => {
      const top = PH - 80 - k * 330, maxW = PW - 2 * M, maxH = 290;
      const s = Math.min(maxW / p.info.w, maxH / p.info.h), w = p.info.w * s, h = p.info.h * s;
      T(M, top, 10, p.label || 'Photo', true, MUT);
      const name = 'P' + (imgs.length + 1); imgs.push(p); used.push(imgs.length - 1);
      ops.push(`q ${w.toFixed(1)} 0 0 ${h.toFixed(1)} ${M} ${(top - 10 - h).toFixed(1)} cm /${name} Do Q`);
    });
    footer(); pages.push({ ops: ops.join('\n'), img: used });
  }

  // ---- assemble ----
  const enc = new TextEncoder(), s = (x) => enc.encode(x);
  const objs = []; const add = (parts) => { objs.push(parts); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const f1 = add([s('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')]);
  const f2 = add([s('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')]);
  const imObj = imgs.map((p) => add([s(`<< /Type /XObject /Subtype /Image /Width ${p.info.w} /Height ${p.info.h} /ColorSpace /${p.info.n === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`), p.bytes, s('\nendstream')]));
  const kids = [];
  for (const p of pages) {
    const body = Uint8Array.from(p.ops, (c) => c.charCodeAt(0) & 255);
    const content = add([s(`<< /Length ${body.length} >>\nstream\n`), body, s('\nendstream')]);
    const xo = p.img && p.img.length ? ` /XObject << ${p.img.map((k) => `/P${k + 1} ${imObj[k]} 0 R`).join(' ')} >>` : '';
    kids.push(add([s(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xo} >> /Contents ${content} 0 R >>`)]));
  }
  objs[catalog - 1] = [s(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`)];
  objs[pagesObj - 1] = [s(`<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`)];
  const out = [s('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
  let off = out[0].length; const xref = [];
  objs.forEach((parts, i) => { xref.push(off); const head = s(`${i + 1} 0 obj\n`), tail = s('\nendobj\n'); out.push(head, ...parts, tail); off += head.length + parts.reduce((a, p) => a + p.length, 0) + tail.length; });
  out.push(s(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${off}\n%%EOF\n`));
  const total = out.reduce((a, p) => a + p.length, 0);
  const buf = new Uint8Array(total); let p = 0; for (const x of out) { buf.set(x, p); p += x.length; }
  return buf;
}
