// Diagram sources for the RapidMed Software Architecture Document (Milestone 2).
// Each figure is drawn as SVG, then rendered to PNG with Playwright.
// usage: node figs.js [name]     writes figs/<name>.svg and figs/<name>.png
// Text sizes are chosen so that, at the A4 text width (16 cm), no text is smaller than about 5.5 pt.
const fs = require('fs');
const { chromium } = require('playwright');

const W = 1500;
const BLUE = '#1F4E79', TINT = '#EAF0F6', GREY = '#4D4D4D', EDGE = '#8A8A86', CONN = '#77767A', TXT = '#111', BG = '#FFFFFF', SOFT = '#F6F6F4';
const CW = 0.57, CWB = 0.63;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const warn = (...a) => console.error('WARN', ...a);

function wrap(text, width, size, bold) {
  text = String(text).replace(/(\d) (s|ms|h|min|km)\b/g, '$1\u00a0$2');
  const max = Math.max(4, Math.floor(width / (size * (bold ? CWB : CW))));
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      if (!line) line = w;
      else if ((line + ' ' + w).length <= max) line += ' ' + w;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  for (const l of out) if (l.length > max + 1) warn('word too long for width', JSON.stringify(l), width);
  return out;
}

const defs = `<defs>
<marker id="ak" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="17" refY="7" orient="auto"><path d="M0,0 L18,7 L0,14 z" fill="${CONN}"/></marker>
<marker id="ab" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="17" refY="7" orient="auto"><path d="M0,0 L18,7 L0,14 z" fill="${BLUE}"/></marker>
<marker id="ao" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="17" refY="7" orient="auto"><path d="M0,0 L18,7 L0,14" fill="none" stroke="${CONN}" stroke-width="2.5"/></marker>
<marker id="aob" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="17" refY="7" orient="auto"><path d="M0,0 L18,7 L0,14" fill="none" stroke="${BLUE}" stroke-width="2.5"/></marker>
</defs>`;

const t = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 20}" font-weight="${o.bold ? 700 : 400}" font-style="${o.italic ? 'italic' : 'normal'}" fill="${o.fill || TXT}" text-anchor="${o.anchor || 'middle'}" ${o.halo ? `stroke="${BG}" stroke-width="8" paint-order="stroke" stroke-linejoin="round"` : ''}>${esc(s)}</text>`;
const rect = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 10}" fill="${o.fill || '#fff'}" stroke="${o.stroke || EDGE}" stroke-width="${o.sw || 2.5}" ${o.dash ? `stroke-dasharray="${o.dash}"` : ''}/>`;
const svg = (h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.ceil(h)}" viewBox="0 0 ${W} ${Math.ceil(h)}" font-family="DejaVu Sans, Verdana, sans-serif"><rect width="${W}" height="${Math.ceil(h)}" fill="${BG}"/>${defs}${body}</svg>`;

// A C4 element with automatic height. kind: person | container | db | ext
function box(x, y, w, name, type, desc, o = {}) {
  const kind = o.kind || 'container';
  const ns = o.ns || 22, ts = o.ts || 17.5, ds = o.ds || 19.5;
  const nl = wrap(name, w - 24, ns, true), tl = type ? wrap(`[${type}]`, w - 20, ts) : [], dl = desc ? wrap(desc, w - 28, ds) : [];
  const topPad = kind === 'db' ? 40 : 16;
  const contentH = nl.length * (ns + 6) + tl.length * (ts + 6) + (dl.length ? 8 + dl.length * (ds + 6) : 0);
  let h = topPad + contentH + 16;
  if (o.minH && o.minH > h) h = o.minH;
  const style = {
    person: { fill: '#fff', stroke: EDGE, rx: 34 },
    container: { fill: '#fff', stroke: EDGE },
    db: { fill: '#fff', stroke: EDGE, rx: 26 },
    ext: { fill: SOFT, stroke: EDGE, dash: '10 7' },
  }[kind];
  const ac = o.accent;
  let s = rect(x, y, w, h, { ...style, ...(ac ? { stroke: BLUE, fill: TINT, sw: 3.5 } : {}) });
  if (kind === 'db') s += `<path d="M${x + 12} ${y + 20} Q ${x + w / 2} ${y + 40} ${x + w - 12} ${y + 20}" fill="none" stroke="${ac ? BLUE : EDGE}" stroke-width="2.2"/>`;
  let yy = y + topPad + (h - topPad - 16 - contentH) / 2;
  for (const l of nl) { yy += ns; s += t(x + w / 2, yy, l, { size: ns, bold: true, fill: ac ? BLUE : TXT }); yy += 6; }
  for (const l of tl) { yy += ts; s += t(x + w / 2, yy, l, { size: ts, fill: GREY }); yy += 6; }
  if (dl.length) yy += 8;
  for (const l of dl) { yy += ds; s += t(x + w / 2, yy, l, { size: ds, fill: '#2A2A2A' }); yy += 6; }
  return { s, x, y, w, h, b: y + h, r: x + w, cx: x + w / 2, cy: y + h / 2 };
}
const hOf = (w, name, type, desc, o) => box(0, 0, w, name, type, desc, o).h;

function boundary(x, y, w, h, lines, where = 'bottom') {
  let s = rect(x, y, w, h, { fill: 'none', stroke: '#9A9A96', dash: '12 8', rx: 14, sw: 2.5 });
  lines.forEach((l, i) => {
    const yy = where === 'top' ? y + 32 + i * 26 : y + h - 18 - (lines.length - 1 - i) * 26;
    s += t(x + 18, yy, l, { size: 20, bold: true, fill: GREY, anchor: 'start' });
  });
  return s;
}

// label: { text, x, y, anchor, width, size }
function label(lb, o = {}) {
  const size = lb.size || 19.5;
  const lines = wrap(lb.text, lb.width || 220, size);
  return lines.map((l, i) => t(lb.x, lb.y + i * (size + 5), l, { size, fill: o.accent ? BLUE : '#333', anchor: lb.anchor || 'middle', halo: true, italic: lb.italic })).join('');
}
function arrow(pts, lb, o = {}) {
  const col = o.accent ? BLUE : CONN;
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join(' ');
  let s = `<path d="${d}" fill="none" stroke="${col}" stroke-width="${o.accent ? 3.2 : 2.6}" ${o.dash ? 'stroke-dasharray="10 7"' : ''} ${o.noHead ? '' : `marker-end="url(#${o.accent ? 'ab' : 'ak'})"`}/>`;
  if (lb) s += label(lb, o);
  return s;
}

function legend(x, y, w, items, cols = 2) {
  const rowH = 42, colW = (w - 40) / cols;
  const rows = Math.ceil(items.length / cols);
  const h = 58 + rows * rowH;
  let s = rect(x, y, w, h, { fill: '#fff', stroke: '#BDBDB8', rx: 8, sw: 2 });
  s += t(x + 18, y + 33, 'Legend', { size: 21, bold: true, anchor: 'start' });
  items.forEach(([k, txt], i) => {
    const cx = x + 20 + (i % cols) * colW, cy = y + 50 + Math.floor(i / cols) * rowH;
    const sw = 66, sh = 28;
    if (k === 'person') s += rect(cx, cy, sw, sh, { rx: 14 });
    else if (k === 'container') s += rect(cx, cy, sw, sh, { rx: 6 });
    else if (k === 'accent') s += rect(cx, cy, sw, sh, { rx: 6, stroke: BLUE, fill: TINT, sw: 3 });
    else if (k === 'db') s += rect(cx, cy, sw, sh, { rx: 13 });
    else if (k === 'ext') s += rect(cx, cy, sw, sh, { rx: 6, fill: SOFT, dash: '7 5' });
    else if (k === 'boundary') s += rect(cx, cy, sw, sh, { rx: 6, fill: 'none', stroke: '#9A9A96', dash: '10 6' });
    else if (k === 'arrow') s += `<path d="M${cx} ${cy + 14} L${cx + sw} ${cy + 14}" stroke="${CONN}" stroke-width="2.6" marker-end="url(#ak)"/>`;
    else if (k === 'arrowdash') s += `<path d="M${cx} ${cy + 14} L${cx + sw} ${cy + 14}" stroke="${CONN}" stroke-width="2.6" stroke-dasharray="9 6" marker-end="url(#ak)"/>`;
    else if (k === 'arrowblue') s += `<path d="M${cx} ${cy + 14} L${cx + sw} ${cy + 14}" stroke="${BLUE}" stroke-width="3.2" marker-end="url(#ab)"/>`;
    else if (k === 'reply') s += `<path d="M${cx} ${cy + 14} L${cx + sw} ${cy + 14}" stroke="${CONN}" stroke-width="2.6" stroke-dasharray="9 6" marker-end="url(#ao)"/>`;
    else if (k === 'lost') s += `<path d="M${cx} ${cy + 14} L${cx + sw - 14} ${cy + 14}" stroke="${CONN}" stroke-width="2.6" stroke-dasharray="9 6"/><path d="M${cx + sw - 24} ${cy + 3} l20 22 M${cx + sw - 24} ${cy + 25} l20 -22" stroke="${CONN}" stroke-width="3"/>`;
    else if (k.startsWith('frame')) s += rect(cx, cy, sw, sh, { rx: 0, fill: 'none', stroke: '#6E6E6A', sw: 2 }) + t(cx + 6, cy + 20, k.split(':')[1] || 'alt', { size: 15, bold: true, anchor: 'start' });
    else if (k === 'note') s += rect(cx, cy, sw, sh, { rx: 0, fill: '#FBFBF7', stroke: '#BDBDB8', sw: 2 });
    else if (k === 'cellmed') s += rect(cx, cy, sw, sh, { rx: 4, fill: SOFT });
    else if (k === 'celllow') s += rect(cx, cy, sw, sh, { rx: 4 });
    else if (k === 'cellhigh') s += rect(cx, cy, sw, sh, { rx: 4, stroke: BLUE, fill: TINT, sw: 3 });
    else if (k === 'chip') s += rect(cx + 6, cy + 2, sw - 12, sh - 4, { rx: 8, sw: 2 }) + t(cx + 33, cy + 20, 'R-n', { size: 15, bold: true });
    else if (k === 'node') s += rect(cx, cy + 7, sw - 8, sh - 7, { rx: 2, fill: '#FAFAF8', stroke: '#6E6E6A', sw: 2 }) + `<path d="M${cx} ${cy + 7} l7 -7 h${sw - 8} l-7 7 M${cx + sw - 8} ${cy + sh} l7 -7 v${-(sh - 7)}" fill="none" stroke="#6E6E6A" stroke-width="2"/>`;
    else if (k === 'table') s += rect(cx, cy, sw, sh, { rx: 3 }) + `<rect x="${cx}" y="${cy}" width="${sw}" height="10" fill="#EFEFEB" stroke="${EDGE}" stroke-width="2"/>`;
    const lines = wrap(txt, colW - sw - 30, 19.5);
    lines.forEach((l, k2) => { s += t(cx + sw + 14, cy + 21 + k2 * 23, l, { size: 19.5, anchor: 'start', fill: '#222' }); });
    if (lines.length > 1) warn('legend item wraps:', txt);
  });
  return { s, h };
}

