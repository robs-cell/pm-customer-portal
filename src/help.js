// Customer Portal, Dec 8 2026: Report a problem, Ask my salesman, Backorders and the printable welcome sheet.
// The browser side is public/portal-help.js. No prices anywhere.
//
// Requests (problems and salesman questions) are saved in cp_requests and also written as a task into the employee
// app's task list (same database, docs col 'tasks'), so Paint Masters works them where it works everything else.
// The shop sees Open / Being handled / Done and the latest note, read back from that task.
//
// Backorders come from the newest "Backorder Checklist" email (Agent 10a, sent from pmreports@). A shop sees only the
// lines whose customer name matches one of its "Backorder names" in /admin.

const AM = 'https://api.agentmail.to/v0', FROM_INBOX = 'pmrequests@agentmail.to', REPORTS_INBOX = 'pmreports@agentmail.to';
const PORTAL_URL = 'https://portal.refinishmadeeasy.com', APP_TASKS_URL = 'https://team.refinishmadeeasy.com/#tasks';

export const HELP_DDL = [
  `CREATE TABLE IF NOT EXISTS cp_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, kind TEXT, topic TEXT, text TEXT, order_ref TEXT, photo TEXT, by_name TEXT, user_id TEXT, at TEXT, task_id TEXT, sent_to TEXT, emailed TEXT)`,
];
export const HELP_ALTERS = [
  // how this shop is written on the Backorder Checklist (commas between names), and who its salesman is (employee app person id)
  'ALTER TABLE cp_shops ADD COLUMN bo_names TEXT',
  'ALTER TABLE cp_shops ADD COLUMN salesman TEXT',
];

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const now = () => new Date().toISOString();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const shopLabel = (s) => (s.shop_name || s.name || '') + (s.dept ? ' - ' + s.dept : '');
const fmtWhen = (iso) => { try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return iso; } };
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
}
async function sk(env) { const r = await env.DB.prepare("SELECT v FROM cp_meta WHERE k='sk'").first(); return r ? r.v : ''; }

const PROBLEM_TOPICS = ['Missing item', 'Damaged', 'Wrong item', 'Other'];
const ASK_TOPICS = ['Product question', 'Quote', 'Visit', 'Other'];

// ---------- employee app side (shared database) ----------
async function roster(env) {
  try { const r = await env.DB.prepare("SELECT data FROM docs WHERE col='config' AND id='roster' AND del=0").first(); return r ? (JSON.parse(r.data).people || []) : []; } catch (e) { return []; }
}
export async function salesPeople(env) {
  return (await roster(env)).filter((p) => p && p.id && p.name && /sales|owner|operations/i.test(p.role || '')).map((p) => ({ id: p.id, name: p.name, role: p.role || '', hasEmail: !!p.email })).sort((a, b) => a.name.localeCompare(b.name));
}
// The shop's salesman: the one picked in /admin, else the salesman on the shop's cabinets in the employee app.
async function salesmanFor(env, u) {
  const people = await roster(env);
  if (u.salesman) { const p = people.find((x) => x.id === u.salesman); if (p) return p; }
  if (u.cab_shop) {
    try {
      const rows = (await env.DB.prepare("SELECT data FROM docs WHERE col='cabinets' AND del=0").all()).results || [];
      const want = norm(u.cab_shop);
      for (const r of rows) { let c; try { c = JSON.parse(r.data); } catch (e) { continue; } if (norm(c.shop) !== want || !c.salesman) continue;
        const first = norm(String(c.salesman).split('+')[0]);
        const p = people.find((x) => norm(x.name) === first) || people.find((x) => first && norm(x.name).split(' ').pop() === first.split(' ').pop() && norm(x.name)[0] === first[0]);
        if (p) return p; }
    } catch (e) {}
  }
  return null;
}
async function putTask(env, id, obj) {
  const m = await env.DB.prepare('SELECT MAX(upd) m FROM docs').first();
  const upd = Math.max(Date.now(), ((m && m.m) || 0) + 1);
  await env.DB.prepare('INSERT INTO docs(col,id,data,upd,del) VALUES(?,?,?,?,0) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data,upd=excluded.upd,del=0').bind('tasks', id, JSON.stringify(obj), upd).run();
}
async function taskOf(env, id) {
  if (!id) return null;
  try { const r = await env.DB.prepare("SELECT data, del FROM docs WHERE col='tasks' AND id=?").bind(id).first(); if (!r) return null; const t = JSON.parse(r.data); if (r.del) t._gone = true; return t; } catch (e) { return null; }
}
function statusOf(t) {
  if (!t) return { status: 'Open', note: '', by: '' };
  const cm = (t.cm || []).filter((c) => c && c.text).sort((a, b) => (a.at || 0) - (b.at || 0));
  const last = cm[cm.length - 1];
  const status = t.status === 'done' || t._gone ? 'Done' : (t.status === 'progress' || t.assigneeClaimedAt || cm.length || (t._unassigned && t.assignee)) ? 'Being handled' : 'Open';
  return { status, note: last ? String(last.text).slice(0, 500) : '', note_at: last ? new Date(last.at).toISOString() : '', done_at: t.doneAt ? new Date(t.doneAt).toISOString() : '' };
}

