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

const UNIT = { EA: 'EACH', CA: 'CAN', BG: 'BAG', KT: 'KIT', PK: 'PACK', CT: 'CARTON', RO: 'ROLL', BO: 'BOTTLE', CS: 'CASE', BX: 'BOX', DR: 'DRUM', GLL: 'GAL', QT: 'QT', ST: 'SHEET', AS: 'ASSY', PR: 'PAIR', SET: 'SET', BC: 'BOX' };
// heading a line is grouped under on the invoice (like a paint invoice's Paint / Clearcoat / Supplies)
export function billGroup(name) {
  const n = String(name || '').toLowerCase();
  if (/seam seal|sealer tip|sealer tape|drip-chek|strip calk/.test(n)) return 'Seam sealers';
  if (/weld-thru|cavity wax|undercoat|rocker|body schutz|rubberized|corrosion|anti-corrosion/.test(n)) return 'Corrosion protection';
  if (/foam|nvh|dampen|sound dead|flutter/.test(n)) return 'Foams and NVH';
  if (/adhesive|bonding|nozzle|mixing|primer|promoter|urethane/.test(n)) return 'Adhesives';
  return 'Other materials';
}
const GROUPS = ['Adhesives', 'Seam sealers', 'Corrosion protection', 'Foams and NVH', 'Other materials'];

/**
 * Laid out like the Paint Masters customer invoice (Dec 14, 2026): shop name and address top left, title top right,
 * Bill To / Vehicle blocks, a ruled header row, a ruled item table grouped under headings, totals bottom right.
 * No logo: Paint Masters shows only as "Supplier", the way shops' paint invoices already show it.
 * inv: { shop, head:[lines], number, date, insurer, claim, adjuster, owner, vehicle, ro, vin, repair,
 *        rows:[{part, name, reason, qty, uom, price}], subtotal, taxPct, tax, total, photos:[{label, bytes}] }
 */