// ---------------------------------------------------------------- chosen style
function style() {
  let s = '';
  const app = box(30, 20, 540, 'Paramedic app', 'Offline-first rich client', 'Records and reads without a signal; keeps entries on the device and sends them in order', { minH: 150 });
  const portal = box(930, 20, 540, 'Web portal', 'Thin client in the browser', 'Hospital view for coordinators; dispatch view for supervisors', { minH: 150 });
  s += app.s + portal.s;
  const fy = Math.max(app.b, portal.b) + 70;
  const api = box(560, fy + 24, 470, 'API and access control', null, 'REST and Server-Sent Events; sign-in; role checks', { ns: 21, ds: 19.5 });
  const coreY = api.b + 52;
  const mw = 210, gap = 18, x0 = (W - (6 * mw + 5 * gap)) / 2;
  const mx = i => x0 + i * (mw + gap);
  const mods = ['Vitals ingest', 'Ranking', 'Reservation', 'Fleet tracking', 'Notification', 'Break-glass and audit'];
  const mh = Math.max(...mods.map(m => hOf(mw, m, null, null, { ns: 20.5 })));
  const modY = coreY + 48;
  const coreH = 48 + mh + 22;
  const adY = coreY + coreH + 70;
  const ads = [[1, 'Routing adapter', 'travel-time port'], [4, 'FCM adapter', 'push port'], [5, 'Sanad FHIR client', 'patient-summary port']];
  const ah = Math.max(...ads.map(([, n, p]) => hOf(mw, n, p, null, { ns: 20.5 })));
  const fb = adY + ah + 36;
  s += rect(18, fy, W - 36, fb - fy, { fill: '#fff', stroke: BLUE, sw: 3.5, rx: 18 });
  s += t(44, fy + 38, 'Dispatch and routing engine:', { size: 22, bold: true, fill: BLUE, anchor: 'start' });
  s += t(44, fy + 66, 'one deployable unit', { size: 22, bold: true, fill: BLUE, anchor: 'start' });
  s += api.s;
  s += rect(x0 - 22, coreY, 6 * mw + 5 * gap + 44, coreH, { fill: SOFT, stroke: '#9A9A96', dash: '10 7', rx: 12, sw: 2.2 });
  s += t(x0 - 4, coreY + 31, 'Domain modules: each owns its data; none imports an outside SDK or FHIR types', { size: 19.5, fill: GREY, anchor: 'start', italic: true });
  const M = mods.map((m, i) => box(mx(i), modY, mw, m, null, null, { ns: 20.5, minH: mh }));
  M.forEach(m => { s += m.s; });
  s += arrow([[api.cx, api.b], [api.cx, coreY - 3]], { text: 'in-process calls', x: api.cx + 12, y: api.b + 32, anchor: 'start' });
  const A = ads.map(([i, n, p]) => box(mx(i), adY, mw, n, p, null, { ns: 20.5, accent: true, minH: ah }));
  A.forEach((a, k) => { s += a.s; s += arrow([[a.cx, M[ads[k][0]].b], [a.cx, a.y - 3]], null, { accent: true }); });
  s += label({ text: 'ports at the edge of the engine, one adapter behind each', x: (A[0].r + A[1].x) / 2, y: adY + ah / 2 - 8, width: A[1].x - A[0].r - 40, italic: true });
  const ey = fb + 96;
  const ex = [[1, 'Google Routes API', 'coordinates only'], [4, 'Firebase Cloud Messaging', 'no patient data'], [5, 'Sanad PHDMS', 'FHIR R4']];
  const eh = Math.max(...ex.map(([, n]) => hOf(mw, n, 'External system', null, { ns: 20.5, kind: 'ext' })), hOf(mw, 'RapidMed database', 'PostgreSQL', null, { ns: 19.5, kind: 'db' }));
  ex.forEach(([i, n, l], k) => { const e = box(mx(i), ey, mw, n, 'External system', null, { kind: 'ext', ns: 20.5, minH: eh }); s += e.s; s += arrow([[e.cx, A[k].b], [e.cx, ey - 3]], { text: l, x: e.cx + 12, y: ey - 26, anchor: 'start' }); });
  const db = box(mx(0), ey, mw, 'RapidMed database', 'PostgreSQL', null, { kind: 'db', ns: 19.5, minH: eh });
  s += db.s + arrow([[db.cx, M[0].b], [db.cx, ey - 3]], { text: 'each module: its own schema', x: db.cx - 12, y: ey - 54, anchor: 'end', width: 168 });
  s += arrow([[app.cx, app.b], [api.x + 60, api.y - 3]], { text: 'HTTPS, JSON', x: (app.cx + api.x + 60) / 2 - 16, y: (app.b + api.y) / 2 + 2, anchor: 'end' });
  s += arrow([[portal.cx, portal.b], [api.r - 60, api.y - 3]], { text: 'HTTPS, JSON and SSE', x: (portal.cx + api.r - 60) / 2 + 16, y: (portal.b + api.y) / 2 + 2, anchor: 'start' });
  const L = legend(18, ey + eh + 40, W - 36, [['container', 'Client or module'], ['accent', 'Adapter behind a port'], ['ext', 'External system'], ['db', 'Database'], ['arrow', 'Call, drawn from the caller'], ['arrowblue', 'Call from a module to its port']]);
  s += L.s;
  return svg(ey + eh + 40 + L.h + 16, s);
}