async function sendMail(env, to, subject, text, html, photo) {
  if (!to.length) return 'No email address to send to';
  if (!env.AGENTMAIL_KEY) return 'Email is not set up yet (AGENTMAIL_KEY)';
  const body = { to, subject, text, html };
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(photo || '');
  if (m) body.attachments = [{ filename: 'photo.' + (m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg'), content_type: m[1], content: m[2], content_disposition: 'attachment' }];
  const r = await fetch((env.AM_BASE || AM) + '/inboxes/' + encodeURIComponent(FROM_INBOX) + '/messages/send', { method: 'POST', headers: { authorization: 'Bearer ' + env.AGENTMAIL_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.ok ? '' : 'Email failed: ' + r.status + ' ' + (await r.text()).slice(0, 160);
}

async function photoLink(env, id) { return PORTAL_URL + '/rp/' + id + '-' + (await hmac(await sk(env), 'rp.' + id)).slice(0, 24); }
// public but unguessable link, so the photo opens from the employee app task and the email
export async function requestPhoto(env, tail) {
  const m = /^(\d+)-([0-9a-f]{24})$/.exec(tail || ''); if (!m) return new Response('Not found', { status: 404 });
  if ((await hmac(await sk(env), 'rp.' + m[1])).slice(0, 24) !== m[2]) return new Response('Not found', { status: 404 });
  const r = await env.DB.prepare('SELECT photo FROM cp_requests WHERE id = ?').bind(+m[1]).first();
  const d = /^data:(image\/\w+);base64,(.+)$/.exec((r && r.photo) || ''); if (!d) return new Response('Not found', { status: 404 });
  return new Response(Uint8Array.from(atob(d[2]), (c) => c.charCodeAt(0)), { headers: { 'content-type': d[1], 'cache-control': 'private, max-age=86400' } });
}

async function listRequests(env, shopId, limit) {
  const rows = (await env.DB.prepare('SELECT id, kind, topic, text, order_ref, by_name, at, task_id, sent_to, emailed, (photo IS NOT NULL AND photo != \'\') has_photo FROM cp_requests WHERE shop_id = ? ORDER BY id DESC LIMIT ?').bind(shopId, limit || 40).all()).results || [];
  const out = [];
  for (const r of rows) { const t = await taskOf(env, r.task_id); if (t && r.kind === 'problem') t._unassigned = true; out.push({ ...r, ...statusOf(t) }); }
  return out;
}
export async function adminRequests(env, shopId) { return listRequests(env, shopId, 60); }

async function newRequest(env, u, b, activity) {
  const kind = b.kind === 'problem' ? 'problem' : 'ask';
  const topics = kind === 'problem' ? PROBLEM_TOPICS : ASK_TOPICS;
  const topic = topics.includes(b.topic) ? b.topic : 'Other';
  const text = String(b.text || '').trim().slice(0, 1500), by = String(b.by || '').trim().slice(0, 60);
  const ref = String(b.order_ref || '').trim().slice(0, 80);
  if (!by) return J({ error: 'Type your name' }, 400);
  if (text.length < 3) return J({ error: kind === 'problem' ? 'Tell us what is wrong' : 'Type your question or request' }, 400);
  let photo = String(b.photo || '');
  if (photo && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 900000)) photo = '';
  const recent = await env.DB.prepare('SELECT COUNT(*) n FROM cp_requests WHERE shop_id = ? AND at > ?').bind(u.shop_id, new Date(Date.now() - 3600e3).toISOString()).first();
  if (recent && recent.n >= 15) return J({ error: 'That is a lot of requests in one hour. Please call your Paint Masters store.' }, 429);

  const at = now(), label = shopLabel(u);
  const ins = await env.DB.prepare('INSERT INTO cp_requests (shop_id, kind, topic, text, order_ref, photo, by_name, user_id, at) VALUES (?,?,?,?,?,?,?,?,?)').bind(u.shop_id, kind, topic, text, ref, photo, by, u.id, at).run();
  const id = ins.meta.last_row_id;
  const pLink = photo ? await photoLink(env, id) : '';

  // who gets it
  const sm = kind === 'ask' && !u.demo ? await salesmanFor(env, u) : null;
  const to = u.demo ? (u.test_email ? [u.test_email] : []) : kind === 'ask' && sm && sm.email ? [sm.email] : (u.store_email ? [u.store_email] : []);
  const title = kind === 'problem' ? 'Delivery problem: ' + label + ' - ' + topic : 'Customer request: ' + label + ' - ' + topic;
  const note = [text, ref ? 'Order: ' + ref : '', 'From: ' + by + ' at ' + label + ' (customer portal)', pLink ? 'Photo: ' + pLink : '', 'The shop sees this task\'s status and your latest comment in their portal.'].filter(Boolean).join('\n');
  const taskId = 'tcp' + id + Date.now().toString(36);
  const task = { id: taskId, type: kind === 'problem' ? 'Delivery problem' : 'Customer request', title, shopName: u.cab_shop || u.shop_name, store: u.store || 'Doraville', assignee: sm ? sm.id : '', status: 'open', note, due: at.slice(0, 10), createdAt: Date.now(), createdBy: label + ' (portal)', portal: { request: id, shop: u.shop_id, kind } };
  let taskErr = '';
  if (u.demo) taskErr = 'test shop: no task'; else try { await putTask(env, taskId, task); } catch (e) { taskErr = String(e.message || e); }

  const subject = (u.demo ? 'TEST - ' : '') + (kind === 'problem' ? 'DELIVERY PROBLEM' : 'CUSTOMER REQUEST') + ' - ' + label + ' - ' + topic;
  const mailText = subject + '\n\n' + text + '\n\n' + (ref ? 'Order: ' + ref + '\n' : '') + 'From: ' + by + ' at ' + label + '\nSent: ' + fmtWhen(at) + ' through the customer portal\n' + (kind === 'ask' && !sm ? '\nNo salesman is set for this shop in the portal admin, so this came to the store.\n' : '') + (pLink ? '\nPhoto attached.\n' : '') + '\nIt is in Tasks in the Paint Masters app: ' + APP_TASKS_URL + '\nThe shop sees the task status and your latest comment in their portal.';
  const html = '<div style="font-family:Arial,sans-serif;color:#111418;max-width:620px"><div style="background:#111418;color:#fff;padding:14px 18px;font-size:18px;font-weight:700">' + esc(kind === 'problem' ? 'Delivery problem' : 'Customer request') + ' - ' + esc(label) + '</div><div style="height:5px;background:' + (kind === 'problem' ? '#B3261E' : '#1A6FD1') + '"></div><div style="padding:14px 18px"><p style="margin:0 0 10px"><b>' + esc(topic) + '</b>' + (ref ? ' &middot; ' + esc(ref) : '') + '</p><div style="white-space:pre-wrap;font-size:15px;border-left:4px solid #D9E2EE;padding:6px 12px">' + esc(text) + '</div><p style="color:#4A5B70;font-size:14px">From ' + esc(by) + ' at ' + esc(label) + ' &middot; ' + esc(fmtWhen(at)) + (pLink ? ' &middot; photo attached' : '') + '</p>' + (kind === 'ask' && !sm ? '<p style="color:#7A4B00;font-size:14px">No salesman is set for this shop in the portal admin, so this came to the store.</p>' : '') + '<p style="font-size:14px">It is in <a href="' + APP_TASKS_URL + '">Tasks in the Paint Masters app</a>. The shop sees the task status and your latest comment in their portal.</p></div></div>';
  let err = '';
  if (u.demo && !to.length) err = 'no test email'; else try { err = await sendMail(env, to, subject, (u.demo ? 'TEST from the Paint Masters Test Shop. No task was made and nothing went to a store.\n\n' : '') + mailText, html, photo); } catch (e) { err = 'Email failed: ' + String(e.message || e); }
  if (u.demo) {
    await env.DB.prepare('UPDATE cp_requests SET sent_to = ?, emailed = ? WHERE id = ?').bind(u.test_email || 'nobody (test)', err ? 'TEST, not emailed: ' + err : 'TEST, emailed', id).run();
    return J({ ok: true, id, to: u.test_email ? u.test_email + ' (test)' : 'nobody (test shop)', saved: true, warn: err === 'no test email' ? 'Test request saved. Type your email in the yellow test bar to get a copy next time.' : (err ? 'Test request saved, but the test email failed.' : '') });
  }
  await env.DB.prepare('UPDATE cp_requests SET task_id = ?, sent_to = ?, emailed = ? WHERE id = ?').bind(taskErr ? '' : taskId, kind === 'ask' && sm ? sm.name : 'Paint Masters ' + (u.store || ''), err ? 'ERROR: ' + err : 'sent ' + now(), id).run();
  await activity(env, u.shop_id, by, kind === 'problem' ? 'problem' : 'ask', (kind === 'problem' ? 'Reported a delivery problem' : 'Asked the salesman') + ': ' + topic + (ref ? ' (' + ref + ')' : '') + (err ? ' - ' + err : ''));
  return J({ ok: true, id, to: kind === 'ask' && sm ? sm.name : 'Paint Masters ' + (u.store || ''), saved: !taskErr || !err, warn: err && taskErr ? 'We saved your request but could not notify Paint Masters automatically. Please call the store.' : '' });
}

// ---------- backorders ----------
// One open line looks like:  - [ ] <Customer> — <ITEMCODE> x<qty> (flagged <date>, <N> days open) — Route: ____  [— short shipped on WO <id>]
// or a transfer:              - [ ] <Customer> needs <ITEMCODE> x<qty> at <location> — from <store> (flagged <date>, <N> days open)
export function parseChecklist(text) {
  const out = [];
  let loc = '', dead = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    if (/REMOVED SINCE LAST CHECK|SALESMAN NOT MATCHED|REORDER FLAG/i.test(line)) { dead = true; continue; }
    const h = line.match(/^(?:[^A-Za-z]*)(DORAVILLE TRUCK|DORAVILLE|CUMMING|CONYERS|DECATUR|ALBANY|NEEDS ROUTING|TRANSFERS FLAGGED)\b/);
    if (h && !/\[\s?\]|☐/.test(line)) { dead = false; loc = /TRANSFERS|ROUTING/.test(h[1]) ? '' : h[1][0] + h[1].slice(1).toLowerCase(); continue; }
    if (dead) continue;
    const m = line.match(/^(?:[-*•]\s*)?(?:\[\s?\]|☐)\s*(.+)$/); if (!m) continue;
    let rest = m[1], cust = '', item = '';
    const tr = rest.match(/^(.+?)\s+needs\s+(.+)$/i);
    if (tr) { cust = tr[1]; item = tr[2].split(/\s+at\s+/i)[0]; }
    else { const parts = rest.split(/\s+(?:—|–|--|-)\s+/); cust = parts[0] || ''; item = parts[1] || ''; }
    const qm = item.match(/^(.*?)\s+x\s?(\d+(?:\.\d+)?)\b/i);
    const code = (qm ? qm[1] : item.replace(/\(.*$/, '')).trim().toUpperCase();
    if (!cust.trim() || !code) continue;
    const fl = rest.match(/(?:flagged|open since)\s+([^,)]+)/i), wo = rest.match(/\bWO\s*#?\s*([A-Za-z0-9-]+)/), dy = rest.match(/(\d+)\s+days?\s+open/i);
    out.push({ customer: cust.trim(), code, qty: qm ? +qm[2] : null, flagged: fl ? fl[1].trim() : '', days: dy ? +dy[1] : null, wo: wo ? wo[1] : '', transfer: !!tr, location: loc });
  }
  return out;
}
async function amGet(env, path) {
  const r = await fetch((env.AM_BASE || AM) + path, { headers: { authorization: 'Bearer ' + env.AGENTMAIL_KEY } });
  if (!r.ok) throw new Error('AgentMail ' + r.status);
  return r.json();
}
async function checklist(env) {
  let cached = null;
  try { const r = await env.DB.prepare("SELECT v FROM cp_meta WHERE k='bo_cache'").first(); if (r) cached = JSON.parse(r.v); } catch (e) {}
  if (cached && Date.now() - cached.fetched < 20 * 60e3) return cached;
  if (!env.AGENTMAIL_KEY) return cached ? { ...cached, stale: true } : { error: 'nokey', lines: [] };
  try {
    const inbox = encodeURIComponent(REPORTS_INBOX);
    let l; try { l = await amGet(env, '/inboxes/' + inbox + '/messages?labels=sent&limit=60'); } catch (e) { l = await amGet(env, '/inboxes/' + inbox + '/messages?limit=100'); }
    const m = (l.messages || []).filter((x) => /^Backorder Checklist/i.test(x.subject || '')).sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))[0];
    if (!m) return cached ? { ...cached, stale: true } : { error: 'none', lines: [] };
    const full = await amGet(env, '/inboxes/' + inbox + '/messages/' + encodeURIComponent(m.message_id));
    const fresh = { fetched: Date.now(), at: m.timestamp || '', subject: m.subject || '', lines: parseChecklist(full.text || full.extracted_text || '') };
    await env.DB.prepare("INSERT INTO cp_meta (k, v) VALUES ('bo_cache', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(fresh)).run();
    return fresh;
  } catch (e) { return cached ? { ...cached, stale: true } : { error: 'noaccess', lines: [] }; }
}
// A name ending in * matches anything that starts with it ("Jim Ellis*"); otherwise the whole name must match.
function boMatch(names, customer) {
  const c = norm(customer);
  return names.some((n) => { const star = /\*\s*$/.test(n), k = norm(n); return k.length >= 3 && (star ? c.startsWith(k) : c === k); });
}
function boNames(u) { const list = String(u.bo_names || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean); return list.length ? list : [u.shop_name || u.name || '']; }
async function backordersFor(env, u) {
  const c = await checklist(env);
  const names = boNames(u);
  const lines = (c.lines || []).filter((l) => boMatch(names, l.customer)).map((l) => ({ code: l.code, qty: l.qty, flagged: l.flagged, days: l.days, wo: l.wo, transfer: l.transfer, customer: l.customer }));
  lines.sort((a, b) => (b.days || 0) - (a.days || 0));
  return { ok: true, as_of: c.at || '', stale: !!c.stale, note: c.error || '', lines };
}
export async function checklistNames(env) { const c = await checklist(env); return { names: [...new Set((c.lines || []).map((l) => l.customer))].sort((a, b) => a.localeCompare(b)), as_of: c.at || '', note: c.error || '' }; }

// ---------- customer API ----------
export async function helpApi(req, env, u, url, activity) {
  const p = url.pathname;
  if (p === '/api/backorders') return J(await backordersFor(env, u));
  if (p === '/api/requests' && req.method === 'GET') { const sm = await salesmanFor(env, u); return J({ ok: true, salesman: sm ? sm.name : '', store: u.store || '', problem_topics: PROBLEM_TOPICS, ask_topics: ASK_TOPICS, requests: await listRequests(env, u.shop_id, 40) }); }
  if (p === '/api/request' && req.method === 'POST') return newRequest(env, u, await req.json().catch(() => ({})), activity);
  return J({ error: 'Not found' }, 404);
}

// ---------- welcome sheet (printed from /admin; the password is never printed) ----------
export function welcomePage(shop, user, head) {
  const label = shopLabel(shop);
  return head('Welcome sheet - ' + label) + `<style>
body{background:#fff}.sheet{max-width:760px;margin:0 auto;padding:0 0 30px}.top{background:#111418;color:#fff;padding:22px 34px;display:flex;align-items:center;gap:20px}.top img{height:58px}.top h1{margin:0;font-size:30px;font-weight:900}.top i{color:#7DB8FF;font-weight:700}
.sw{height:10px;background:#111418 url(/brand/pm-swoosh-top.png) center/100% 100% no-repeat}.in{padding:26px 34px}
.box{border:2px solid #111418;border-radius:14px;padding:18px 22px;display:grid;grid-template-columns:1fr 190px;gap:20px;align-items:center;margin:18px 0}
.k{font-size:12px;font-weight:900;letter-spacing:1.4px;color:#4A5B70;text-transform:uppercase;margin-top:12px}.v{font-size:24px;font-weight:900}.line{border-bottom:2px solid #111418;height:34px;width:260px}
#qr svg{width:180px;height:180px;display:block}#qr small{display:block;text-align:center;color:#4A5B70;font-size:12px}
h2{font-weight:900;margin:22px 0 8px}ol,ul{margin:0;padding-left:22px;line-height:1.6}.cols{display:grid;grid-template-columns:1fr 1fr;gap:26px}
.foot{margin-top:24px;padding-top:12px;border-top:1px solid #D9E2EE;color:#4A5B70;font-size:14px}.noprint{text-align:center;padding:14px}
@media print{.noprint{display:none}.top,.sw{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style><div class="noprint"><button class="btn" onclick="window.print()">Print this sheet</button></div>
<div class="sheet"><div class="top"><img src="/brand/pm-white.png" alt="Paint Masters"><div><h1>Customer Portal</h1><i>Refinish Made Easy</i></div></div><div class="sw"></div><div class="in">
<p style="font-size:18px;margin:0">Welcome, <b>${esc(label)}</b>. This is your Paint Masters portal for deliveries, backorders, orders and help from your salesman.</p>
<div class="box"><div><div class="k" style="margin-top:0">Web address</div><div class="v">portal.refinishmadeeasy.com</div><div class="k">Login</div><div class="v">${esc(user.login)}</div><div class="k">Password</div><div class="line"></div></div><div id="qr"></div></div>
<div class="cols"><div><h2>Put it on your phone</h2><ul><li><b>iPhone:</b> scan the code with the camera, open it in Safari, tap Share, then <b>Add to Home Screen</b>.</li><li><b>Android:</b> scan the code, open it in Chrome, tap the three dots, then <b>Add to Home screen</b>.</li></ul></div>
<div><h2>Put it on the shop computer</h2><ul><li>Open the address in Chrome or Edge and sign in.</li><li>Click the three dots, then <b>Save and share</b> (Edge: <b>Apps</b>), then <b>Install</b> or <b>Create shortcut</b>.</li></ul></div></div>
<h2>What you can do</h2><ul><li><b>Deliveries:</b> see where each order is, and the delivery photo once it arrives.</li><li><b>Backorders:</b> see what Paint Masters still owes you.</li><li><b>Help:</b> report a problem with a delivery, or send your salesman a question.</li>${shop.stock_enabled !== 0 ? '<li><b>Stock room:</b> count your shelf and send an order' + (user.can_order ? '' : ' (this login can count; ordering is on another login)') + '.</li>' : ''}${shop.ro_enabled ? '<li><b>RO materials:</b> record the materials used on each repair order.</li>' : ''}<li><b>Painter\'s Ally:</b> hardener picks, timers and jobs by RO.</li></ul>
<div class="foot">Serviced by Paint Masters ${esc(shop.store || '')}${shop.store_email ? ' &middot; ' + esc(shop.store_email) : ''}. Forgot the password? Call your Paint Masters store and we will reset it.</div></div></div>
<script src="/qrcode.js"></script><script>try{var q=qrcode(0,'M');q.addData('${PORTAL_URL}/');q.make();document.getElementById('qr').innerHTML=q.createSvgTag({cellSize:6,margin:2,scalable:true})+'<small>Scan to open the portal</small>';}catch(e){document.getElementById('qr').innerHTML='<small>Open portal.refinishmadeeasy.com</small>';}</script></body></html>`;
}