export function billPdf(inv) {
  const PW = 612, PH = 792, M = 36, INK = '0 0 0', MUT = '0.3 0.3 0.3', GRID = '0.35 0.35 0.35', FILL = '0.93 0.93 0.93';
  const pages = []; let ops = [];
  const T = (x, yy, size, txt, bold, rgb) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb || INK} rg ${(+x).toFixed(1)} ${(+yy).toFixed(1)} Td (${esc(txt)}) Tj ET`);
  const TR = (xr, yy, size, txt, bold, rgb) => T(xr - W(txt, size, bold), yy, size, txt, bold, rgb);
  const TC = (x1, x2, yy, size, txt, bold) => T((x1 + x2) / 2 - W(txt, size, bold) / 2, yy, size, txt, bold);
  const R = (x, yy, w, h, rgb) => ops.push(`${rgb} rg ${(+x).toFixed(1)} ${(+yy).toFixed(1)} ${(+w).toFixed(1)} ${(+h).toFixed(1)} re f`);
  const BOX = (x, yy, w, h) => ops.push(`${GRID} RG 0.7 w ${(+x).toFixed(1)} ${(+yy).toFixed(1)} ${(+w).toFixed(1)} ${(+h).toFixed(1)} re S`);
  const VL = (x, y1, y2) => ops.push(`${GRID} RG 0.7 w ${(+x).toFixed(1)} ${(+y1).toFixed(1)} m ${(+x).toFixed(1)} ${(+y2).toFixed(1)} l S`);
  const flush = () => { pages.push({ ops: ops.join('\n'), img: null }); ops = []; };
  const fit = (s, size, max, bold) => wrap(s, size, max, bold, 1)[0] || '';

  // ---- page header (every page, like the Comcept invoice) ----
  const header = (first) => {
    T(M, PH - 46, 15, fit(inv.shop, 15, 330, true), true);
    let hy = PH - 62; for (const l of (inv.head || []).slice(0, 4)) { T(M, hy, 10, fit(l, 10, 330)); hy -= 12.5; }
    TR(PW - M, PH - 50, 20, 'MATERIALS INVOICE', true);
    TR(PW - M, PH - 66, 9, 'Materials not included in the repair estimate', false, MUT);
    let y = PH - 128;
    if (first) {
      // Bill To (insurer) and Vehicle (customer)
      const c1 = M + 24, c2 = 330;
      T(c1, y, 12, 'Bill To:', true); T(c2, y, 12, 'Customer / Vehicle:', true);
      const L1 = [inv.insurer || 'Insurance company', inv.claim ? 'Claim # ' + inv.claim : '', inv.adjuster ? 'Adjuster: ' + inv.adjuster : ''].filter(Boolean);
      const L2 = [inv.owner, inv.vehicle, inv.vin ? 'VIN ' + inv.vin : ''].filter(Boolean);
      let a = y - 17, b = y - 17;
      L1.forEach((l) => { T(c1, a, 10, fit(l, 10, c2 - c1 - 20)); a -= 13; });
      L2.forEach((l) => { T(c2, b, 10, fit(l, 10, PW - M - c2)); b -= 13; });
      y = Math.min(a, b) - 16;
    } else y += 34;
    // ruled header row
    const cols = [['Invoice Number', inv.number, 70], ['Invoice Date', inv.date, 72], ['RO Number', inv.ro, 76], ['Claim Number', inv.claim, 96], ['Repair', inv.repair, 0], ['Supplier', 'Paint Masters', 80]];
    const fixed = cols.reduce((a, c) => a + c[2], 0); cols[4][2] = PW - 2 * M - fixed;
    const h1 = 16, h2 = 18; let x = M;
    R(M, y - h1, PW - 2 * M, h1, FILL); BOX(M, y - h1 - h2, PW - 2 * M, h1 + h2);
    ops.push(`${GRID} RG 0.7 w ${M} ${(y - h1).toFixed(1)} m ${PW - M} ${(y - h1).toFixed(1)} l S`);
    cols.forEach((c, i) => { if (i) VL(x, y, y - h1 - h2); TC(x, x + c[2], y - 11.5, 8, c[0], true); TC(x, x + c[2], y - h1 - 12.5, 9, fit(c[1] || '', 9, c[2] - 6), false); x += c[2]; });
    return y - h1 - h2 - 12;
  };

  // ---- item table ----
  const IC = [{ k: 'part', t: 'Item Number', w: 66 }, { k: 'name', t: 'Item Description', w: 0 }, { k: 'qty', t: 'Qty', w: 30, r: 1 }, { k: 'uom', t: 'Unit', w: 46 }, { k: 'price', t: inv.priceHead || 'List Price', w: 60, r: 1 }, { k: 'amt', t: 'Total', w: 66, r: 1 }];
  IC[1].w = PW - 2 * M - IC.reduce((a, c) => a + c.w, 0);
  const XS = []; { let x = M; for (const c of IC) { XS.push(x); x += c.w; } XS.push(PW - M); }
  let top = 0, y = 0;
  const tableHead = () => {
    const h = 18; R(M, y - h, PW - 2 * M, h, FILL); BOX(M, y - h, PW - 2 * M, h);
    IC.forEach((c, i) => { if (i) VL(XS[i], y, y - h); TC(XS[i], XS[i + 1], y - 12.5, 8.5, c.t, true); });
    top = y; y -= h;
  };
  const closeTable = () => { if (top > y) { BOX(M, y, PW - 2 * M, top - y); for (let i = 1; i < IC.length; i++) VL(XS[i], top, y); } };
  const newPage = (first) => { if (!first) { closeTable(); flush(); } y = header(first); tableHead(); };
  newPage(true);
  const groups = {};
  for (const r of inv.rows || []) (groups[billGroup(r.name)] = groups[billGroup(r.name)] || []).push(r);
  const descW = IC[1].w - 10;
  for (const g of GROUPS) {
    const rows = groups[g]; if (!rows) continue;
    if (y - 46 < 70) newPage(false);
    T(XS[1] + 5, y - 13, 9.5, g, true); ops.push(`${GRID} RG 0.4 w ${M} ${(y - 18).toFixed(1)} m ${PW - M} ${(y - 18).toFixed(1)} l S`); y -= 18;
    for (const r of rows) {
      const nl = wrap(r.name, 9.5, descW, false, 2), rl = wrap(r.reason || '', 8.5, descW, false, 2);
      const h = 7 + nl.length * 11.5 + rl.length * 10.5 + 4;
      if (y - h < 70) { newPage(false); T(XS[1] + 5, y - 13, 9.5, g + ' (continued)', true); y -= 18; }
      const by = y - 13;
      T(XS[0] + 5, by, 9.5, fit(r.part, 9.5, IC[0].w - 8));
      let yy = by; for (const l of nl) { T(XS[1] + 5, yy, 9.5, l); yy -= 11.5; }
      for (const l of rl) { T(XS[1] + 5, yy, 8.5, l, false, MUT); yy -= 10.5; }
      TR(XS[3] - 5, by, 9.5, qty(r.qty)); T(XS[3] + 5, by, 9.5, UNIT[String(r.uom || '').toUpperCase()] || r.uom || 'EACH');
      TR(XS[5] - 5, by, 9.5, money(r.price).slice(1)); TR(XS[6] - 5, by, 9.5, money(r.amount != null ? r.amount : r.qty * r.price).slice(1));
      y -= h; ops.push(`0.8 0.8 0.8 RG 0.4 w ${M} ${y.toFixed(1)} m ${PW - M} ${y.toFixed(1)} l S`);
    }
  }
  closeTable();
  // ---- totals + note ----
  const note = wrap('These materials were used on this vehicle and are not included in the repair estimate. ' + (inv.marked ? '' : 'Prices are manufacturer list price. ') + 'Each line shows why it was needed. Repair procedure references are available on request.' + ((inv.photos || []).length ? ' Photos of the work follow this page.' : ''), 9, 300, false, 6);
  const need = 30 + Math.max(note.length * 12, 66);
  if (y - need < 50) { flush(); y = header(false) + 12; }
  y -= 22;
  const lx = PW - M - 200;
  const tot = [['Sub Total:', money(inv.subtotal).slice(1)]].concat(inv.tax > 0 ? [['Sales Tax (' + qty(inv.taxPct) + '%):', money(inv.tax).slice(1)]] : []);
  let ty = y; for (const [a, b] of tot) { TR(PW - M - 90, ty, 10, a, true); TR(PW - M - 4, ty, 10, b); ty -= 15; }
  TR(PW - M - 90, ty, 11, 'Invoice Total:', true); TR(PW - M - 4, ty, 11, money(inv.total), true); ty -= 15;
  TR(PW - M - 90, ty, 11, 'Balance Due:', true); TR(PW - M - 4, ty, 11, money(inv.total), true);
  let ny = y; for (const l of note) { T(M, ny, 9, l, false, MUT); ny -= 12; }
  flush();

  // ---- photo pages, two per page ----
  const ph = (inv.photos || []).map((p) => ({ ...p, info: jpegInfo(p.bytes) })).filter((p) => p.info && p.info.w > 0 && p.info.h > 0 && (p.info.n === 3 || p.info.n === 1));
  const imgs = [];
  for (let i = 0; i < ph.length; i += 2) {
    ops = [];
    T(M, PH - 46, 13, fit(inv.shop, 13, 330, true), true); TR(PW - M, PH - 46, 13, 'PHOTOS', true);
    T(M, PH - 62, 9.5, 'Invoice ' + inv.number + (inv.ro ? '  -  RO ' + inv.ro : '') + (inv.claim ? '  -  Claim ' + inv.claim : ''), false, MUT);
    const used = [];
    ph.slice(i, i + 2).forEach((p, k) => {
      const tp = PH - 88 - k * 335, maxW = PW - 2 * M, maxH = 295;
      const s = Math.min(maxW / p.info.w, maxH / p.info.h), w = p.info.w * s, h = p.info.h * s;
      T(M, tp, 10, p.label || 'Photo', true);
      imgs.push(p); used.push(imgs.length - 1);
      ops.push(`q ${w.toFixed(1)} 0 0 ${h.toFixed(1)} ${M} ${(tp - 8 - h).toFixed(1)} cm /P${imgs.length} Do Q`);
    });
    pages.push({ ops: ops.join('\n'), img: used });
  }
  // page numbers "1 of N", bottom right like the invoice
  pages.forEach((pg, i) => { ops = []; TR(PW - M, 26, 9, (i + 1) + ' of ' + pages.length); pg.ops += '\n' + ops.join('\n'); });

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
  const buf = new Uint8Array(total); let q = 0; for (const x of out) { buf.set(x, q); q += x.length; }
  return buf;
}