// ---------------------------------------------------------------- container view (C4 level 2)
function container() {
  let s = '';
  const po = { kind: 'person', ns: 20.5, ds: 19 };
  const P = [[20, 250, 'Hospital triage coordinator', 'Keeps bed availability current'], [290, 250, 'Central dispatch supervisor', 'Watches the fleet; overrides routing'], [580, 300, 'Field paramedic', 'Records vitals; asks for a destination']];
  const ph = Math.max(...P.map(([x, w, n, d]) => hOf(w, n, 'Person', d, po)));
  const PB = P.map(([x, w, n, d]) => box(x, 16, w, n, 'Person', d, { ...po, minH: ph }));
  PB.forEach(p => { s += p.s; });
  const by = PB[0].b + 70, r1 = by + 34;
  const pT = 'Container: single-page app, React and TypeScript', aT = 'Container: installable web app (PWA), React and TypeScript';
  const pd = 'Hospital view: capacity and incoming patients. Dispatch view: live map, alerts, overrides, break-glass review. Live updates over SSE.';
  const ad = 'Vital-signs screen, summary viewer, command inbox. Works offline: an encrypted IndexedDB store per user and an ordered outbox.';
  const rh = Math.max(hOf(410, 'Web portal', pT, pd), hOf(380, 'Paramedic app', aT, ad));
  const portal = box(40, r1, 410, 'Web portal', pT, pd, { minH: rh });
  const app = box(480, r1, 380, 'Paramedic app', aT, ad, { minH: rh });
  const eng = box(60, portal.b + 130, 870, 'Dispatch and routing engine', 'Container: Node.js 24 LTS, TypeScript, NestJS; a modular monolith', 'Ranks hospitals, reserves beds, takes in entries, fetches summaries, writes the audit log and sends notifications. Reaches Sanad, Google Routes and FCM only through its adapters.', { accent: true });
  const db = box(170, eng.b + 110, 560, 'RapidMed database', 'Container: PostgreSQL 17', 'One schema per module, plus an audit schema that the engine may only add to', { kind: 'db' });
  const ex = 1190, ew = 296, eo = { kind: 'ext', ds: 19 };
  const fcm = box(ex, r1 + 20, ew, 'Firebase Cloud Messaging', 'External system (Google)', 'Wakes the paramedic app; carries an event type and an ID only', eo);
  const yW = fcm.y + 50, yH = fcm.b - 34, vx = 905;
  const rH = hOf(ew, 'Google Routes API', 'External system (Google)', 'Traffic-aware travel times; gets coordinates only', eo);
  const routes = box(ex, Math.max(eng.cy - rH / 2, yH + 110), ew, 'Google Routes API', 'External system (Google)', 'Traffic-aware travel times; gets coordinates only', eo);
  const ry = Math.min(Math.max(routes.cy, eng.y + 24), eng.b - 24);
  const sH = hOf(ew, 'Sanad PHDMS', 'External system; a mock during the course', 'Patient summaries over HL7 FHIR R4, with a rate limit', eo);
  const sanad = box(ex, Math.max(db.cy - sH / 2, routes.b + 140 - sH / 2), ew, 'Sanad PHDMS', 'External system; a mock during the course', 'Patient summaries over HL7 FHIR R4, with a rate limit', eo);
  const bb = Math.max(db.b, sanad.cy) + 66;
  s += boundary(14, by, 940, bb - by, ['RapidMed [software system]']);
  s += portal.s + app.s + eng.s + db.s + fcm.s + routes.s + sanad.s;
  s += arrow([[PB[0].cx, PB[0].b], [PB[0].cx, portal.y - 3]], { text: 'Uses [browser]', x: PB[0].cx + 12, y: PB[0].b + 38, anchor: 'start', width: 220 });
  s += arrow([[PB[1].cx, PB[1].b], [PB[1].cx, portal.y - 3]], { text: 'Uses [browser]', x: PB[1].cx + 12, y: PB[1].b + 38, anchor: 'start', width: 220 });
  s += arrow([[PB[2].cx, PB[2].b], [PB[2].cx, app.y - 3]], { text: 'Uses [ambulance computer]', x: PB[2].cx + 12, y: PB[2].b + 38, anchor: 'start', width: 320 });
  s += arrow([[portal.cx, portal.b], [portal.cx, eng.y - 3]], { text: 'Updates capacity; sends overrides [HTTPS, JSON; SSE]', x: portal.cx - 12, y: portal.b + 34, anchor: 'end', width: 200, size: 19 });
  s += arrow([[app.cx, app.b], [app.cx, eng.y - 3]], { text: 'Sends entries; asks for beds and summaries [HTTPS, JSON]', x: app.cx - 12, y: app.b + 34, anchor: 'end', width: 280, size: 19 });
  s += arrow([[db.cx, eng.b], [db.cx, db.y - 3]], { text: 'Reads and writes [SQL]', x: db.cx + 14, y: eng.b + 60, anchor: 'start', width: 330, size: 19 });
  s += arrow([[fcm.x, yW], [app.r + 3, yW]], { text: 'Wake-up [Web Push]', x: 1072, y: yW - 14, width: 230, size: 19 });
  s += arrow([[vx, eng.y], [vx, yH], [fcm.x - 3, yH]], { text: 'Sends wake-ups [HTTPS, FCM API]', x: 1072, y: yH + 30, width: 226, size: 19 });
  s += arrow([[eng.r, ry], [routes.x - 3, ry]], { text: 'Gets travel times [HTTPS, JSON]', x: 1072, y: ry - 40, width: 226, size: 19 });
  s += arrow([[880, eng.b], [880, sanad.cy], [sanad.x - 3, sanad.cy]], { text: 'Reads summaries [FHIR R4 over HTTPS]', x: 1072, y: sanad.cy - 76, width: 226, size: 19 });
  const ly = Math.max(bb, sanad.b) + 34;
  const L = legend(14, ly, W - 28, [['person', 'Person (user role)'], ['container', 'Container: a deployable or runnable unit'], ['accent', 'The container most ASRs depend on'], ['db', 'Database container'], ['ext', 'External system, outside RapidMed'], ['boundary', 'System boundary'], ['arrow', 'Relationship: purpose [protocol], from the starter']]);
  s += L.s;
  return svg(ly + L.h + 16, s);
}

// ---------------------------------------------------------------- component view (C4 level 3)
function component() {
  let s = '';
  const app = box(520, 16, 330, 'Paramedic app', 'Container', null);
  const portal = box(1000, 16, 330, 'Web portal', 'Container', null);
  s += app.s + portal.s;
  const by = app.b + 66;
  const mw = 220, gaps = [20, 50, 20, 20, 20];
  const xs = [25]; for (let i = 0; i < 5; i++) xs.push(xs[i] + mw + gaps[i]);
  const mx = i => xs[i];
  const api = box(mx(0), by + 84, mx(5) + mw - mx(0), 'API and access control', 'Component: NestJS controllers and guards', 'REST and SSE endpoints; checks tokens and roles; one error format for all endpoints', { ds: 19 });
  const mods = [
    ['Vitals ingest', 'Idempotent receiver for queued entries; owns incidents and vital signs'],
    ['Ranking', 'Orders hospitals by free beds of the type needed and travel time'],
    ['Reservation', 'Capacity and reservations by conditional write, with idempotency keys'],
    ['Fleet tracking', 'Positions and heartbeats; alert after 30 s of silence'],
    ['Notification', 'Transactional outbox, relay, SSE hub, command inbox'],
    ['Break-glass and audit', 'Writes the audit record first; review queries; hash chain'],
  ];
  const o = { ns: 20.5, ts: 16.5, ds: 18.5 };
  const mh = Math.max(...mods.map(([n, d]) => hOf(mw, n, 'Component', d, o)));
  const y1 = api.b + 64;
  const M = mods.map(([n, d], i) => box(mx(i), y1, mw, n, 'Component', d, { ...o, minH: mh }));
  const ads = [[1, 'Routing adapter', 'Adapter: travel-time port', 'Time-out, circuit breaker, cache, quota guard'], [4, 'FCM adapter', 'Adapter: push port', 'Sends wake-ups with no patient data'], [5, 'Sanad FHIR client', 'Adapter: patient-summary port', 'Rate limiter, priority queue, episode cache']];
  const ah = Math.max(...ads.map(([, n, p, d]) => hOf(mw, n, p, d, o)));
  const y2 = M[0].b + 110;
  const A = ads.map(([i, n, p, d]) => box(mx(i), y2, mw, n, p, d, { ...o, accent: true, minH: ah }));
  const bb = A[0].b + 40;
  s += boundary(14, by, W - 28, bb - by, ['Dispatch and routing engine', '[container: Node.js, NestJS]'], 'top');
  s += api.s;
  M.forEach(m => { s += m.s; });
  A.forEach(a => { s += a.s; });
  M.forEach(m => { s += arrow([[m.cx, api.b], [m.cx, y1 - 3]], null); });
  s += arrow([[M[1].r, M[1].cy], [M[2].x - 3, M[2].cy]], null);
  ads.forEach(([i]) => { s += arrow([[M[i].cx, M[i].b], [M[i].cx, y2 - 3]], null, { accent: true }); });
  const busY = M[0].b + 46;
  s += `<path d="M${M[2].cx} ${M[2].b} V${busY} H${M[4].x + 44}" fill="none" stroke="${CONN}" stroke-width="2.6" stroke-dasharray="10 7"/>`;
  s += `<path d="M${M[3].cx} ${M[3].b} V${busY}" fill="none" stroke="${CONN}" stroke-width="2.6" stroke-dasharray="10 7"/>`;
  s += arrow([[M[4].x + 44, busY], [M[4].x + 44, M[4].b + 3]], null, { dash: true });
  s += label({ text: 'events, in the same transaction', x: (M[2].cx + M[4].x) / 2 + 20, y: busY + 30, width: 400, size: 19 });
  const y3 = bb + 100;
  const exs = [[1, 'Google Routes API', 'HTTPS'], [4, 'Firebase Cloud Messaging', 'HTTPS'], [5, 'Sanad PHDMS', 'FHIR R4']];
  const eh = Math.max(...exs.map(([, n]) => hOf(mw, n, 'External system', null, { ns: 20.5, kind: 'ext' })));
  exs.forEach(([i, n, l], k) => { const e = box(mx(i), y3, mw, n, 'External system', null, { kind: 'ext', ns: 20.5, minH: eh }); s += e.s; s += arrow([[e.cx, A[k].b], [e.cx, y3 - 3]], { text: l, x: e.cx + 12, y: y3 - 24, anchor: 'start' }); });
  const db = box(mx(0), y3, mw, 'RapidMed database', 'Container: PostgreSQL 17', 'Schemas: access, ingest, fleet, reservation, routing, sanad, notify, audit', { kind: 'db', ns: 19.5, ts: 16.5, ds: 18 });
  s += db.s + arrow([[db.cx, M[0].b], [db.cx, y3 - 3]], { text: 'SQL', x: db.cx + 12, y: y3 - 24, anchor: 'start', size: 19 });
  const nx0 = mx(2), nx1 = mx(3) + mw;
  const nl = wrap('Every module reads and writes the database, each only its own schema. The one arrow from Vitals ingest stands for all six.', nx1 - nx0 - 24, 19.5);
  s += rect(nx0, y3, nx1 - nx0, 18 + nl.length * 24, { rx: 0, fill: '#FBFBF7', stroke: '#BDBDB8', sw: 2 });
  nl.forEach((l, i) => { s += t(nx0 + 12, y3 + 26 + i * 24, l, { size: 19.5, anchor: 'start', fill: '#222' }); });
  s += arrow([[app.cx, app.b], [app.cx, api.y - 3]], { text: 'HTTPS, JSON', x: app.cx + 12, y: app.b + 40, anchor: 'start' });
  s += arrow([[portal.cx, portal.b], [portal.cx, api.y - 3]], { text: 'HTTPS, JSON; SSE', x: portal.cx + 12, y: portal.b + 40, anchor: 'start' });
  const ly = Math.max(db.b, y3 + eh, y3 + 18 + nl.length * 24) + 36;
  const L = legend(14, ly, W - 28, [['container', 'Component (module), or a container'], ['accent', 'Adapter behind a port'], ['ext', 'External system'], ['db', 'Database container'], ['boundary', 'Container boundary'], ['arrow', 'Call or request, drawn from the caller'], ['arrowblue', 'Call from a module to its port'], ['arrowdash', 'Event passed in the same transaction'], ['note', 'Note']]);
  s += L.s;
  return svg(ly + L.h + 16, s);
}

