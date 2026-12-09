/* Read the Manpower Google Sheet export (.xlsx) and turn it into planner data.
 *
 * One file, two homes:
 *  - the page: the "Pull from sheet" button (Google Drive connector, or a picked .xlsx file);
 *  - Node:     node src/extract.js <sheet.xlsx> <seed.json> <plans.json> [drive modifiedTime]
 *              (called by src/sync.py; writes the base data and Plans A/B/C found in the sheet).
 *
 * The base data comes from the main S2 tab ("plan A 2026-2027 S2+ B38"; was "2026-2027 S2+ B38" until Dec 2026).
 * Every other visible tab built the same way whose G26 note starts with "Plan <letter>" becomes its own plan.
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------ xlsx reader (zip + XML, no libraries) */
  const td = new TextDecoder('utf-8');
  function unzipIndex(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('not_xlsx');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('not_xlsx');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
      const lnl = dv.getUint16(off + 26, true), lxl = dv.getUint16(off + 28, true);
      const start = off + 30 + lnl + lxl;
      files[name] = { method, data: u8.subarray(start, start + csize) };
      p += 46 + nl + xl + cl;
    }
    return files;
  }
  async function inflateRaw(data) {
    if (typeof DecompressionStream === 'undefined') throw new Error('no_inflate');
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([data]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  const unesc = s => s.replace(/&(lt|gt|amp|quot|apos|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
    const l = e.toLowerCase();
    if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'amp') return '&'; if (l === 'quot') return '"'; if (l === 'apos') return "'";
    return String.fromCodePoint(l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
  });
  const attr = (tag, a) => { const m = new RegExp('\\s' + a + '="([^"]*)"').exec(tag); return m ? unesc(m[1]) : null; };
  const textOf = xml => { let s = ''; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g; let m; while ((m = re.exec(xml))) s += m[1] ? unesc(m[1]) : ''; return s; };
  // Remove phonetic runs (<rPh>) before reading rich text, as Excel and openpyxl do.
  const siText = xml => textOf(xml.replace(/<rPh[\s\S]*?<\/rPh>/g, ''));
  function colNum(ref) { let c = 0; for (const ch of ref) { const k = ch.charCodeAt(0); if (k < 65 || k > 90) break; c = c * 26 + (k - 64); } return c; }

  async function readXlsx(buf, inflate) {
    inflate = inflate || inflateRaw;
    const files = unzipIndex(buf);
    const get = async name => {
      const f = files[name];
      if (!f) return null;
      return td.decode(f.method === 0 ? f.data : await inflate(f.data));
    };
    const wbx = await get('xl/workbook.xml');
    if (!wbx) throw new Error('not_xlsx');
    const rels = (await get('xl/_rels/workbook.xml.rels')) || '';
    const target = {};
    (rels.match(/<Relationship\b[^>]*>/g) || []).forEach(r => { target[attr(r, 'Id')] = attr(r, 'Target'); });
    const ssx = await get('xl/sharedStrings.xml');
    const shared = ssx ? (ssx.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map(siText) : [];
    const sheets = {}, order = [];
    for (const tag of wbx.match(/<sheet\b[^>]*>/g) || []) {
      const name = attr(tag, 'name'), state = attr(tag, 'state') || 'visible';
      let path = target[attr(tag, 'r:id')] || '';
      path = path.startsWith('/') ? path.slice(1) : 'xl/' + path.replace(/^\.\//, '');
      order.push(name);
      sheets[name] = { name, state, path, cells: null };
    }
    const load = async sh => {
      const xml = (await get(sh.path)) || '';
      const cells = new Map();
      let maxRow = 0, maxCol = 0;
      const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let m;
      while ((m = re.exec(xml))) {
        const head = '<c' + m[1] + '>', body = m[2] || '';
        const ref = attr(head, 'r');
        if (!ref) continue;
        const col = colNum(ref), row = parseInt(ref.replace(/^[A-Z]+/, ''), 10);
        if (row > maxRow) maxRow = row;
        if (col > maxCol) maxCol = col;
        const tp = attr(head, 't') || 'n';
        let v = null;
        if (tp === 'inlineStr') v = textOf(body);
        else {
          const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (vm) {
            const raw = unesc(vm[1]);
            if (tp === 's') v = shared[+raw];
            else if (tp === 'str' || tp === 'e') v = raw;
            else if (tp === 'b') v = raw === '1';
            else v = Number(raw);
          }
        }
        if (v !== null && v !== undefined) cells.set(row * 20000 + col, v);
      }
      sh.cells = cells; sh.maxRow = maxRow; sh.maxCol = maxCol;
    };
    for (const name of order) await load(sheets[name]);
    return {
      names: order,
      sheet(name) {
        const sh = sheets[name];
        if (!sh) throw new Error('missing_sheet:' + name);
        return { name, state: sh.state, max_row: sh.maxRow, max_column: sh.maxCol, cell: (r, c) => { const v = sh.cells.get(r * 20000 + c); return v === undefined ? null : v; } };
      },
      has: name => !!sheets[name],
      state: name => sheets[name] && sheets[name].state,
    };
  }

  /* ------------------------------------------------------------ helpers (mirror the old Python rules) */
  const S = v => v === null || v === undefined ? '' : (typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v)).trim();
  function pyRound(x, nd) { // round half to even, like Python
    const f = Math.pow(10, nd || 0), y = x * f, r = Math.round(y);
    const out = (Math.abs(y % 1) === 0.5) ? (r % 2 === 0 ? r : r - 1) : r;
    return out / f;
  }
  function num(v, d = 0) {
    if (v === null || v === undefined || S(v) === '') return d;
    const f = typeof v === 'number' ? v : (typeof v === 'boolean' ? +v : Number(S(v)));
    if (!isFinite(f)) return d;
    return Number.isInteger(f) ? f : Number(f.toFixed(2));
  }
  const code = v => S(v).replace(/\s+/g, '').toUpperCase();
  const startsAny = (s, arr) => arr.some(a => s.startsWith(a));
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const cmpTuple = (a, b) => { for (let i = 0; i < a.length; i++) { const c = cmp(a[i], b[i]); if (c) return c; } return 0; };
  function hash(str) { // cyrb53 → 12 hex chars; stable content version, same in Node and the browser
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
  }
  function canon(v) { // JSON with sorted keys
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }

  const MAIN_S2 = 'plan A 2026-2027 S2+ B38', MAIN_S1 = ' 2026-2027 S1+ B37';
  const PLACEHOLDER = /(instructor\s*0|instuctor|lab tech|safety instructor)/i;
  // Names are not kept in this (public) code. The private config maps short names in the sheet to trainer ids
  // ({ alias }), fixes departments ({ dept }) and sets reduced weekly limits ({ limits }). It comes from
  // data/extract-config.json (Node) or from the signed-in database / private build (page): window.__EXTRACT_CONFIG__.
  const conf = () => root.__EXTRACT_CONFIG__ || {};
  const SKIP_NAMES = new Set(['cc', '', '#n/a']);
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  /* ------------------------------------------------------------ date helpers */
  const iso = d => d.toISOString().slice(0, 10);
  const D = s => new Date(s + 'T00:00:00Z');
  const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
  const TERM_WEEKS = 17;
  const INST = {
    '2425S2': '2025-01-12', '2526S1': '2025-08-24', '2526S2': '2026-01-11',
    '2627S1': '2026-08-23', '2627S2': '2027-01-17', '2728S1': '2027-08-22', '2728S2': '2028-01-09',
    '2829S1': '2028-08-20',
  };
  const term = start => { const s = D(start); return { start: iso(s), end: iso(addDays(s, TERM_WEEKS * 7 - 3)) }; };
  function cascade(prev, gap = 2) {
    const e = D(prev.end);
    const wd = (e.getUTCDay() + 6) % 7; // Python weekday(): Monday = 0
    const s = addDays(addDays(e, ((6 - wd) % 7) || 7), gap * 7);
    return term(iso(s));
  }

  /* ------------------------------------------------------------ one plan: S1 tab + one S2-style tab */
  function extractPlan(wb, s2Sheet, sheetModified) {
    const issues = [];
    const trainers = {}, lookup = {};
    const pretty = name => name.trim().split(/[.\s]+/).filter(Boolean).map(p => p.slice(0, 1).toUpperCase() + p.slice(1)).join(' ');
    function resolve(name, create = true, dept = '') {
      let n = S(name);
      if (SKIP_NAMES.has(n.toLowerCase())) return null;
      let k = n.toLowerCase();
      const alias = conf().alias || {};
      if (alias[k]) { n = alias[k]; k = n.toLowerCase(); }
      for (const v of [k, k.replace(/ /g, '.'), k.replace(/\./g, ' ')]) if (v in lookup) return lookup[v];
      if (!create) return null;
      const tid = n;
      trainers[tid] = { id: tid, name: pretty(n), dept, email: '', major: '', tasks: '', maxLoad: 25, status: 'inactive', notes: '' };
      for (const v of [k, k.replace(/ /g, '.'), k.replace(/\./g, ' ')]) lookup[v] = tid;
      return tid;
    }

    let ws = wb.sheet('Info');
    for (let r = 2; r <= ws.max_row; r++) {
      const name = S(ws.cell(r, 3));
      if (!name) continue;
      const tid = resolve(name, true, S(ws.cell(r, 4)));
      if (!tid) continue;
      const t = trainers[tid];
      t.tasks = S(ws.cell(r, 5));
      t.major = S(ws.cell(r, 8));
      const email = S(ws.cell(r, 7)), local = email.split('@')[0].toLowerCase();
      if (email && !email.includes(' ') && local === tid.toLowerCase()) t.email = email;
      else if (email && !PLACEHOLDER.test(name)) issues.push(`Info: email "${email}" does not match trainer "${name}" — left blank.`);
    }

    const roster = {};
    for (const sheet of [s2Sheet, MAIN_S1]) {
      ws = wb.sheet(sheet);
      roster[sheet] = new Map();
      for (let r = 33; r < 70; r++) {
        const name = S(ws.cell(r, 2)), dept = S(ws.cell(r, 3));
        if (!name || !['CC', 'ESL', 'TT', 'PPT'].includes(dept)) continue;
        const tid = resolve(name, true, dept);
        if (tid) roster[sheet].set(tid, [dept, num(ws.cell(r, 4), 25)]);
      }
    }
    for (const sheet of [MAIN_S1, s2Sheet]) {
      for (const [tid, [dept, planned]] of roster[sheet]) { trainers[tid].dept = dept; trainers[tid].maxLoad = planned || 25; }
    }

    ws = wb.sheet('Utilizations and tasks');
    for (let r = 2; r <= ws.max_row; r++) {
      const tid = resolve(ws.cell(r, 2), false);
      if (tid && !trainers[tid].tasks) trainers[tid].tasks = S(ws.cell(r, 7));
    }

    // ---- rooms
    const rooms = {};
    const FEAT = v => S(v).toLowerCase().startsWith('yes');
    const roomType = rid => startsAny(rid, ['GL', 'SL', 'FFL']) ? 'lab' : startsAny(rid, ['GW', 'FW', 'FFW']) ? 'workshop' : rid.startsWith('CIC') ? 'meeting' : 'classroom';
    ws = wb.sheet('Training venu Capacity');
    for (let r = 5; r <= ws.max_row; r++) {
      const rid = S(ws.cell(r, 2));
      if (!/^[A-Z]{2,3}\d/.test(rid)) continue;
      rooms[rid] = {
        id: rid, name: '', type: roomType(rid), capacity: num(ws.cell(r, 3), 25), ideal: 25, location: 'RPI', active: true,
        features: { projector: FEAT(ws.cell(r, 4)), clock: FEAT(ws.cell(r, 5)), pc: FEAT(ws.cell(r, 6)), speakers: FEAT(ws.cell(r, 7)) },
      };
    }
    ws = wb.sheet(s2Sheet);
    for (let r = 33; r < 60; r++) {
      const rid = S(ws.cell(r, 11));
      if (!rid) continue;
      if (!rooms[rid]) rooms[rid] = { id: rid, name: '', type: roomType(rid), capacity: num(ws.cell(r, 15), 25), ideal: 25, location: 'RPI', active: true, features: { projector: false, clock: false, pc: false, speakers: false } };
      const rec = rooms[rid];
      rec.name = S(ws.cell(r, 12));
      rec.ideal = num(ws.cell(r, 16), rec.ideal);
      if (rid.startsWith('SC2')) rec.type = 'classroom';
    }
    for (const [rid, t, ideal] of [['FFC01', 'classroom', 25], ['FFW01', 'workshop', 20], ['FFL01', 'lab', 25]]) {
      rooms[rid] = { id: rid, name: { classroom: 'SEP Classroom', workshop: 'SEP Workshop', lab: 'SEP Lab' }[t], type: t, capacity: 25, ideal, location: 'SEP', active: true, features: { projector: false, clock: false, pc: false, speakers: false } };
    }

    // ---- programs & courses
    const programs = [
      { id: 'ELM', name: 'Electromechanical', nameAr: 'الإلكتروميكانيكال', semesters: 4, location: 'RPI' },
      { id: 'ELT', name: 'ELT Program', nameAr: 'برنامج ELT', semesters: 2, location: 'SEP' },
    ];
    const courses = {};
    // Columns are found by their headings ("Instructor 01", "Room1"...): the sheet grows new instructor columns over time.
    const headerCols = (sh, hr, re, fallback) => {
      const cols = [];
      for (let c = 1; c <= 80; c++) if (re.test(S(sh.cell(hr, c)))) cols.push(c);
      return cols.length ? cols : fallback;
    };
    ws = wb.sheet('ELM v2 new plan');
    const elmInstr = headerCols(ws, 3, /^instructor\s*\d+/i, Array.from({ length: 16 }, (_, i) => 12 + i)); // fallback = the Dec 2026 layout
    const elmRooms = headerCols(ws, 3, /^room\s*\d+/i, [28, 29, 30]);
    let sem = 1;
    for (let r = 4; r < 40; r++) {
      const a = S(ws.cell(r, 1));
      if (!a) continue;
      if (/^(semester|sesmter)/i.test(a)) { sem++; continue; }
      const qualified = [];
      for (const c of elmInstr) { const tid = resolve(ws.cell(r, c)); if (tid && !qualified.includes(tid)) qualified.push(tid); }
      courses[code(a)] = {
        code: code(a), name: S(ws.cell(r, 2)), program: 'ELM', sem,
        lec: num(ws.cell(r, 3)), lab: num(ws.cell(r, 4)), ws: num(ws.cell(r, 5)), tut: num(ws.cell(r, 6)), contact: num(ws.cell(r, 7)), credit: num(ws.cell(r, 8)),
        prereq: code(ws.cell(r, 9)), kind: S(ws.cell(r, 10)) || 'Required', qualified,
        rooms: elmRooms.map(c => S(ws.cell(r, c))).filter(Boolean),
      };
    }
    ws = wb.sheet('ELTv2');
    const eltInstr = headerCols(ws, 2, /^instructor\s*\d+/i, [10, 11, 12, 13]);
    sem = 1;
    for (let r = 3; r < 17; r++) {
      const a = S(ws.cell(r, 1));
      if (!a) continue;
      if (a.toLowerCase() === 'total') { sem++; continue; }
      const qualified = [];
      for (const c of eltInstr) { const tid = resolve(ws.cell(r, c)); if (tid && !qualified.includes(tid)) qualified.push(tid); }
      courses[code(a)] = {
        code: code(a), name: S(ws.cell(r, 2)), program: 'ELT', sem,
        lec: num(ws.cell(r, 3)), lab: num(ws.cell(r, 4)), ws: num(ws.cell(r, 5)), tut: num(ws.cell(r, 6)), contact: num(ws.cell(r, 7)), credit: num(ws.cell(r, 8)),
        prereq: code(ws.cell(r, 9)), kind: 'Required', qualified, rooms: [],
      };
    }

    // ---- batches & term calendar (dates are not in the sheet: institutional defaults)
    // B37 S1 finishes inside S1 (training department, 29 Nov 2026): it never shows in S2; B37 S2 runs the whole S2.
    const b37s1 = Object.assign(term('2026-10-04'), { end: '2027-01-14' });
    const batches = [
      { id: 'ELM34', name: 'ELM 34', program: 'ELM', trainees: 73, location: 'RPI', status: 'active', terms: { 1: term(INST['2425S2']), 2: term(INST['2526S1']), 3: term(INST['2526S2']), 4: term(INST['2627S1']) } },
      { id: 'ELM35', name: 'ELM 35', program: 'ELM', trainees: 167, location: 'RPI', status: 'active', terms: { 1: term(INST['2526S1']), 2: term(INST['2526S2']), 3: term(INST['2627S1']), 4: term(INST['2627S2']) } },
      { id: 'ELM36', name: 'ELM 36', program: 'ELM', trainees: 164, location: 'RPI', status: 'active', terms: { 1: term(INST['2526S2']), 2: term(INST['2627S1']), 3: term(INST['2627S2']), 4: term(INST['2728S1']) } },
      { id: 'ELM37', name: 'ELM 37', program: 'ELM', trainees: 193, location: 'RPI', status: 'active', terms: { 1: b37s1, 2: term(INST['2627S2']), 3: term(INST['2728S1']), 4: term(INST['2728S2']) } },
      { id: 'ELM38', name: 'ELM 38', program: 'ELM', trainees: 200, location: 'RPI', status: 'planned', terms: { 1: term(INST['2627S2']), 2: term(INST['2728S1']), 3: term(INST['2728S2']), 4: term(INST['2829S1']) } },
      { id: 'ELT3', name: 'ELT3', program: 'ELT', trainees: 25, location: 'SEP', status: 'active', terms: { 1: term(INST['2627S1']), 2: term(INST['2627S2']) } },
      { id: 'ELT4', name: 'ELT4', program: 'ELT', trainees: 25, location: 'TBD', status: 'planned', terms: { 1: term(INST['2627S2']), 2: term(INST['2728S1']) } },
    ];
    function batchTable(sheet) {
      const w = wb.sheet(sheet), out = {};
      for (let r = 18; r < 32; r++) {
        const a = S(w.cell(r, 1));
        if (!/^(ELM|ELT|IFD)\s*\d+$/i.test(a)) continue;
        const tr = num(w.cell(r, 2), null);
        if (tr === null) continue;
        const loc = S(w.cell(r, 4));
        out[a.replace(/ /g, '').toUpperCase()] = { name: a, trainees: Math.trunc(pyRound(tr)), location: ['', '??'].includes(loc) ? 'TBD' : loc, status: S(w.cell(r, 5)).toLowerCase() || 'active' };
      }
      return out;
    }
    const sheetBatches = Object.assign(batchTable(MAIN_S1), batchTable(s2Sheet));
    const known = new Set(batches.map(b => b.id));
    for (const b of batches) {
      const row = sheetBatches[b.id];
      if (row) {
        b.trainees = row.trainees; b.location = row.location;
        if (['active', 'planned', 'graduated'].includes(row.status)) b.status = row.status;
      }
    }
    for (const [bid, row] of Object.entries(sheetBatches)) {
      if (known.has(bid)) continue;
      const prog = bid.startsWith('ELT') ? 'ELT' : bid.startsWith('IFD') ? 'IFD' : 'ELM';
      if (!programs.some(p => p.id === prog)) continue;
      batches.push({ id: bid, name: row.name, program: prog, trainees: row.trainees, location: row.location, status: ['active', 'planned', 'graduated'].includes(row.status) ? row.status : 'planned', terms: {} });
      issues.push(`New batch ${row.name} found in the sheet: set its term dates on the Batches page.`);
    }
    const batchIds = {};
    batches.forEach(b => { batchIds[b.name.replace(/ /g, '').toUpperCase()] = b.id; });

    // ---- offerings (assignments)
    const offerings = [], assignedIn = {};
    function parseSheet(sheet, tag, skip, seenBlocks) {
      const w = wb.sheet(sheet), maxr = w.max_row, maxc = w.max_column;
      let r = 1;
      while (r <= maxr) {
        const a = S(w.cell(r, 1)), b = S(w.cell(r, 2));
        const bid = batchIds[a.replace(/ /g, '').toUpperCase()];
        const m = /^(?:semester\s*|s)(\d)$/i.exec(b);
        const nxt = S(w.cell(r + 1, 1)).toLowerCase();
        if (!(bid && m && nxt.startsWith('course code'))) { r++; continue; }
        const sem = +m[1], hdr = r + 1;
        // A block the S1 tab already has (e.g. ELM 37 Semester 1 repeated in an S2 tab) belongs to S1: the S1 tab wins.
        if (skip && skip.has(bid + '|' + sem)) { r = hdr + 1; continue; }
        if (seenBlocks) seenBlocks.add(bid + '|' + sem);
        const heads = {};
        for (let c = 1; c <= maxc; c++) heads[c] = S(w.cell(hdr, c)).toLowerCase();
        const instr = [];
        let lastSec = 3, idealC = null, emergC = null, onlineC = null;
        for (let c = 1; c <= maxc; c++) {
          const h = heads[c];
          if (h.startsWith('sectoin') || h.startsWith('section')) lastSec = c;
          else if (h.startsWith('instructor')) instr.push([lastSec, c]);
          else if (h.startsWith('ideal')) idealC = c;
          else if (h.startsWith('emergency')) emergC = c;
          else if (h.startsWith('5 online')) onlineC = c;
        }
        const have = new Set(instr.map(p => p[1]));
        for (let c = 1; c <= maxc; c++) {
          const h = heads[c];
          if (startsAny(h, ['sectoin', 'section']) && (heads[c + 1] || '').startsWith('contact') && (heads[c + 2] || '').startsWith('total')
            && !(heads[c + 3] || '') && !have.has(c + 3)) {
            let any = false;
            for (let x = hdr + 1; x < Math.min(hdr + 15, maxr + 1); x++) if (resolve(w.cell(x, c + 3), false)) { any = true; break; }
            if (any) {
              instr.push([c, c + 3]);
              let col = '', n = c + 3; while (n > 0) { const k = (n - 1) % 26; col = String.fromCharCode(65 + k) + col; n = Math.floor((n - 1) / 26); }
              issues.push(`${tag} · ${a} S${sem}: the "Instructor" heading above column ${col} is empty — names read anyway.`);
            }
          }
        }
        instr.sort((p, q) => p[1] - q[1]);
        let rr = hdr + 1;
        while (rr <= maxr) {
          const cc = code(w.cell(rr, 1));
          if (!cc) {
            if (S(w.cell(rr, 2)).toLowerCase().startsWith('total')) break;
            rr++; continue;
          }
          if (startsAny(S(w.cell(rr, 1)).toLowerCase(), ['elm ', 'elt', 'ifd']) && !/^[A-Z]{3}\d/.test(cc)) break;
          const splits = [];
          for (const [sc, nc] of instr) {
            const tid = resolve(w.cell(rr, nc));
            const secs = num(w.cell(rr, sc));
            if (tid && secs) { splits.push({ trainer: tid, sections: secs }); (assignedIn[tid] = assignedIn[tid] || new Set()).add(tag); }
            else if (tid && !secs) issues.push(`${tag} · ${a} · ${cc}: "${tid}" is listed with no sections — skipped.`);
          }
          const onl = onlineC ? S(w.cell(rr, onlineC)) : '';
          const mo = /^\s*(\d+)\s*O/.exec(onl);
          const splitList = col => col ? S(w.cell(rr, col)).split(',').map(x => x.trim()).filter(Boolean) : [];
          const contact = num(w.cell(rr, 4));
          if (!courses[cc]) {
            courses[cc] = { code: cc, name: S(w.cell(rr, 2)), program: cc.startsWith('ELT') ? 'ELT' : 'ELM', sem, lec: contact, lab: 0, ws: 0, tut: 0, contact, credit: 0, prereq: '', kind: 'Required', qualified: [], rooms: [] };
            issues.push(`${tag} · ${a}: course ${cc} is not in the study plan — added from the sheet (check hours split).`);
          }
          const crs = courses[cc];
          splits.forEach(s => { if (!crs.qualified.includes(s.trainer)) crs.qualified.push(s.trainer); });
          offerings.push({
            id: `${tag}-${bid}-${sem}-${cc}`, batch: bid, sem, course: cc, contact: contact || crs.contact, required: null, splits,
            rooms: splitList(idealC), backup: splitList(emergC), online: mo ? +mo[1] : 0, note: '',
          });
          rr++;
        }
        r = rr + 1;
      }
    }
    const s1Blocks = new Set();
    parseSheet(MAIN_S1, 'S1', null, s1Blocks);
    parseSheet(s2Sheet, 'S2', s1Blocks, null);
    const seen = new Map();
    offerings.forEach(o => seen.set(o.batch + '|' + o.sem + '|' + o.course, o));
    const offs = [...seen.values()];
    offs.forEach((o, i) => { o.id = 'o' + (i + 1); });

    // ---- trainer status
    for (const [tid, t] of Object.entries(trainers)) {
      if (PLACEHOLDER.test(tid)) { t.status = 'vacancy'; t.name = pretty(tid); }
      else if (assignedIn[tid] || Object.values(roster).some(ro => ro.has(tid))) t.status = 'active';
      t.dept = (conf().dept || {})[tid] || t.dept;
      if (!t.dept) t.dept = 'TT';
      if (!['CC', 'ESL', 'TT'].includes(t.dept)) t.dept = 'TT';
    }
    for (const [tid, hrs] of Object.entries(conf().limits || {})) if (trainers[tid]) trainers[tid].maxLoad = hrs;
    Object.values(trainers).forEach(t => Object.assign(t, { maxPreps: null, availFrom: '', availTo: '', noAuto: false, limitNote: t.limitNote || '' }));

    const s2Roster = roster[s2Sheet];
    Object.keys(assignedIn).sort(cmp).forEach(tid => {
      if (assignedIn[tid].has('S2') && !s2Roster.has(tid)) issues.push(`S2 sheet: "${tid}" teaches in S2 but is missing from the S2 manpower table, so the sheet does not count their hours.`);
    });
    const secOf = {};
    batches.forEach(b => { secOf[b.id] = pyRound(b.trainees / 25); });
    offs.forEach(o => {
      const got = o.splits.reduce((s, x) => s + x.sections, 0), need = secOf[o.batch];
      if (got !== need) issues.push(`Sheet data: ${o.batch} S${o.sem} ${o.course} has ${got} of ${need} sections assigned.`);
    });

    const statusRank = { active: 0, vacancy: 1, inactive: 2 }, typeRank = { classroom: 0, lab: 1, workshop: 2, meeting: 3 };
    const seed = {
      meta: {
        source: 'Manpower/Preparation new semester (RPI Training department)',
        sheets: [s2Sheet, MAIN_S1.trim(), 'ELM v2 new plan', 'ELTv2', 'Training venu Capacity', 'Info'],
        extractedAt: new Date().toISOString().slice(0, 16),
        issues,
      },
      settings: {
        sectionSize: 25, maxLoad: 25, overloadTolerance: 0, ratioMin: 13, ratioMax: 17,
        termWeeks: TERM_WEEKS, gapWeeks: 2, periodsPerWeek: 35, onlineMerge: 2,
        horizonStart: '2026-08-16', horizonEnd: '2027-08-28', window: 'w2627s2', buildingCapacity: 629,
      },
      departments: [
        { id: 'TT', name: 'Technical Training', nameAr: 'التدريب التقني' },
        { id: 'ESL', name: 'English (ESL)', nameAr: 'اللغة الإنجليزية' },
        { id: 'CC', name: 'Common Courses', nameAr: 'المواد المشتركة' },
      ],
      programs,
      trainers: Object.values(trainers).sort((a, b) => cmpTuple([statusRank[a.status], a.dept, a.name.toLowerCase()], [statusRank[b.status], b.dept, b.name.toLowerCase()])),
      rooms: Object.values(rooms).sort((a, b) => cmpTuple([typeRank[a.type], a.location !== 'RPI' ? 1 : 0, a.id], [typeRank[b.type], b.location !== 'RPI' ? 1 : 0, b.id])),
      courses: Object.values(courses).sort((a, b) => cmpTuple([a.program, a.sem, a.code], [b.program, b.sem, b.code])),
      batches,
      offerings: offs,
      windows: [
        { id: 'w2627s1', name: '2026-2027 S1', start: '2026-08-23', end: '2027-01-16' },
        { id: 'w2627s2', name: '2026-2027 S2', start: '2027-01-17', end: '2027-06-30' },
        { id: 'w2627', name: '2026-2027', start: '2026-08-23', end: '2027-06-30' },
      ],
      breaks: [
        { id: 'k1', name: 'Eid al-Fitr (approx.)', nameAr: 'إجازة عيد الفطر (تقريبي)', start: '2027-03-04', end: '2027-03-17' },
        { id: 'k2', name: 'Eid al-Adha (approx.)', nameAr: 'إجازة عيد الأضحى (تقريبي)', start: '2027-05-13', end: '2027-05-22' },
      ],
    };
    seed.meta.sheetModified = sheetModified || '';
    return seed;
  }

  /* ------------------------------------------------------------ plans A / B / C */
  // The note under "Plan X" in cell G26, e.g. "Plan A\nBatch 38 start in 14 March\nNew ETH instructor".
  function planNote(wb, sheet) {
    const v = S(wb.sheet(sheet).cell(26, 7));
    const m = /^plan\s+([A-Z])\b\s*([\s\S]*)$/i.exec(v);
    if (!m) return null;
    return { letter: m[1].toUpperCase(), lines: m[2].split(/\r?\n/).map(x => x.trim()).filter(x => x && !/^overall$/i.test(x)) };
  }
  // "Batch 38 start in 14 March" moves that batch's first term to that date (the sheet has no other term dates).
  function applyNote(seed, note) {
    const done = [];
    note.lines.forEach(line => {
      const m = /batch\s*(\d+)\s*starts?\s*(?:in|on|at)?\s*(\d{1,2})\s*([A-Za-z]{3})[a-z]*/i.exec(line);
      if (!m) return;
      const b = seed.batches.find(x => x.id === 'ELM' + m[1]) || seed.batches.find(x => x.name.replace(/\D/g, '') === m[1]);
      const mon = MONTHS[m[3].toLowerCase()];
      if (!b || !mon) return;
      const keys = Object.keys(b.terms).sort();
      const first = keys.find(k => b.terms[k]) || '1';
      const old = b.terms[first] ? b.terms[first].start : seed.settings.horizonStart;
      let y = +old.slice(0, 4);
      const pad = n => String(n).padStart(2, '0');
      const day = +m[2];
      // a real calendar day only ("31 Feb" or "45 March" in a note is ignored instead of stopping the whole read)
      const real = new Date(Date.UTC(y, mon - 1, day));
      if (!day || real.getUTCMonth() !== mon - 1 || real.getUTCDate() !== day) return;
      const start = `${y}-${pad(mon)}-${pad(day)}`;
      b.terms[first] = term(start);
      done.push({ batch: b.id, term: first, from: old, to: start });
    });
    return done;
  }
  function versionOf(seed, plans) {
    const body = {}; Object.keys(seed).forEach(k => { if (k !== 'meta') body[k] = seed[k]; });
    return hash(canon({ body, plans: (plans || []).map(p => ({ id: p.id, data: stripLogTimes(p.data) })) }));
  }
  function stripMeta(seed) { const d = {}; Object.keys(seed).forEach(k => { if (k !== 'meta') d[k] = seed[k]; }); return d; }

  /** Whole sheet → { seed, plans }. `seed` is the base data (main S2 tab); `plans` are Plans A/B/C, ready for the Plan list. */
  function extractAll(wb, sheetModified) {
    const seed = extractPlan(wb, MAIN_S2, sheetModified);
    const plans = [];
    const tabs = wb.names.filter(n => wb.state(n) === 'visible');
    for (const sheet of tabs) {
      if (sheet !== MAIN_S2 && !/S2\+\s*B38/i.test(sheet)) continue;
      let note;
      try { note = planNote(wb, sheet); } catch (e) { note = null; }
      if (!note) continue;
      // The tab's own name wins over the note: a "Plan C ..." tab whose note was copied from Plan B is Plan C.
      const named = /^\s*plan\s+([A-Z])\b/i.exec(sheet);
      if (named) note.letter = named[1].toUpperCase();
      if (plans.some(p => p.letter === note.letter)) continue;
      const s = sheet === MAIN_S2 ? JSON.parse(JSON.stringify(seed)) : extractPlan(wb, sheet, sheetModified);
      const moved = applyNote(s, note);
      const detail = [`Tab "${sheet.trim()}"`].concat(note.lines).concat(moved.map(x => `${x.batch} term ${x.term} start ${x.from} → ${x.to}`)).join(' · ');
      const data = stripMeta(s);
      data.log = [{ at: (sheetModified || s.meta.extractedAt), msg: `Plan ${note.letter} from the sheet`, detail, auto: true }];
      plans.push({ id: 'plan' + note.letter, letter: note.letter, name: `Plan ${note.letter}`, sheet: sheet.trim(), note: note.lines.join(' · '), issues: s.meta.issues.length, data });
    }
    plans.sort((a, b) => cmp(a.letter, b.letter));
    plans.forEach(p => { p.rev = hash(canon(stripLogTimes(p.data))); });
    seed.meta.version = versionOf(seed, plans);
    seed.meta.plans = plans.map(p => ({ id: p.id, name: p.name, sheet: p.sheet, note: p.note }));
    return { seed, plans };
  }
  function stripLogTimes(d) { const c = Object.assign({}, d); c.log = (d.log || []).map(e => ({ msg: e.msg, detail: e.detail })); return c; }

  const API = { readXlsx, extractAll, extractPlan, hash, canon, MAIN_S2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.RPIExtract = API;

  /* ------------------------------------------------------------ Node CLI */
  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
    const fs = require('fs'), zlib = require('zlib'), path = require('path');
    const confPath = path.join(__dirname, '..', 'data', 'extract-config.json'); // private: not in the public repository
    if (fs.existsSync(confPath)) root.__EXTRACT_CONFIG__ = JSON.parse(fs.readFileSync(confPath, 'utf8'));
    else console.warn('note: data/extract-config.json not found, so short names in the sheet are not matched to trainers');
    const [src, out, plansOut, modified] = process.argv.slice(2);
    if (!src || !out || !plansOut) { console.error('usage: node src/extract.js <sheet.xlsx> <seed.json> <plans.json> [modifiedTime]'); process.exit(2); }
    readXlsx(fs.readFileSync(src), async d => zlib.inflateRawSync(d)).then(wb => {
      const { seed, plans } = extractAll(wb, modified || '');
      fs.writeFileSync(out, JSON.stringify(seed, null, 1), 'utf8');
      fs.writeFileSync(plansOut, JSON.stringify({ plans: plans.map(p => ({ id: p.id, rev: p.rev, name: p.name, sheet: p.sheet, note: p.note, data: p.data })) }), 'utf8');
      const c = k => seed[k].length;
      console.log(`trainers=${c('trainers')} rooms=${c('rooms')} courses=${c('courses')} batches=${c('batches')} offerings=${c('offerings')} issues=${seed.meta.issues.length} version=${seed.meta.version}`);
      plans.forEach(p => console.log(` plan ${p.letter}: ${p.sheet} | ${p.note} | offerings=${p.data.offerings.length} trainers=${p.data.trainers.length} rev=${p.rev}`));
    }).catch(e => { console.error('ERROR', e && e.stack || e); process.exit(1); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