// ---------------------------------------------------------------- sequence diagrams
function seq(cfg) {
  const n = cfg.parts.length;
  const left = 16, right = W - 16;
  const colW = (right - left) / n;
  const px = i => left + colW * (i + 0.5);
  const idx = name => { const i = cfg.parts.findIndex(p => p[0] === name); if (i < 0) throw new Error('no part ' + name); return i; };
  const FS = 20.5, LH = 26;
  const top = 16;
  const hw = colW - 14;
  const bh = Math.max(...cfg.parts.map(([nm, ty, k]) => hOf(hw, nm, ty, null, { ns: 20, ts: 16.5, kind: k === 'db' ? 'db' : 'container' })));
  let body = '';
  let y = top + bh + 24;
  let num = 0;
  const frames = [];
  for (const st of cfg.steps) {
    if (st.frame) {
      const span = st.span ? st.span.map(idx) : [0, n - 1];
      const inset = frames.length * 10;
      frames.push({ kind: st.frame, label: st.label, y0: y, x0: px(span[0]) - colW / 2 + 6 + inset, x1: px(span[1]) + colW / 2 - 6 - inset, elses: [] });
      const fl = wrap(`[${st.label}]`, px(span[1]) - px(span[0]) + colW - 12 - (st.frame.length * 12 + 24) - 30, 19);
      y += 26 + fl.length * 23; continue;
    }
    if (st.else) { const f = frames[frames.length - 1]; f.elses.push({ y, label: st.else }); y += 44; continue; }
    if (st.end) {
      const f = frames.pop();
      body = rect(f.x0, f.y0, f.x1 - f.x0, y - f.y0 + 4, { rx: 0, fill: 'none', stroke: '#6E6E6A', sw: 2.2 }) + body;
      const tw = f.kind.length * 12 + 24;
      body += `<path d="M${f.x0} ${f.y0} h${tw} v22 l-10 10 H${f.x0} z" fill="#EFEFEB" stroke="#6E6E6A" stroke-width="2"/>` + t(f.x0 + 8, f.y0 + 23, f.kind, { size: 18.5, bold: true, anchor: 'start' });
      const fl = wrap(`[${f.label}]`, f.x1 - f.x0 - tw - 30, 19);
      fl.forEach((l, k) => { body += t(f.x0 + tw + 12, f.y0 + 23 + k * 23, l, { size: 19, anchor: 'start', fill: '#333', halo: true }); });
      for (const e of f.elses) body += `<line x1="${f.x0}" y1="${e.y}" x2="${f.x1}" y2="${e.y}" stroke="#6E6E6A" stroke-width="2.2" stroke-dasharray="10 6"/>` + t(f.x0 + 12, e.y + 26, `[${e.label}]`, { size: 19, anchor: 'start', fill: '#333', halo: true });
      y += 22; continue;
    }
    if (st.note) {
      const span = (Array.isArray(st.note) ? st.note : [st.note, st.note]).map(idx);
      let x0 = Math.max(left + 4, px(span[0]) - colW * 0.46), x1 = Math.min(right - 4, px(span[1]) + colW * 0.46);
      if (frames.length) { const f = frames[frames.length - 1]; x0 = Math.max(x0, f.x0 + 12); x1 = Math.min(x1, f.x1 - 12); }
      const lines = wrap(st.text, x1 - x0 - 24, 19.5);
      const h = 18 + lines.length * 24;
      body += rect(x0, y, x1 - x0, h, { rx: 0, fill: '#FBFBF7', stroke: '#BDBDB8', sw: 2 });
      lines.forEach((l, i) => { body += t(x0 + 12, y + 26 + i * 24, l, { size: 19.5, anchor: 'start', fill: '#222' }); });
      y += h + 20; continue;
    }
    if (st.self) {
      const i = idx(st.self); num++;
      const x = px(i);
      const roomRight = right - x - 62, roomLeft = x - left - 24;
      const est = (`${num}. ${st.label}`).length * FS * (st.accent ? CWB : CW) + 8;
      let leftSide, lw;
      if (est <= roomRight) { leftSide = false; lw = roomRight; }
      else if (est <= Math.min(roomLeft, 760)) { leftSide = true; lw = roomLeft; }
      else if (roomRight >= 480) { leftSide = false; lw = Math.min(roomRight, 680); }
      else { leftSide = true; lw = Math.min(760, roomLeft); }
      const lines = wrap(`${num}. ${st.label}`, lw, FS, !!st.accent);
      const col = st.accent ? BLUE : CONN;
      body += `<path d="M${x} ${y + 6} h42 v30 h-38" fill="none" stroke="${col}" stroke-width="2.6" marker-end="url(#${st.accent ? 'ab' : 'ak'})"/>`;
      lines.forEach((l, k) => { body += t(leftSide ? x - 14 : x + 54, y + 20 + k * LH, l, { size: FS, anchor: leftSide ? 'end' : 'start', fill: st.accent ? BLUE : '#222', halo: true, bold: !!st.accent }); });
      y += Math.max(52, lines.length * LH + 22); continue;
    }
    const a = idx(st.from), b = idx(st.to); num++;
    const xa = px(a), xb = px(b);
    const dir = xb > xa ? 1 : -1;
    const est = (`${num}. ${st.label}`).length * FS * (st.accent ? CWB : CW) + 8;
    const want = Math.min(Math.max(Math.abs(xb - xa) - 28, est), Math.max(Math.abs(xb - xa) - 28, 760), right - left - 16);
    let lx = Math.min(xa, xb) + 14 + (st.lost && dir < 0 ? 34 : 0);
    if (lx + want > right - 8) lx = Math.max(left + 8, right - 8 - want);
    const lines = wrap(`${num}. ${st.label}`, Math.min(want, right - 8 - lx), FS, !!st.accent);
    lines.forEach((l, k) => { body += t(lx, y + 18 + k * LH, l, { size: FS, anchor: 'start', fill: st.accent ? BLUE : '#222', bold: !!st.accent, halo: true }); });
    const ay = y + lines.length * LH + 8;
    const col = st.accent ? BLUE : CONN;
    if (st.lost) {
      body += `<line x1="${xa}" y1="${ay}" x2="${xb - dir * 14}" y2="${ay}" stroke="${col}" stroke-width="2.6" stroke-dasharray="9 6"/>` + `<path d="M${xb - dir * 26} ${ay - 12} l24 24 M${xb - dir * 26} ${ay + 12} l24 -24" stroke="${col}" stroke-width="3.2"/>`;
    } else body += `<line x1="${xa}" y1="${ay}" x2="${xb - dir * 2}" y2="${ay}" stroke="${col}" stroke-width="${st.accent ? 3.2 : 2.6}" ${st.reply ? 'stroke-dasharray="9 6"' : ''} marker-end="url(#${st.reply ? (st.accent ? 'aob' : 'ao') : (st.accent ? 'ab' : 'ak')})"/>`;
    y = ay + 22;
  }
  const bottom = y + 8;
  let life = '';
  cfg.parts.forEach(([name, type, kind], i) => {
    const x = px(i);
    life += `<line x1="${x}" y1="${top + bh}" x2="${x}" y2="${bottom}" stroke="#B9B9B4" stroke-width="2" stroke-dasharray="6 6"/>`;
    life += box(x - hw / 2, top, hw, name, type, null, { kind: kind === 'accent' ? 'container' : (kind || 'container'), ns: 20, ts: 16.5, accent: kind === 'accent', minH: bh }).s;
  });
  const items = [['arrow', 'Call or request, numbered in time order'], ['reply', 'Reply']];
  const kinds = [...new Set(cfg.steps.filter(s2 => s2.frame).map(s2 => s2.frame))];
  const kindText = { alt: 'alt (alternatives)', loop: 'loop', break: 'break (the flow ends there)' };
  if (kinds.length) items.push(['frame:' + kinds[0], 'Frame: ' + kinds.map(k => kindText[k]).join(', ')]);
  if (cfg.steps.some(s2 => s2.note)) items.push(['note', 'Note']);
  if (cfg.steps.some(s2 => s2.lost)) items.push(['lost', 'No answer (time-out)']);
  if (cfg.parts.some(p => p[2] === 'ext')) items.push(['ext', 'External system or its mock']);
  if (cfg.parts.some(p => p[2] === 'db')) items.push(['db', 'Database']);
  items.push(['accent', 'Carries the scenario; key steps in bold blue']);
  const L = legend(16, bottom + 22, W - 32, items);
  return svg(bottom + 22 + L.h + 16, life + body + L.s);
}

function dynRouting() {
  return seq({
    parts: [['Paramedic app', 'Container'], ['API and access control', 'Component'], ['Ranking', 'Component'], ['Reservation', 'Component'], ['Routing adapter', 'Adapter', 'accent'], ['Google Routes API', 'External system', 'ext']],
    steps: [
      { from: 'Paramedic app', to: 'API and access control', label: 'POST /destinations: incident, position, bed type' },
      { from: 'API and access control', to: 'Ranking', label: 'rank(request)' },
      { from: 'Ranking', to: 'Reservation', label: 'free capacity of this bed type' },
      { from: 'Reservation', to: 'Ranking', label: 'hospitals with a free bed', reply: true },
      { self: 'Ranking', label: 'keep the nearest 8 by straight line' },
      { from: 'Ranking', to: 'Routing adapter', label: 'travelTimes(origin cell, 8 hospitals)' },
      { frame: 'alt', label: 'breaker closed', span: ['Ranking', 'Google Routes API'] },
      { from: 'Routing adapter', to: 'Google Routes API', label: 'route matrix, coordinates only; time-out 1.5 s' },
      { from: 'Google Routes API', to: 'Routing adapter', label: 'no answer within 1.5 s', reply: true, lost: true },
      { self: 'Routing adapter', label: 'count the failure; the third in a row opens the breaker' },
      { else: 'breaker open' },
      { self: 'Routing adapter', label: 'no call: answer at once', accent: true },
      { end: true },
      { from: 'Routing adapter', to: 'Ranking', label: 'cached times up to 30 min old, else straight-line estimates; flag “estimated”', reply: true, accent: true },
      { from: 'Ranking', to: 'API and access control', label: 'top three, flagged “estimated”', reply: true },
      { from: 'API and access control', to: 'Paramedic app', label: '200 OK: ranked list marked “estimated”, offer to reserve (within 3 s)', reply: true, accent: true },
      { frame: 'loop', label: 'every 30 s while the breaker is open', span: ['Reservation', 'Google Routes API'] },
      { from: 'Routing adapter', to: 'Google Routes API', label: 'one probe call' },
      { note: ['Routing adapter', 'Google Routes API'], text: 'The first success closes the breaker, so normal ranking is back within 60 s of recovery.' },
      { end: true },
    ],
  });
}

function dynBed() {
  return seq({
    parts: [['Crew A app', 'Container'], ['Crew B app', 'Container'], ['API and access control', 'Component'], ['Reservation', 'Component', 'accent'], ['Ranking', 'Component'], ['RapidMed database', 'PostgreSQL', 'db']],
    steps: [
      { from: 'Crew A app', to: 'API and access control', label: 'POST /reservations, Idempotency-Key kA' },
      { from: 'Crew B app', to: 'API and access control', label: 'POST /reservations, Idempotency-Key kB, within 100 ms' },
      { from: 'API and access control', to: 'Reservation', label: 'reserve(kA) and reserve(kB), one transaction each' },
      { from: 'Reservation', to: 'RapidMed database', label: 'A: insert reservation kA (ON CONFLICT DO NOTHING); UPDATE capacity SET held = held + 1 WHERE held < available', accent: true },
      { from: 'Reservation', to: 'RapidMed database', label: 'B: the same for kB; its UPDATE waits for A’s row lock' },
      { from: 'RapidMed database', to: 'Reservation', label: 'A: 1 row updated; COMMIT', reply: true },
      { from: 'RapidMed database', to: 'Reservation', label: 'B: re-checks held < available on the committed row: 0 rows updated', reply: true, accent: true },
      { self: 'Reservation', label: 'B: store the outcome “no bed” under kB; COMMIT' },
      { from: 'Reservation', to: 'API and access control', label: 'A: reserved. B: no bed', reply: true },
      { from: 'API and access control', to: 'Crew A app', label: '201 Created: the reservation', reply: true },
      { from: 'API and access control', to: 'Ranking', label: 'B: next-best hospital for the same request' },
      { from: 'Ranking', to: 'API and access control', label: 'the next-best hospital', reply: true },
      { from: 'API and access control', to: 'Crew B app', label: '409 Conflict “no bed”, with the next-best hospital (within 3 s)', reply: true, accent: true },
      { note: ['Crew A app', 'API and access control'], text: 'Crew A’s connection dropped before the 201 arrived, so its app sends the same request again.' },
      { from: 'Crew A app', to: 'API and access control', label: 'POST /reservations, Idempotency-Key kA (retry)' },
      { from: 'API and access control', to: 'Reservation', label: 'reserve(kA)' },
      { from: 'Reservation', to: 'RapidMed database', label: 'insert kA: conflict, so read the outcome stored under kA' },
      { from: 'RapidMed database', to: 'Reservation', label: 'reserved; nothing is updated', reply: true },
      { from: 'Reservation', to: 'API and access control', label: 'the same reservation', reply: true },
      { from: 'API and access control', to: 'Crew A app', label: '201: the same reservation; held is unchanged', reply: true, accent: true },
    ],
  });
}

function dynBreakGlass() {
  return seq({
    parts: [['Paramedic app', 'Container'], ['API and access control', 'Component'], ['Break-glass and audit', 'Component', 'accent'], ['Audit schema', 'PostgreSQL', 'db'], ['Sanad FHIR client', 'Adapter'], ['Sanad PHDMS', 'Mock, FHIR R4', 'ext']],
    steps: [
      { from: 'Paramedic app', to: 'API and access control', label: 'POST /summaries/break-glass: patient, incident, reason' },
      { self: 'API and access control', label: 'check the token, the role “paramedic” and that a reason is given' },
      { frame: 'break', label: 'no reason given', span: ['Paramedic app', 'Break-glass and audit'] },
      { from: 'API and access control', to: 'Paramedic app', label: '400 “reason required”; nothing is opened', reply: true },
      { end: true },
      { from: 'API and access control', to: 'Break-glass and audit', label: 'open(user, ambulance, patient, reason)' },
      { from: 'Break-glass and audit', to: 'Audit schema', label: 'INSERT the audit record, with the previous row’s hash, flagged for review; COMMIT', accent: true },
      { frame: 'break', label: 'the audit write fails', span: ['Paramedic app', 'Audit schema'] },
      { from: 'Break-glass and audit', to: 'API and access control', label: 'refused: no audit record', reply: true },
      { from: 'API and access control', to: 'Paramedic app', label: '503, fail closed: the app shows “summary unavailable”', reply: true },
      { end: true },
      { from: 'Break-glass and audit', to: 'Sanad FHIR client', label: 'summary(patient, purpose: emergency treatment)' },
      { self: 'Sanad FHIR client', label: 'cached for this incident? answer from the cache; else use a request slot kept for break-glass' },
      { from: 'Sanad FHIR client', to: 'Sanad PHDMS', label: 'GET AllergyIntolerance, Condition, MedicationStatement, with client credentials, user and purpose' },
      { from: 'Sanad PHDMS', to: 'Sanad FHIR client', label: 'FHIR R4 bundles', reply: true },
      { self: 'Sanad FHIR client', label: 'map to the internal summary; cache it, encrypted, until 24 h after handover' },
      { from: 'Sanad FHIR client', to: 'Break-glass and audit', label: 'emergency summary', reply: true },
      { from: 'Break-glass and audit', to: 'API and access control', label: 'the summary', reply: true },
      { from: 'API and access control', to: 'Paramedic app', label: '200 OK: the summary (within 3 s)', reply: true, accent: true },
    ],
  });
}

function dynOverride() {
  return seq({
    parts: [['Web portal (supervisor)', 'Container'], ['API and access control', 'Component'], ['Reservation', 'Component'], ['Notification', 'Component', 'accent'], ['Firebase Cloud Messaging', 'External system', 'ext'], ['Paramedic app', 'Container']],
    steps: [
      { from: 'Web portal (supervisor)', to: 'API and access control', label: 'POST /ambulances/{id}/commands: override to hospital H' },
      { from: 'API and access control', to: 'Reservation', label: 'move the reservation to H' },
      { self: 'Reservation', label: 'in one transaction: conditional write at H; release the old hold', accent: true },
      { note: ['Reservation', 'Notification'], text: 'If H has no free bed of the type, the transaction stops: the supervisor sees “no bed at H” and nothing is sent.' },
      { from: 'Reservation', to: 'Notification', label: 'enqueue the override, in the same transaction' },
      { self: 'Notification', label: 'insert the command “sent” and an outbox event; COMMIT' },
      { from: 'Reservation', to: 'API and access control', label: 'moved; command ID', reply: true },
      { from: 'API and access control', to: 'Web portal (supervisor)', label: '202 Accepted: command “sent”', reply: true },
      { from: 'Notification', to: 'Firebase Cloud Messaging', label: 'relay: wake-up with the event type and command ID only' },
      { from: 'Firebase Cloud Messaging', to: 'Paramedic app', label: 'wake-up [Web Push]' },
      { frame: 'alt', label: 'receipt within 8 s', span: ['Web portal (supervisor)', 'Paramedic app'] },
      { from: 'Paramedic app', to: 'API and access control', label: 'GET /inbox' },
      { from: 'API and access control', to: 'Paramedic app', label: 'command details: new hospital and route', reply: true },
      { from: 'Paramedic app', to: 'API and access control', label: 'POST /commands/{id}/delivered (automatic receipt)' },
      { from: 'API and access control', to: 'Notification', label: 'mark delivered' },
      { from: 'Notification', to: 'Web portal (supervisor)', label: 'SSE: “delivered”', accent: true },
      { from: 'Paramedic app', to: 'API and access control', label: 'the crew taps Acknowledge: POST /commands/{id}/ack' },
      { from: 'API and access control', to: 'Notification', label: 'mark acknowledged' },
      { from: 'Notification', to: 'Web portal (supervisor)', label: 'SSE: “acknowledged”' },
      { else: 'no receipt within 8 s: the crew is offline or the wake-up is late' },
      { from: 'Notification', to: 'Web portal (supervisor)', label: 'SSE: “not delivered”; the supervisor uses the radio', accent: true },
      { self: 'Notification', label: 'repeat the wake-up every 10 s; keep the command in the inbox' },
      { from: 'Paramedic app', to: 'API and access control', label: 'on reconnection or app start: GET /inbox, then the receipt (steps 10 to 14)' },
      { end: true },
    ],
  });
}

// ---------------------------------------------------------------- deployment view
function deployment() {
  let s = '';
  const o = { ns: 20.5, ts: 16.5, ds: 18.5 };
  const head = (w, name, type) => {
    const nl = wrap(name, w - 32, 21, true), tl = wrap(`«${type}»`, w - 32, 17.5);
    return { nl, tl, hh: 32 + (nl.length - 1) * 27 + 26 + (tl.length - 1) * 22 + 30 };
  };
  const node = (x, y, w, h, name, type) => {
    const { nl, tl } = head(w, name, type);
    let r = rect(x, y, w, h, { fill: '#FAFAF8', stroke: '#6E6E6A', sw: 2.5, rx: 4 }) + `<path d="M${x} ${y} l14 -14 h${w} l-14 14 M${x + w} ${y + h} l14 -14 v${-h}" fill="none" stroke="#6E6E6A" stroke-width="2.5"/>`;
    nl.forEach((l, i) => { r += t(x + 16, y + 32 + i * 27, l, { size: 21, bold: true, anchor: 'start' }); });
    const ty = y + 32 + (nl.length - 1) * 27 + 26;
    tl.forEach((l, i) => { r += t(x + 16, ty + i * 22, l, { size: 17.5, fill: GREY, anchor: 'start' }); });
    return r;
  };
  // a device node holding an execution environment holding one container
  const stack = (x, y, w, dev, devType, env, envType, mk) => {
    const hD = head(w, dev, devType).hh, hE = head(w - 48, env, envType).hh;
    const ey = y + hD, by = ey + hE;
    const b = mk(x + 48, by, w - 96);
    const eh = b.b + 22 - ey, dh = ey + eh + 22 - y;
    return { s: node(x, y, w, dh, dev, devType) + node(x + 24, ey, w - 48, eh, env, envType) + b.s, b, bottom: y + dh, x, y, w, h: dh };
  };
  const lx = 24, lw = 360;
  const ws = stack(lx, 40, lw, 'Hospital and dispatch workstations', 'device: desktop PC', 'Web browser', 'execution environment', (x, y, w) => box(x, y, w, 'Web portal', 'single-page app', null, o));
  const amb = stack(lx, ws.bottom + 90, lw, 'Ambulance computer', 'device: tablet or laptop in each ambulance, on mobile data', 'Chromium-based browser', 'execution environment', (x, y, w) => box(x, y, w, 'Paramedic app', 'PWA, installed from the host', 'Service worker; IndexedDB store encrypted per user (Web Crypto)', o));
  s += ws.s + amb.s;
  const hx = 540, hw = 520, h1 = 40;
  const hH = head(hw, 'Demonstration host', 'virtual machine: Ubuntu 24.04 LTS, always on').hh;
  const dY = h1 + hH;
  const hDk = head(hw - 48, 'Docker Engine', 'execution environment; services from one Compose file').hh;
  const cx = hx + 48, cw = hw - 96;
  const proxy = box(cx, dY + hDk, cw, 'Reverse proxy', 'container: Caddy', 'TLS on port 443; serves the app and portal files; forwards /api and /events', o);
  const eng = box(cx, proxy.b + 52, cw, 'Dispatch and routing engine', 'container: Node.js 24, one instance', 'Docker restarts it if the process exits; /health is polled every 30 s', { ...o, accent: true, minH: 170 });
  const db = box(cx + 84, eng.b + 52, cw - 168, 'RapidMed database', 'container: PostgreSQL 17, persistent volume', 'Nightly pg_dump, copied off the host', { ...o, kind: 'db' });
  const mw2 = (cw - 20) / 2, my = db.b + 46;
  const mo = { ...o, ds: 18, kind: 'ext' };
  const mh = Math.max(hOf(mw2, 'Sanad mock', 'container, test and demo', 'Synthea patients; counts requests', mo), hOf(mw2, 'Routes mock', 'container, test only', 'Fixed delay, or fails on command', mo));
  const sm = box(cx, my, mw2, 'Sanad mock', 'container, test and demo', 'Synthea patients; counts requests', { ...mo, minH: mh });
  const rm = box(cx + mw2 + 20, my, mw2, 'Routes mock', 'container, test only', 'Fixed delay, or fails on command', { ...mo, minH: mh });
  const dkH = sm.b + 24 - dY, hostH = dY + dkH + 24 - h1;
  s += node(hx, h1, hw, hostH, 'Demonstration host', 'virtual machine: Ubuntu 24.04 LTS, always on');
  s += node(hx + 24, dY, hw - 48, dkH, 'Docker Engine', 'execution environment; services from one Compose file');
  s += proxy.s + eng.s + db.s + sm.s + rm.s;
  s += arrow([[proxy.cx, proxy.b], [proxy.cx, eng.y - 3]], { text: 'HTTP', x: proxy.cx + 12, y: proxy.b + 32, anchor: 'start', size: 18.5 });
  s += arrow([[db.cx, eng.b], [db.cx, db.y - 3]], { text: 'SQL, port 5432', x: db.cx + 12, y: eng.b + 32, anchor: 'start', size: 18.5 });
  s += arrow([[sm.x + 30, eng.b], [sm.x + 30, sm.y - 3]], null);
  s += arrow([[rm.r - 30, eng.b], [rm.r - 30, rm.y - 3]], null, { dash: true });
  // right column: Google Cloud beside the engine, GitHub below it
  const gx = 1180, gw = 290;
  const y1 = eng.y + 40, y2 = eng.b - 28;
  const hG = head(gw, 'Google Cloud', 'external provider').hh;
  const rH = hOf(gw - 60, 'Google Routes API', 'external system', null, { ...o, kind: 'ext' });
  const ro = box(gx + 30, y1 - rH / 2, gw - 60, 'Google Routes API', 'external system', null, { ...o, kind: 'ext' });
  const fc = box(gx + 30, ro.b + 20, gw - 60, 'Firebase Cloud Messaging', 'external system', null, { ...o, kind: 'ext' });
  if (y2 < fc.y + 12 || y2 > fc.b - 12) console.error('WARN deployment: FCM arrow misses the box', y2, fc.y, fc.b);
  const g1 = ro.y - hG, gH = fc.b + 24 - g1;
  s += node(gx, g1, gw, gH, 'Google Cloud', 'external provider');
  s += ro.s + fc.s;
  const gh1 = g1 + gH + 70;
  const hGh = head(gw, 'GitHub', 'external provider').hh;
  const gh = box(gx + 30, gh1 + hGh, gw - 60, 'Actions', 'CI', 'Builds and tests each push; checks module dependencies', { ...o, kind: 'ext' });
  s += node(gx, gh1, gw, gh.b + 24 - gh1, 'GitHub', 'external provider') + gh.s;
  const gap = (lx + lw + 14 + hx) / 2;
  const wy = Math.min(Math.max(ws.b.cy, proxy.y + 30), proxy.cy - 10);
  s += arrow([[ws.b.r, wy], [proxy.x - 3, wy]], { text: 'HTTPS 443', x: gap, y: wy - 12, size: 18.5 });
  const ay = proxy.cy + 34;
  s += arrow([[amb.b.r, amb.b.y + 44], [gap, amb.b.y + 44], [gap, ay], [proxy.x - 3, ay]], { text: 'HTTPS 443 over mobile data', x: gap - 12, y: (ws.bottom + amb.y - 14) / 2 + 8, anchor: 'end', width: 330, size: 18.5 });
  const mid = (hx + hw + 14 + gx) / 2;
  s += arrow([[eng.r, y1], [ro.x - 3, y1]], { text: 'HTTPS', x: mid, y: y1 - 12, size: 18.5 });
  s += arrow([[eng.r, y2], [fc.x - 3, y2]], { text: 'HTTPS', x: mid, y: y2 - 12, size: 18.5 });
  const py = Math.max(h1 + hostH, amb.bottom, gh.b + 24) + 56;
  s += arrow([[fc.x, fc.b - 22], [mid, fc.b - 22], [mid, py], [lx + lw / 2, py], [lx + lw / 2, amb.bottom + 3]], { text: 'Wake-up: Web Push, through the browser’s push service', x: (lx + lw / 2 + mid) / 2, y: py - 12, width: 700, size: 18.5 });
  const ly = py + 40;
  const L = legend(14, ly, W - 28, [['container', 'Container deployed on a node'], ['accent', 'The container most ASRs depend on'], ['db', 'Database container with a persistent volume'], ['ext', 'External system, or a mock of one'], ['node', 'Node: device, virtual machine or runtime'], ['arrow', 'Network connection [protocol and port]'], ['arrowdash', 'Connection in the test configuration only']]);
  s += L.s;
  return svg(ly + L.h + 16, s);
}

// ---------------------------------------------------------------- data view
function data() {
  let s = '';
  const FSZ = 19.5, RH = 26;
  const ent = (x, y, w, name, fields, o = {}) => {
    const h = 46 + fields.length * RH + 12;
    let r = rect(x, y, w, h, { rx: 4, stroke: o.accent ? BLUE : EDGE, sw: o.accent ? 3.2 : 2.2, fill: '#fff' });
    r += `<rect x="${x}" y="${y}" width="${w}" height="40" fill="${o.accent ? TINT : '#EFEFEB'}" stroke="${o.accent ? BLUE : EDGE}" stroke-width="${o.accent ? 3.2 : 2.2}"/>`;
    r += t(x + 12, y + 28, name, { size: 21, bold: true, anchor: 'start', fill: o.accent ? BLUE : TXT });
    fields.forEach((f, i) => {
      const pk = f.startsWith('*'), fk = f.startsWith('>');
      const txt = (pk ? 'PK ' : fk ? 'FK ' : '') + f.replace(/^[*>]/, '');
      if (txt.length * FSZ * (pk ? CWB : CW) > w - 18) warn('field too wide:', name, txt);
      r += t(x + 12, y + 68 + i * RH, txt, { size: FSZ, anchor: 'start', fill: pk ? TXT : '#2A2A2A', bold: pk });
    });
    return { r, h, x, y, w, b: y + h, rr: x + w };
  };
  const grp = (x, y, w, h, l) => rect(x, y, w, h, { fill: 'none', stroke: '#9A9A96', dash: '12 8', rx: 12, sw: 2.2 }) + t(x + 14, y + 28, l, { size: 19.5, bold: true, fill: GREY, anchor: 'start' });
  const note = (x, y, w, text) => wrap(text, w, 18.5).map((l, i) => t(x, y + i * 23, l, { size: 18.5, fill: GREY, anchor: 'start' })).join('');
  const cols = [14, 518, 1022], gw = 464, ew = 432, pad = 16;
  const E = {};
  const G = [];
  let y = 16;
  let gy = y; y += 46;
  E.hosp = ent(cols[0] + pad, y, ew, 'hospital', ['*hospital_id', 'name, location (lat, lon), active']); y = E.hosp.b + 36;
  E.cap = ent(cols[0] + pad, y, ew, 'bed_capacity', ['*hospital_id, bed_type', 'available (set by the coordinator)', 'held (active holds)', 'updated_at, updated_by'], { accent: true }); y = E.cap.b + 36;
  E.res = ent(cols[0] + pad, y, ew, 'reservation', ['*reservation_id', 'idempotency_key (unique)', '>hospital_id, bed_type', 'incident_id (ID only)', 'outcome: reserved | no bed', 'status: held | released |', '\u00a0\u00a0expired | moved', 'expires_at'], { accent: true }); y = E.res.b + 18;
  G.push([cols[0], gy, gw, y - gy, 'reservation schema: Reservation']); y += 22;
  gy = y; y += 46;
  E.out = ent(cols[0] + pad, y, ew, 'outbox_event', ['*event_id', 'type, subject_id', 'created_at, published_at']); y = E.out.b + 20;
  E.cmd = ent(cols[0] + pad, y, ew, 'command', ['*command_id', 'ambulance_id (ID only), type, payload', 'status: sent | delivered |', '\u00a0\u00a0acknowledged | not delivered', 'sent_at, delivered_at, acked_at'], { accent: true }); y = E.cmd.b + 20;
  E.push = ent(cols[0] + pad, y, ew, 'push_registration', ['*device_id', 'ambulance_id (ID only)', 'registration (from FCM)', 'updated_at']); y = E.push.b + 18;
  G.push([cols[0], gy, gw, y - gy, 'notify schema: Notification']);
  y = 16; gy = y; y += 46;
  E.inc = ent(cols[1] + pad, y, ew, 'incident', ['*incident_id (client UUID)', 'ambulance_id (ID only)', 'patient_ref (Sanad ID; may be empty)', 'triage_level, opened_at', 'handed_over_at']); y = E.inc.b + 36;
  E.vit = ent(cols[1] + pad, y, ew, 'vitals_entry', ['*entry_id (client UUID)', 'device_id, device_seq', '>incident_id', 'recorded_at, recorded_by', 'values, supersedes'], { accent: true }); y = E.vit.b + 18;
  G.push([cols[1], gy, gw, y - gy, 'ingest schema: Vitals ingest']); y += 22;
  gy = y; y += 46;
  E.epi = ent(cols[1] + pad, y, ew, 'episode_summary', ['*patient_ref, incident_id', 'summary (encrypted)', 'fetched_at', 'purge_at (24 h after handover)']); y = E.epi.b + 20;
  E.quo = ent(cols[1] + pad, y, ew, 'route_quota', ['*month', 'billed_elements', 'limit_share (proposed 90%)']); y = E.quo.b + 30;
  s += note(cols[1] + pad, y, ew, 'The travel-time cache and the breaker state are kept in memory only (ADR-004).'); y += 2 * 23 + 10;
  G.push([cols[1], gy, gw, y - gy, 'sanad and routing schemas: adapters']);
  y = 16; gy = y; y += 46;
  E.amb = ent(cols[2] + pad, y, ew, 'ambulance', ['*ambulance_id', 'call_sign, status']); y = E.amb.b + 36;
  E.pos = ent(cols[2] + pad, y, ew, 'position', ['*ambulance_id, at', '>ambulance_id', 'lat, lon']); y = E.pos.b + 20;
  E.usr = ent(cols[2] + pad, y, ew, 'user_account', ['*user_id', 'role, hospital_id (ID only)', 'password_hash']); y = E.usr.b + 20;
  E.dev = ent(cols[2] + pad, y, ew, 'device', ['*device_id', 'ambulance_id (ID only)', 'keys_revoked_at']); y = E.dev.b + 18;
  G.push([cols[2], gy, gw, y - gy, 'fleet and access schemas']); y += 22;
  gy = y; y += 46;
  E.aud = ent(cols[2] + pad, y, ew, 'audit_record', ['*seq', 'at, request_id', 'user_id, ambulance_id', 'patient_ref, reason', 'flagged_for_review', 'prev_hash, hash'], { accent: true }); y = E.aud.b + 30;
  s += note(cols[2] + pad, y, ew, 'A separate role owns this schema. The engine’s role may only INSERT and SELECT; triggers reject UPDATE, DELETE and TRUNCATE.'); y += 3 * 23 + 10;
  G.push([cols[2], gy, gw, y - gy, 'audit schema: Break-glass and audit']);
  for (const g of G) s += grp(...g);
  for (const k in E) s += E[k].r;
  s += arrow([[E.cap.x + 120, E.cap.y], [E.cap.x + 120, E.hosp.b + 3]], null);
  s += arrow([[E.res.x + 120, E.res.y], [E.res.x + 120, E.cap.b + 3]], null);
  s += arrow([[E.vit.x + 120, E.vit.y], [E.vit.x + 120, E.inc.b + 3]], null);
  s += arrow([[E.pos.x + 120, E.pos.y], [E.pos.x + 120, E.amb.b + 3]], null);
  const iy = E.res.y + 68 + 3 * RH - 6;
  const gx2 = (cols[0] + gw + cols[1]) / 2;
  s += arrow([[E.res.rr, iy], [gx2, iy], [gx2, E.inc.y + 30], [E.inc.x - 3, E.inc.y + 30]], null, { dash: true });
  const ly = Math.max(...G.map(g => g[1] + g[3])) + 30;
  const L = legend(14, ly, W - 28, [['table', 'Entity (table); PK primary key, FK foreign key'], ['accent', 'Entity that carries an ASR (ASR-1, 2, 3, 6)'], ['boundary', 'Schema owned by one module'], ['arrow', 'Foreign key inside one schema'], ['arrowdash', 'Reference by ID across schemas (one drawn)']]);
  s += L.s;
  return svg(ly + L.h + 16, s);
}


// ---------------------------------------------------------------- interface map (section 4)
function ifaces() {
  let s = '';
  const PD = { accent: true };                       // interfaces that carry patient data
  const o1 = { ns: 21, ts: 17, ds: 18.5 };
  // row 1: the monitor, the two clients, and FCM
  const r1 = 16;
  const mon = box(20, r1, 230, 'Health monitor', 'Outside process', 'Polls /health every 30 s; alerts the team', { ...o1, kind: 'ext' });
  const portal = box(290, r1, 300, 'Web portal', 'Container: single-page app', 'Hospital view and dispatch view', o1);
  const app = box(630, r1, 290, 'Paramedic app', 'Container: PWA', 'Records offline; sends entries in order; command inbox', o1);
  const rh = Math.max(mon.h, portal.h, app.h);
  const M = box(20, r1, 230, 'Health monitor', 'Outside process', 'Polls /health every 30 s; alerts the team', { ...o1, kind: 'ext', minH: rh });
  const P = box(290, r1, 300, 'Web portal', 'Container: single-page app', 'Hospital view and dispatch view', { ...o1, minH: rh });
  const A = box(630, r1, 290, 'Paramedic app', 'Container: PWA', 'Records offline; sends entries in order; command inbox', { ...o1, minH: rh });
  const ex = 1190, ew = 296, eo = { ...o1, kind: 'ext' };
  const F = box(ex, r1, ew, 'Firebase Cloud Messaging', 'External system (Google)', 'Delivers wake-ups to the app', { ...eo, minH: rh });
  s += M.s + P.s + A.s + F.s;
  // the engine
  const by = M.b + 130;
  const api = box(40, by + 30, 860, 'API and access control', null, 'Sign-in, the REST endpoints of Table 10 and the event stream; checks the token, role and device on every request', { ns: 21, ds: 18.5 });
  const ay = api.b + 60;
  const adw = 310, adx = 590;
  const ad = [['FCM adapter', 'Push port', 'sendWakeUp(registration, event)'], ['Routing adapter', 'Travel-time port', 'travelTimes(origin, hospitals)'], ['Sanad FHIR client', 'Patient-summary port', 'getSummary(request); setPurgeTime(incident, at)']];
  const aho = { ns: 20.5, ts: 17, ds: 17.5 };
  const ah = Math.max(...ad.map(([n, p, d]) => hOf(adw, n, p, d, aho)));
  const AD = ad.map(([n, p, d], i) => box(adx, ay + i * (ah + 40), adw, n, p, d, { ...aho, minH: ah, accent: i === 2 }));
  const modsB = AD[2].b;
  const mods = box(40, ay, 480, 'Six domain modules', 'Components (Figure 3)', 'Vitals ingest, Ranking, Reservation, Fleet tracking, Notification, and Break-glass and audit. Each calls an outside service only through a port.', { ns: 21, ts: 17, ds: 18.5, minH: modsB - ay });
  const bb = modsB + 92;
  s += rect(20, by, 900, bb - by, { fill: 'none', stroke: '#9A9A96', dash: '12 8', rx: 14, sw: 2.5 });
  s += t(902, bb - 46, 'Dispatch and routing engine', { size: 20, bold: true, fill: GREY, anchor: 'end' });
  s += t(902, bb - 20, '[container: Node.js 24, NestJS]', { size: 20, bold: true, fill: GREY, anchor: 'end' });
  s += api.s + mods.s + AD.map(a => a.s).join('');
  // inside the engine (unlabelled calls)
  s += arrow([[mods.cx, api.b], [mods.cx, mods.y - 3]], null);
  AD.forEach(a => { s += arrow([[mods.r, a.cy], [a.x - 3, a.cy]], null, { accent: false }); });
  // database below
  const db = box(140, bb + 120, 380, 'RapidMed database', 'Container: PostgreSQL 17', 'One schema per module; insert-only audit schema', { kind: 'db', ns: 21, ts: 17, ds: 18.5 });
  s += db.s;
  // externals beside their adapters
  const R = box(ex, AD[1].cy - hOf(ew, 'Google Routes API', 'External system (Google)', 'Route matrix: coordinates in, travel times out', eo) / 2, ew, 'Google Routes API', 'External system (Google)', 'Route matrix: coordinates in, travel times out', eo);
  const S = box(ex, AD[2].cy - hOf(ew, 'Sanad PHDMS', 'External system; a mock during the course', 'Emergency summaries over FHIR R4, within a rate limit', eo) / 2, ew, 'Sanad PHDMS', 'External system; a mock during the course', 'Emergency summaries over FHIR R4, within a rate limit', eo);
  s += R.s + S.s;
  // I1 to I8
  const L = (text, x, y, anchor = 'start', width = 230, o = {}) => ({ text, x, y, anchor, width, size: 18.5, ...o });
  const top = api.y - 3;
  s += arrow([[M.cx - 40, M.b], [M.cx - 40, top]], L('I7 Polls health [HTTPS]', M.cx - 28, M.b + 40, 'start', 150));
  const p1 = P.x + 36, p2 = P.r - 40;
  s += arrow([[p1, P.b], [p1, top]], L('I2 Calls the portal API [HTTPS, JSON]', p1 + 12, P.b + 40, 'start', 170), PD);
  s += arrow([[p2, P.b], [p2, top]], L('I3 Opens the event stream [SSE]', p2 + 12, P.b + 40, 'start', 150));
  s += arrow([[A.cx + 60, A.b], [A.cx + 60, top]], L('I1 Calls the app API [HTTPS, JSON]', A.cx + 72, A.b + 40, 'start', 150), PD);
  // wake-up: FCM delivers to the app
  s += arrow([[F.x, A.cy], [A.r + 3, A.cy]], L('Wake-up [Web Push]', (F.x + A.r) / 2, A.cy - 14, 'middle', 240));
  // I4: FCM adapter to FCM
  const fx = F.cx;
  s += arrow([[AD[0].r, AD[0].cy], [fx, AD[0].cy], [fx, F.b + 3]], L('I4 Sends wake-ups [FCM HTTP v1 API]', fx - 14, (AD[0].cy + F.b) / 2 - 10, 'end', 220));
  s += arrow([[AD[1].r, AD[1].cy], [R.x - 3, AD[1].cy]], L('I5 Gets travel times [HTTPS, JSON]', (AD[1].r + R.x) / 2, AD[1].cy - 40, 'middle', 230));
  s += arrow([[AD[2].r, AD[2].cy], [S.x - 3, AD[2].cy]], L('I6 Reads summaries [FHIR R4 batch, SMART token]', (AD[2].r + S.x) / 2, AD[2].cy - 64, 'middle', 230), PD);
  s += arrow([[db.cx, mods.b], [db.cx, db.y - 3]], L('I8 Reads and writes [SQL]', db.cx + 14, bb + 62, 'start', 300), PD);
  const ly = Math.max(db.b, S.b) + 40;
  const Lg = legend(14, ly, W - 28, [['container', 'Container, or a component inside the engine'], ['accent', 'The one adapter whose interface carries patient data'], ['ext', 'External system or outside process'], ['db', 'Database container'], ['arrowblue', 'Interface that carries patient data'], ['arrow', 'Interface with no patient data'], ['boundary', 'Container boundary (the engine)']]);
  s += Lg.s;
  return svg(ly + Lg.h + 16, s);
}

// Figure 11: risk map (Section 7.1). Likelihood and impact are the team's assessment; the risks are those of Table 16, R-1 to R-12.
function risks() {
  let s = '';
  const R = [ // [id, short label, likelihood, impact]  (H, M, L)
    ['R-1', 'Single-process blast radius', 'M', 'M'],
    ['R-2', 'Break-glass fails closed', 'L', 'H'],
    ['R-3', 'Sanad offline or refuses break-glass', 'H', 'H'],
    ['R-4', 'Real Sanad’s blockchain latency', 'M', 'H'],
    ['R-5', 'Cached data on an offline shared tablet', 'M', 'H'],
    ['R-6', 'FCM wake-up late or dropped', 'M', 'M'],
    ['R-7', 'A hung engine stays down', 'L', 'H'],
    ['R-8', 'An estimate picks a slower hospital', 'M', 'M'],
    ['R-9', 'Over-commitment and stale holds', 'H', 'M'],
    ['R-10', 'A restart empties the limiter and timers', 'M', 'M'],
    ['R-11', 'Per-device numbering stalls the outbox', 'M', 'M'],
    ['R-12', 'Our reading of the law may be wrong', 'M', 'H'],
  ];
  const sev = (l, i) => { const v = { L: 1, M: 2, H: 3 }; const p = v[l] * v[i]; return p >= 6 ? 'H' : p >= 3 ? 'M' : 'L'; };
  const LV = ['H', 'M', 'L'], IV = ['L', 'M', 'H'];
  const name = { H: 'High', M: 'Medium', L: 'Low' };
  const x0 = 196, cw = 430, top = 70, pad = 14, cs = 19.5;
  const chipW = cw - 2 * pad;
  // a chip: the risk's number in bold, then its short label, wrapped inside the chip
  const chip = (x, y, id, label, accent) => {
    const lines = wrap(id + ' ' + label, chipW - 26, cs);
    const h = 16 + lines.length * (cs + 6);
    let c = rect(x, y, chipW, h, { rx: 9, sw: accent ? 2.6 : 2, stroke: accent ? BLUE : EDGE });
    lines.forEach((l, k) => {
      const yy = y + 10 + cs + k * (cs + 6);
      if (k === 0) {
        const rest = l.slice(id.length);
        c += `<text x="${x + 13}" y="${yy}" font-size="${cs}" text-anchor="start" fill="${TXT}"><tspan font-weight="700" fill="${accent ? BLUE : TXT}">${esc(id)}</tspan>${esc(rest)}</text>`;
      } else c += t(x + 13, yy, l, { size: cs, anchor: 'start' });
    });
    return { s: c, h };
  };
  // row heights from the tallest cell in each row
  const cellH = {};
  for (const l of LV) for (const i of IV) {
    let h = pad;
    for (const r of R.filter(r => r[2] === l && r[3] === i)) h += chip(0, 0, r[0], r[1]).h + 10;
    cellH[l + i] = Math.max(h + pad - 10, 96);
  }
  const rowH = Object.fromEntries(LV.map(l => [l, Math.max(...IV.map(i => cellH[l + i]))]));
  // column heads
  IV.forEach((i, c) => { s += t(x0 + c * cw + cw / 2, top - 22, `${name[i]} impact`, { size: 22, bold: true, fill: GREY }); });
  let y = top;
  for (const l of LV) {
    const h = rowH[l];
    s += t(x0 - 22, y + h / 2 - 4, name[l], { size: 22, bold: true, fill: GREY, anchor: 'end' });
    s += t(x0 - 22, y + h / 2 + 22, 'likelihood', { size: 19.5, fill: GREY, anchor: 'end' });
    IV.forEach((i, c) => {
      const x = x0 + c * cw, sv = sev(l, i);
      const st = sv === 'H' ? { fill: TINT, stroke: BLUE, sw: 3.5 } : sv === 'M' ? { fill: SOFT } : {};
      s += rect(x, y, cw, h, { rx: 0, ...st });
      let yy = y + pad;
      const here = R.filter(r => r[2] === l && r[3] === i);
      for (const r of here) { const ch = chip(x + pad, yy, r[0], r[1], sv === 'H'); s += ch.s; yy += ch.h + 10; }
      if (!here.length) s += t(x + cw / 2, y + h / 2 + 7, 'none', { size: 19.5, italic: true, fill: '#8A8A86' });
    });
    y += h;
  }
  const Lg = legend(14, y + 34, W - 28, [['cellhigh', 'High severity: both ratings at least medium, one high'], ['cellmed', 'Medium severity'], ['chip', 'A risk, by its number in Table 16'], ['celllow', 'Low severity']]);
  s += Lg.s;
  return svg(y + 34 + Lg.h + 16, s);
}

const figs = { style, container, component, d1_routing: dynRouting, d2_bed: dynBed, d3_breakglass: dynBreakGlass, d4_override: dynOverride, deployment, data, interfaces: ifaces, risks };

(async () => {
  fs.mkdirSync(`${__dirname}/figs`, { recursive: true });
  const only = process.argv[2];
  const browser = await chromium.launch();
  const pg = await browser.newPage({ deviceScaleFactor: 2 });
  for (const [k, f] of Object.entries(figs)) {
    if (only && k !== only) continue;
    const v = f();
    fs.writeFileSync(`${__dirname}/figs/${k}.svg`, v);
    const w = +v.match(/width="(\d+)"/)[1], h = +v.match(/height="(\d+)"/)[1];
    await pg.setViewportSize({ width: w, height: h });
    await pg.setContent(`<html><body style="margin:0">${v}</body></html>`);
    await pg.screenshot({ path: `${__dirname}/figs/${k}.png`, clip: { x: 0, y: 0, width: w, height: h } });
    console.log('rendered', k, w, h, 'aspect', (h / w).toFixed(2));
  }
  await browser.close();
})();
