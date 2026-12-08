/* RPI Manpower Planner — website mode: sign-in, shared data in Supabase, roles, live updates.
 *
 * Loaded only by the website build (docs/). Runs before the planner:
 *   1. signs the person in (or runs the one-time first-admin setup, or a forced password change);
 *   2. loads the sheet data and every plan from the database (readable only by signed-in members);
 *   3. installs window.__STORE__ so the planner saves plans to the database instead of the browser;
 *   4. starts the planner, then adds the account menu, the save status, the Users page (admins),
 *      view-only mode (viewers) and live updates when someone else changes a plan.
 * Everything sits inside this function so no name clashes with the planner's own globals.
 */
(function () {
  'use strict';
  const CFG = window.__CLOUD__;
  const KEY = 'rpi-manpower-planner/v1', UIKEY = 'rpi-manpower-planner/ui/v1';
  const gate = document.getElementById('gate');
  const BOOTED = () => document.body.classList.contains('signed-in');

  /* ------------------------------------------------------------ words (the planner's own text table is not loaded yet) */
  const W = {
    app: ['مخطط القوى التدريبية', 'Manpower Planner'], dept: ['قسم التدريب · RPI', 'Training Department · RPI'],
    lang_btn: ['English', 'العربية'], lang_label: ['التبديل إلى الإنجليزية', 'Switch to Arabic'],
    signin_t: ['تسجيل الدخول', 'Sign in'], signin_d: ['ادخل بحسابك لعرض الخطط والجداول.', 'Sign in to see the plans and timetables.'],
    email: ['البريد الإلكتروني', 'Email'], password: ['كلمة المرور', 'Password'],
    show_pw: ['إظهار كلمة المرور', 'Show password'], show: ['إظهار', 'Show'], hide: ['إخفاء', 'Hide'],
    signin: ['دخول', 'Sign in'], signing: ['جارٍ الدخول…', 'Signing in…'], saving: ['جارٍ الحفظ…', 'Saving…'],
    no_account: ['ليس لديك حساب؟ اطلبه من مسؤول النظام في قسم التدريب.', 'No account? Ask the planner admin in the Training Department.'],
    forgot: ['نسيت كلمة المرور؟ يعيد مسؤول النظام تعيينها لك.', 'Forgot your password? The planner admin can reset it for you.'],
    bad_login: ['البريد أو كلمة المرور غير صحيحة.', 'Wrong email or password.'],
    too_many: ['محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.', 'Too many attempts. Wait a minute and try again.'],
    net: ['تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.', 'Could not reach the server. Check the connection and try again.'],
    generic: ['حدث خطأ غير متوقع. حاول مرة أخرى، وإن تكرر أخبر مسؤول النظام.', 'Something went wrong. Try again; if it keeps happening, tell the planner admin.'],
    setup_t: ['الإعداد الأول: حساب مسؤول النظام', 'First-time setup: the admin account'],
    setup_d: ['هذه الخطوة تظهر مرة واحدة فقط. أدخل رمز الإعداد الذي وصلك، ثم أنشئ حسابك كمسؤول للنظام.', 'This shows only once. Enter the setup code you were given, then create your admin account.'],
    setup_code: ['رمز الإعداد', 'Setup code'], name: ['الاسم', 'Name'], confirm_pw: ['تأكيد كلمة المرور', 'Confirm password'],
    setup_go: ['أنشئ حسابي', 'Create my account'], bad_code: ['رمز الإعداد غير صحيح.', 'That setup code is not right.'],
    setup_done: ['الإعداد تم مسبقًا. سجّل الدخول بحسابك.', 'Setup is already done. Sign in with your account.'],
    exists: ['هذا البريد له حساب مسبقًا.', 'That email already has an account.'],
    pw_rules: ['8 أحرف على الأقل.', 'At least 8 characters.'], pw_short: ['كلمة المرور أقل من 8 أحرف.', 'The password is shorter than 8 characters.'],
    pw_mismatch: ['كلمتا المرور غير متطابقتين.', 'The two passwords do not match.'],
    no_email: ['اكتب بريدك الإلكتروني.', 'Enter your email.'], bad_email: ['البريد الإلكتروني غير صحيح.', 'That email address is not valid.'],
    no_pw: ['اكتب كلمة المرور.', 'Enter your password.'],
    pw_same: ['اختر كلمة مرور مختلفة عن المؤقتة.', 'Choose a password different from the temporary one.'],
    pw_same_current: ['كلمة المرور الجديدة هي نفسها الحالية. اختر كلمة مختلفة.', 'That is your current password. Choose a different one.'],
    change_t: ['اختر كلمة مرور جديدة', 'Choose a new password'],
    change_d: ['دخلت بكلمة مرور مؤقتة. اختر كلمة مرورك الخاصة للمتابعة.', 'You signed in with a temporary password. Choose your own to continue.'],
    new_pw: ['كلمة المرور الجديدة', 'New password'], save_go: ['احفظ وتابع', 'Save and continue'],
    noaccess_t: ['لا يوجد وصول', 'No access'], noaccess_d: ['الحساب {e} غير مضاف إلى المخطط. اطلب من مسؤول النظام إضافتك.', 'The account {e} is not added to the planner. Ask the admin to add you.'],
    signout: ['تسجيل الخروج', 'Sign out'], loading: ['جارٍ تحميل البيانات…', 'Loading the data…'], starting: ['جارٍ التشغيل…', 'Starting…'],
    retry: ['حاول مرة أخرى', 'Try again'], check_again: ['تحقق مرة أخرى', 'Check again'], error_t: ['حدث خطأ', 'Something went wrong'],
    nodata_t: ['لا توجد بيانات بعد', 'No data yet'],
    nodata_d: ['ارفع ملف المان باور (Excel من Google Sheets: File → Download → Microsoft Excel) ليبدأ المخطط منه.', 'Upload the Manpower sheet (from Google Sheets: File → Download → Microsoft Excel) to start the planner from it.'],
    nodata_viewer: ['لم يرفع مسؤول النظام بيانات الشيت بعد.', 'The admin has not loaded the sheet data yet.'],
    upload: ['ارفع ملف Excel', 'Upload the Excel file'], reading: ['جارٍ قراءة الملف…', 'Reading the file…'],
  };
  const storedUI = () => { try { return JSON.parse(localStorage.getItem(UIKEY) || '{}') || {}; } catch (e) { return {}; } };
  // once the planner runs, its own language setting is the one truth
  const isAR = () => (BOOTED() && typeof AR === 'function' ? AR() : storedUI().lang === 'ar');
  const T = (k, v) => { let s = (W[k] || [k, k])[isAR() ? 0 : 1]; if (v) Object.keys(v).forEach(n => { s = s.split('{' + n + '}').join(v[n]); }); return s; };
  const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const setLang = l => { const u = storedUI(); u.lang = l; localStorage.setItem(UIKEY, JSON.stringify(u)); };
  // key-order-proof comparison: the database hands JSON back with its keys in its own order
  const canon = v => {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  };
  const ID_OK = /^[A-Za-z0-9_.-]{1,80}$/;

  if (!CFG || !window.supabase) {
    gate.innerHTML = '<div class="gate-card"><p>The page could not load its sign-in library. Reload the page.</p></div>';
    return;
  }
  // The session lives in this tab only (sessionStorage): other sites on the same github.io address cannot read it.
  const sb = window.supabase.createClient(CFG.url, CFG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'rpi-mp-auth', storage: window.sessionStorage },
  });
  let ME = null; // { id, email, name, role, mustChange }
  const canEdit = () => !!ME && (ME.role === 'admin' || ME.role === 'editor');
  const isAdmin = () => !!ME && ME.role === 'admin';
  let VIEW = null; // current gate view, so the language button can redraw it
  let HAS_SESSION = false;

  /* ------------------------------------------------------------ gate (sign-in screens) */
  function applyGateTheme() {
    const th = storedUI().theme || 'auto', r = document.documentElement;
    if (th === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', th);
  }
  function frame(inner, focusSel) {
    applyGateTheme();
    document.documentElement.lang = isAR() ? 'ar' : 'en';
    document.documentElement.dir = isAR() ? 'rtl' : 'ltr';
    gate.hidden = false;
    gate.innerHTML = `<div class="gate-card" role="dialog" aria-modal="true" aria-labelledby="gateT">
      <div class="gate-brand"><div class="brand-mark" aria-hidden="true"><span>RPI</span></div><div><b>${T('app')}</b><small>${T('dept')}</small></div>
        <button type="button" class="btn sm gate-lang" data-g="lang" lang="${isAR() ? 'en' : 'ar'}" aria-label="${escH(T('lang_label'))}">${T('lang_btn')}</button></div>${inner}</div>
      <div class="sr-only" role="status" id="gateStatus"></div>`;
    const target = (focusSel && gate.querySelector(focusSel)) || gate.querySelector('input:not([type=hidden])') || gate.querySelector('#gateT');
    if (target) target.focus();
  }
  const field = (name, label, type = 'text', extra = '', dir = 'ltr') => `<div class="gate-field"><label for="g_${name}">${label}</label>
    <span class="gate-input"><input id="g_${name}" name="${name}" type="${type}" ${extra} dir="${dir}" aria-describedby="gateErr${type === 'password' && name !== 'code' ? ' gateHint' : ''}">${type === 'password' ? `<button type="button" class="gate-eye" data-g="eye" aria-pressed="false" aria-controls="g_${name}" aria-label="${escH(T('show_pw'))}">${T('show')}</button>` : ''}</span></div>`;
  const errBox = e => `<div class="gate-err" id="gateErr" role="alert">${escH(e || '')}</div>`;
  const views = {
    loading: msg => { frame(`<h1 id="gateT" class="sr-only">${T('app')}</h1><div class="gate-load"><span class="gate-spin" aria-hidden="true"></span><span>${escH(msg || T('loading'))}</span></div>`); const s = gate.querySelector('#gateStatus'); if (s) s.textContent = msg || T('loading'); },
    signin: (err = '', vals = {}) => frame(`<h1 id="gateT" tabindex="-1">${T('signin_t')}</h1><p class="gate-d">${T('signin_d')}</p>
      <form data-form="signin" novalidate>${field('email', T('email'), 'email', `autocomplete="username" required value="${escH(vals.email || '')}"`)}
      ${field('password', T('password'), 'password', `autocomplete="current-password" required value="${escH(vals.password || '')}"`)}${errBox(err)}
      <button class="btn lg primary gate-go" type="submit">${T('signin')}</button></form>
      <p class="gate-note">${T('no_account')}<br>${T('forgot')}</p>`, vals.focus),
    setup: (err = '', vals = {}) => frame(`<h1 id="gateT" tabindex="-1">${T('setup_t')}</h1><p class="gate-d">${T('setup_d')}</p>
      <form data-form="setup" novalidate>${field('code', T('setup_code'), 'text', `autocomplete="off" required spellcheck="false" value="${escH(vals.code || '')}"`)}
      ${field('name', T('name'), 'text', `autocomplete="name" value="${escH(vals.name || '')}"`, 'auto')}${field('email', T('email'), 'email', `autocomplete="username" required value="${escH(vals.email || '')}"`)}
      ${field('password', T('password'), 'password', 'autocomplete="new-password" required minlength="8"')}
      ${field('password2', T('confirm_pw'), 'password', 'autocomplete="new-password" required minlength="8"')}
      <p class="gate-hint" id="gateHint">${T('pw_rules')}</p>${errBox(err)}<button class="btn lg primary gate-go" type="submit">${T('setup_go')}</button></form>`, vals.focus),
    change: (err = '', vals = {}) => frame(`<h1 id="gateT" tabindex="-1">${T('change_t')}</h1><p class="gate-d">${T('change_d')}</p>
      <form data-form="change" novalidate>${field('password', T('new_pw'), 'password', 'autocomplete="new-password" required minlength="8"')}
      ${field('password2', T('confirm_pw'), 'password', 'autocomplete="new-password" required minlength="8"')}
      <p class="gate-hint" id="gateHint">${T('pw_rules')}</p>${errBox(err)}<button class="btn lg primary gate-go" type="submit">${T('save_go')}</button></form>
      <button type="button" class="btn ghost gate-out" data-g="signout">${T('signout')}</button>`, vals.focus),
    noaccess: email => frame(`<h1 id="gateT" tabindex="-1">${T('noaccess_t')}</h1><p class="gate-d">${escH(T('noaccess_d', { e: email || '' }))}</p>
      <button type="button" class="btn lg gate-go" data-g="signout">${T('signout')}</button>`),
    nodata: (err = '') => frame(`<h1 id="gateT" tabindex="-1">${T('nodata_t')}</h1><p class="gate-d">${canEdit() ? T('nodata_d') : T('nodata_viewer')}</p>
      ${canEdit() ? `<input type="file" id="gateXlsx" accept=".xlsx" hidden><button type="button" class="btn lg primary gate-go" data-g="upload">${T('upload')}</button>`
        : `<button type="button" class="btn lg primary gate-go" data-g="retry">${T('check_again')}</button>`}
      ${errBox(err)}<button type="button" class="btn ghost gate-out" data-g="signout">${T('signout')}</button>`),
    error: msg => frame(`<h1 id="gateT" tabindex="-1">${T('error_t')}</h1><p class="gate-d">${escH(msg || T('net'))}</p>
      <button type="button" class="btn lg primary gate-go" data-g="retry">${T('retry')}</button>
      ${HAS_SESSION ? `<button type="button" class="btn ghost gate-out" data-g="signout">${T('signout')}</button>` : ''}`),
  };
  function show(name, ...args) { VIEW = [name, args]; views[name](...args); }
  const busy = (form, on, label) => { const b = form.querySelector('button[type=submit]'); if (b) { b.disabled = on; if (label) b.textContent = label; } };
  function fail(form, msg, fieldName) {
    const e = form.querySelector('.gate-err');
    e.textContent = msg;
    form.querySelectorAll('[aria-invalid]').forEach(i => i.removeAttribute('aria-invalid'));
    const f = fieldName && form.querySelector(`[name="${fieldName}"]`);
    if (f) { f.setAttribute('aria-invalid', 'true'); f.focus(); }
  }
  const authMsg = err => {
    const m = String((err && (err.code || err.message || err.name)) || '').toLowerCase();
    if (/invalid.*(login|credential)|invalid_credentials/.test(m)) return T('bad_login');
    if (/rate|too many|429|over_request/.test(m)) return T('too_many');
    if (/same_password|different from the old/.test(m)) return T('pw_same');
    if (/weak|password should/.test(m)) return T('pw_short');
    if (/fetch|network|failed to|load failed|timeout/.test(m)) return T('net');
    console.error(err);
    return T('generic');
  };
  async function fnError(error) {
    try { const j = await error.context.json(); return j.error || 'server'; } catch (e) { return 'server'; }
  }
  const formVals = () => { const f = gate.querySelector('form'); const o = {}; if (f) ['email', 'code', 'name'].forEach(n => { if (f[n]) o[n] = f[n].value; }); return o; };

  gate.addEventListener('click', async e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    const g = b.dataset.g;
    if (g === 'lang') {
      const vals = formVals();
      setLang(isAR() ? 'en' : 'ar');
      if (VIEW) { const [n, a] = VIEW; if (n === 'signin' || n === 'setup') show(n, '', Object.assign({}, vals, { focus: '.gate-lang' })); else show(n, ...a); gate.querySelector('.gate-lang').focus(); }
    }
    if (g === 'eye') {
      const i = b.parentElement.querySelector('input'), on = i.type === 'password';
      i.type = on ? 'text' : 'password'; b.textContent = on ? T('hide') : T('show'); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (g === 'signout') { await sb.auth.signOut(); location.reload(); }
    if (g === 'retry') start();
    if (g === 'upload') document.getElementById('gateXlsx').click();
  });
  gate.addEventListener('change', e => { if (e.target.id === 'gateXlsx' && e.target.files[0]) firstImport(e.target.files[0]); });
  gate.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, kind = f.dataset.form, v = n => (f[n] ? String(f[n].value) : '');
    const checkEmail = em => (!em ? (fail(f, T('no_email'), 'email'), false) : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? (fail(f, T('bad_email'), 'email'), false) : true);
    if (kind === 'signin') {
      const email = v('email').trim(), password = v('password');
      if (!checkEmail(email)) return;
      if (!password) return fail(f, T('no_pw'), 'password');
      busy(f, true, T('signing'));
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { busy(f, false, T('signin')); return fail(f, authMsg(error), 'password'); }
      return start();
    }
    if (kind === 'setup') {
      const email = v('email').trim().toLowerCase(), password = v('password');
      if (!v('code').trim()) return fail(f, T('bad_code'), 'code');
      if (!checkEmail(email)) return;
      if (password.length < 8) return fail(f, T('pw_short'), 'password');
      if (password !== v('password2')) return fail(f, T('pw_mismatch'), 'password2');
      busy(f, true, T('saving'));
      const { error } = await sb.functions.invoke('admin-users', { body: { action: 'bootstrap', code: v('code').trim(), name: v('name').trim(), email, password } });
      if (error) {
        busy(f, false, T('setup_go'));
        const c = await fnError(error);
        if (c === 'setup_done') return show('signin', T('setup_done'), { email });
        return fail(f, c === 'bad_code' ? T('bad_code') : c === 'weak_password' ? T('pw_short') : c === 'bad_email' ? T('bad_email') : c === 'exists' ? T('exists') : T('net'),
          c === 'bad_code' ? 'code' : c === 'weak_password' ? 'password' : c === 'bad_email' || c === 'exists' ? 'email' : null);
      }
      const r = await sb.auth.signInWithPassword({ email, password });
      if (r.error) { busy(f, false, T('setup_go')); return fail(f, authMsg(r.error)); }
      return start();
    }
    if (kind === 'change') {
      const password = v('password');
      if (password.length < 8) return fail(f, T('pw_short'), 'password');
      if (password !== v('password2')) return fail(f, T('pw_mismatch'), 'password2');
      busy(f, true, T('saving'));
      const { error } = await sb.auth.updateUser({ password });
      if (error) { busy(f, false, T('save_go')); return fail(f, authMsg(error), 'password'); }
      await sb.rpc('password_changed');
      ME.mustChange = false;
      PW_JUST_CHANGED = true;
      return loadAndBoot();
    }
  });
  let PW_JUST_CHANGED = false;

  /* ------------------------------------------------------------ start: who is this, and what may they do */
  async function start() {
    show('loading', T('starting'));
    try {
      const { data: { session } } = await sb.auth.getSession();
      HAS_SESSION = !!session;
      if (!session) {
        const { data: need } = await sb.rpc('setup_needed');
        return need ? show('setup') : show('signin');
      }
      // who they are, and the data, in parallel (the database only returns the data to members)
      const [mres, data] = await Promise.all([
        sb.from('members').select('user_id, email, name, role, must_change_password').eq('user_id', session.user.id).maybeSingle(),
        fetchData(),
      ]);
      if (mres.error) throw mres.error;
      const m = mres.data;
      if (!m) return show('noaccess', session.user.email);
      ME = { id: m.user_id, email: m.email, name: m.name || m.email, role: m.role, mustChange: m.must_change_password };
      if (ME.mustChange) return show('change');
      await loadAndBoot(data);
    } catch (e) {
      show('error', authMsg(e));
    }
  }
  async function fetchData() {
    const [mr, sr] = await Promise.all([
      sb.from('app_meta').select('key, value, version').in('key', ['db', 'seed', 'bundle', 'extract_config']),
      sb.from('scenarios').select('id, name, data, meta, version'),
    ]);
    if (mr.error) throw mr.error;
    if (sr.error) throw sr.error;
    return { meta: mr.data, scenarios: sr.data };
  }

  /* ------------------------------------------------------------ shared data: what the server holds */
  const SNAP = { scen: new Map(), ver: new Map(), db: '' }; // canonical text and version per plan, as last seen on the server
  const NAMES = new Map(); // plan id -> name on the server (for messages)
  const activeKey = () => 'rpi-mp-active/' + (ME ? ME.id : '');
  const MEM = new Map(); // other keys the planner may store (kept for this visit only)
  let INITIAL = null, SERVER_SEED_MOD = '';
  function toRow(sc) {
    const meta = {};
    Object.keys(sc).forEach(k => { if (k !== 'id' && k !== 'name' && k !== 'data') meta[k] = sc[k]; });
    return { id: sc.id, name: String(sc.name || sc.id).slice(0, 200) || sc.id, data: sc.data, meta };
  }
  const fromRow = r => Object.assign({}, r.meta || {}, { id: r.id, name: r.name, data: r.data });
  const rowText = sc => canon(toRow(sc));
  const sharedOf = db => {
    const s = Object.assign({}, db);
    delete s.scenarios; delete s.active; delete s.liveSeed; // a pulled sheet goes to app_meta.seed, not into the shared row
    return s;
  };
  function remember(id, sc, version) { SNAP.scen.set(id, rowText(sc)); SNAP.ver.set(id, version); NAMES.set(id, sc.name); }
  function forget(id) { SNAP.scen.delete(id); SNAP.ver.delete(id); NAMES.delete(id); }

  async function loadAndBoot(pre) {
    show('loading', T('loading'));
    try {
      const data = pre || await fetchData();
      const meta = {};
      data.meta.forEach(r => { meta[r.key] = r; });
      if (!meta.seed) return show('nodata');
      window.__SEED__ = meta.seed.value;
      SERVER_SEED_MOD = ((meta.seed.value || {}).meta || {}).sheetModified || '';
      window.__BUNDLE__ = meta.bundle ? meta.bundle.value : { plans: [] };
      window.__EXTRACT_CONFIG__ = meta.extract_config ? meta.extract_config.value : {};
      const shared = meta.db ? meta.db.value : null;
      if (shared) delete shared.liveSeed;
      SNAP.db = shared ? canon(shared) : '';
      const scenarios = {};
      data.scenarios.forEach(r => {
        if (!ID_OK.test(r.id) || !r.data) return; // never let a malformed row near the page
        const sc = fromRow(r);
        scenarios[r.id] = sc;
        remember(r.id, sc, r.version);
      });
      window.__CLOUD_IDS__ = new Set(Object.keys(scenarios));
      const ids = Object.keys(scenarios).sort();
      if (ids.length) {
        const mine = localStorage.getItem(activeKey());
        const active = scenarios[mine] ? mine : scenarios.planC ? 'planC' : ids[0];
        INITIAL = JSON.stringify(Object.assign({}, shared || {}, { v: 1, scenarios, active }));
      }
      installStore();
      bootPlanner();
    } catch (e) {
      show('error', authMsg(e));
    }
  }

  // First run with an empty database: an admin or editor uploads the sheet; the planner's own reader turns it into data.
  async function firstImport(file) {
    show('loading', T('reading'));
    try {
      const buf = await file.arrayBuffer();
      const cfg = await sb.from('app_meta').select('value').eq('key', 'extract_config').maybeSingle();
      window.__EXTRACT_CONFIG__ = (cfg.data && cfg.data.value) || {};
      const inflate = async d => new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      const wb = await window.RPIExtract.readXlsx(buf, inflate);
      const { seed, plans } = window.RPIExtract.extractAll(wb, new Date(file.lastModified).toISOString());
      const bundle = { plans: plans.map(p => ({ id: p.id, rev: p.rev, name: p.name, sheet: p.sheet, note: p.note, data: p.data })) };
      const up = await sb.from('app_meta').upsert([{ key: 'seed', value: seed }, { key: 'bundle', value: bundle }]);
      if (up.error) throw up.error;
      loadAndBoot();
    } catch (e) {
      console.error(e);
      show('nodata', T('generic'));
    }
  }

  /* ------------------------------------------------------------ saving: one row per plan, nothing lost, nothing deleted by accident */
  let WANT = false, RUNNING = false, RETRY = null, LAST_OK = null, FAILS = 0, WARNED = false;
  let STATUS = 'saved'; // saved | saving | offline | error | readonly
  const ALLOW_DELETE = new Set(); // plans a person deleted in this browser; no other plan is ever deleted on the server
  const BLOCKED = new Map(); // plan id -> canonical text the server refused (not retried until it changes)
  function setStatus(s) {
    if (s === STATUS) return;
    const was = STATUS;
    STATUS = s;
    const live = document.getElementById('syncLive');
    if (live && (s === 'offline' || s === 'error' || (s === 'saved' && (was === 'offline' || was === 'error')))) live.textContent = L_('sync_' + s);
    if ((s === 'offline' || s === 'error') && !WARNED && BOOTED()) {
      WARNED = true;
      notify({ sev: 'warn', title: L_('sync_' + s), lines: [L_('sync_warn_m')], noUndo: true });
    }
    if (s === 'saved') WARNED = false;
    paintStatus();
  }
  function paintStatus() {
    document.querySelectorAll('[data-sync]').forEach(el => { el.className = el.className.replace(/\bsync-(saved|saving|offline|error|readonly)\b/g, '').trim() + ' sync-' + STATUS; const t2 = el.querySelector('.sync-t'); if (t2) t2.textContent = statusText(); });
  }
  const statusText = () => L_('sync_' + STATUS) + (STATUS === 'saved' && LAST_OK ? ' · ' + LAST_OK.toLocaleTimeString(isAR() ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
  function installStore() {
    window.__STORE__ = {
      get: k => { if (k === KEY) { const v = INITIAL; INITIAL = null; return v; } return MEM.has(k) ? MEM.get(k) : null; },
      set: k => {
        if (k !== KEY) return; // set-aside lists and the like stay in memory for this visit
        if (typeof DB !== 'undefined' && DB && DB.active) { try { localStorage.setItem(activeKey(), DB.active); } catch (e) { /* ignore */ } }
        if (!canEdit()) { setStatus('readonly'); return; }
        WANT = true;
        pump();
      },
      del: () => { /* a shared database is never wiped from one browser */ },
    };
  }
  async function pump() {
    if (RUNNING) return;
    RUNNING = true;
    clearTimeout(RETRY);
    try {
      while (WANT) {
        WANT = false;
        const outcome = await flush();
        if (outcome === 'retry') {
          WANT = true;
          FAILS++;
          RETRY = setTimeout(pump, Math.min(30000, 3000 * FAILS));
          break;
        }
        FAILS = 0;
      }
    } finally { RUNNING = false; }
  }
  const permanent = e => ['42501', '23514', '23502', '22P02', 'PGRST204'].includes(e && e.code) || /violates|permission|check constraint/i.test(String(e && e.message));
  const offline = e => /fetch|network|failed|load failed|timeout/i.test(String(e && (e.message || e)));
  async function flush() {
    if (typeof DB === 'undefined' || !DB || !DB.scenarios) return 'ok';
    const jobs = [];
    Object.keys(DB.scenarios).forEach(id => {
      const sc = DB.scenarios[id];
      if (!ID_OK.test(id)) return;
      const txt = rowText(sc);
      if (BLOCKED.get(id) === txt) return;
      if (!SNAP.scen.has(id)) jobs.push({ id, kind: 'insert', txt });
      else if (SNAP.scen.get(id) !== txt) jobs.push({ id, kind: 'update', txt });
    });
    [...SNAP.scen.keys()].forEach(id => { if (!DB.scenarios[id] && ALLOW_DELETE.has(id)) jobs.push({ id, kind: 'delete' }); });
    const shared = sharedOf(DB), stxt = canon(shared);
    const seedJob = DB.liveSeed && ((DB.liveSeed.meta || {}).sheetModified || '') > SERVER_SEED_MOD;
    if (!jobs.length && stxt === SNAP.db && !seedJob) { setStatus('saved'); return 'ok'; }
    setStatus('saving');
    let again = false, netDown = false;
    for (const j of jobs) {
      try {
        if (j.kind === 'insert') await insertScenario(j.id);
        else if (j.kind === 'update') await updateScenario(j.id);
        else await deleteScenario(j.id);
      } catch (e) {
        if (offline(e)) { again = true; netDown = true; break; }
        if (await lostEditRights(e)) return 'ok';
        if (permanent(e) && j.txt) { BLOCKED.set(j.id, j.txt); notify({ sev: 'bad', title: L_('save_refused_t', { n: NAMES.get(j.id) || (DB.scenarios[j.id] || {}).name || j.id }), lines: [L_('save_refused_m')], noUndo: true }); continue; }
        console.error(e);
        again = true;
      }
    }
    if (!again) {
      try {
        if (stxt !== SNAP.db) await saveShared(shared, stxt);
        if (seedJob) await saveSeed(DB.liveSeed);
      } catch (e) { if (offline(e)) netDown = true; if (!(await lostEditRights(e))) again = true; }
    }
    if (again) { setStatus(netDown || !navigator.onLine ? 'offline' : 'error'); return 'retry'; }
    LAST_OK = new Date();
    setStatus('saved');
    paintStatus();
    return 'ok';
  }
  async function insertScenario(id) {
    const row = toRow(DB.scenarios[id]);
    const { data, error } = await sb.from('scenarios').insert(row).select('version').single();
    if (error) {
      if (error.code === '23505') return adoptServer(id); // someone created the same plan a moment ago
      throw error;
    }
    remember(id, DB.scenarios[id], data.version);
  }
  async function updateScenario(id) {
    const sc = DB.scenarios[id], row = toRow(sc);
    const { data, error } = await sb.from('scenarios').update({ name: row.name, data: row.data, meta: row.meta })
      .eq('id', id).eq('version', SNAP.ver.get(id)).select('version').maybeSingle();
    if (error) throw error;
    if (!data) { // nothing updated: either someone saved first, or this person may no longer edit
      if (await lostEditRights()) return;
      return adoptServer(id);
    }
    remember(id, sc, data.version);
  }
  async function deleteScenario(id) {
    const { error, count } = await sb.from('scenarios').delete({ count: 'exact' }).eq('id', id).eq('version', SNAP.ver.get(id));
    if (error) throw error;
    ALLOW_DELETE.delete(id);
    if (!count) { // changed by someone since: keep their version instead of deleting their work
      const { data: r } = await sb.from('scenarios').select('id, name, data, meta, version, updated_by_name').eq('id', id).maybeSingle();
      if (r) { const sc = takeRow(r); remember(id, sc, r.version); DB.scenarios[id] = sc; refresh(id, true); notify({ sev: 'warn', title: L_('del_kept_t', { n: r.name }), lines: [L_('del_kept_m', { u: r.updated_by_name || '—' })], noUndo: true }); }
      else forget(id);
      return;
    }
    forget(id);
  }
  async function saveShared(shared, stxt) {
    // shared settings (sheet version, ready-made plan list): the latest save wins
    const { error } = await sb.from('app_meta').upsert({ key: 'db', value: shared }).select('version').single();
    if (error) throw error;
    SNAP.db = stxt;
  }
  async function saveSeed(seed) {
    // a sheet pulled inside the planner becomes everyone's sheet data
    const { error } = await sb.from('app_meta').upsert({ key: 'seed', value: seed });
    if (error) throw error;
    SERVER_SEED_MOD = (seed.meta || {}).sheetModified || '';
    delete DB.liveSeed;
  }
  // a plan row from the server, made safe for the page by the planner's own cleaner
  function takeRow(r) { const sc = fromRow(r); try { migrate(sc.data); } catch (e) { console.warn('Plan could not be read', r.id, e); } return sc; }
  // Someone else saved this plan first: load their version, and keep ours (as it is now) beside it as a copy.
  async function adoptServer(id) {
    const { data: r, error } = await sb.from('scenarios').select('id, name, data, meta, version, updated_by_name').eq('id', id).maybeSingle();
    if (error) throw error;
    const mine = DB.scenarios[id];
    if (!r) { forget(id); WANT = true; return; } // it was deleted meanwhile: ours is inserted again on the next pass
    const theirs = takeRow(r);
    remember(id, theirs, r.version);
    if (!mine || canon(mine.data) === canon(theirs.data)) { if (mine) DB.scenarios[id] = theirs; return; }
    const copyId = (id + '-' + Math.random().toString(36).slice(2, 7)).slice(0, 80);
    const copy = Object.assign({}, mine, { id: copyId, name: `${String(mine.name).slice(0, 180)} · ${L_('my_copy')}` });
    DB.scenarios[id] = theirs;
    DB.scenarios[copyId] = copy;
    if (DB.active === id) DB.active = copyId;
    dropHistory(id);
    refresh(id, true);
    WANT = true; // the copy is saved on the next pass
    notify({ sev: 'warn', title: L_('conflict_t', { n: mine.name }), lines: [L_('conflict_m', { u: r.updated_by_name || '—', c: copy.name })], action: ['go', 'reports', L_('scenarios')], noUndo: true });
  }
  // A refused save may mean this person was made a viewer or removed: re-check, and switch to view-only if so.
  async function lostEditRights(e) {
    if (e && !['42501', 'PGRST301'].includes(e.code) && !/permission|jwt/i.test(String(e.message))) return false; // some other error
    const { data: m } = await sb.from('members').select('role').eq('user_id', ME.id).maybeSingle();
    if (m && (m.role === 'admin' || m.role === 'editor')) { ME.role = m.role; return false; }
    ME.role = m ? m.role : 'viewer';
    goReadOnly();
    notify({ sev: 'bad', title: L_('rights_lost_t'), lines: [L_('rights_lost_m')], action: ['cloud.reload', '', L_('reload')], noUndo: true });
    return true;
  }
  function dropHistory(id) {
    for (let i = UNDO.length - 1; i >= 0; i--) if (UNDO[i].sid === id) UNDO.splice(i, 1);
    for (let i = REDO.length - 1; i >= 0; i--) if (REDO[i].sid === id) REDO.splice(i, 1);
  }
  const unsaved = () => {
    if (typeof DB === 'undefined' || !DB || !canEdit()) return false;
    if (WANT || RUNNING) return true;
    return Object.keys(DB.scenarios).some(id => ID_OK.test(id) && BLOCKED.get(id) !== rowText(DB.scenarios[id]) && SNAP.scen.get(id) !== rowText(DB.scenarios[id]));
  };
  window.addEventListener('beforeunload', e => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
  async function settle(ms = 8000) { const end = Date.now() + ms; while ((WANT || RUNNING) && Date.now() < end) await new Promise(r => setTimeout(r, 150)); }

  /* ------------------------------------------------------------ live updates from other members */
  const isDirty = id => DB.scenarios[id] && SNAP.scen.get(id) !== rowText(DB.scenarios[id]);
  let SEED_NOTICE = false, LIVE_DOWN = false, PENDING_PAINT = false;
  // Redraw only when it matters; if someone is typing in the page, wait until they leave the field.
  function refresh(id, force) {
    bump();
    if (!force && id !== DB.active && UI.route !== 'reports') { renderTop(); return; }
    const a = document.activeElement;
    if (a && a.closest && a.closest('#view') && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) {
      if (!PENDING_PAINT) { PENDING_PAINT = true; a.addEventListener('blur', () => { PENDING_PAINT = false; render(); }, { once: true }); }
      return;
    }
    render();
  }
  function closeStalePreview(id) { if (id === DB.active && typeof SM !== 'undefined' && SM) { SM = null; closeModal(); } }
  async function applyRemote(row) {
    const id = row.id;
    if (!ID_OK.test(id) || (SNAP.ver.get(id) || 0) >= row.version) return; // our own save, or older news
    if (isDirty(id)) return; // our next save will notice the clash and keep both versions
    const isNew = !DB.scenarios[id];
    const sc = takeRow(row);
    closeStalePreview(id);
    DB.scenarios[id] = sc;
    remember(id, sc, row.version);
    dropHistory(id);
    refresh(id, isNew);
    toast(L_(isNew ? 'live_add' : 'live_upd', { n: sc.name, u: row.updated_by_name || '—' }), 6000);
  }
  async function onScenarioEvent(p) {
    const id = (p.new && p.new.id) || (p.old && p.old.id);
    if (!id) return;
    if (p.eventType === 'DELETE') {
      if (!SNAP.scen.has(id) || isDirty(id)) return;
      const name = NAMES.get(id) || (DB.scenarios[id] || {}).name || id;
      forget(id);
      if (!DB.scenarios[id]) return;
      closeStalePreview(id);
      delete DB.scenarios[id];
      dropHistory(id);
      if (!Object.keys(DB.scenarios).length) { location.reload(); return; }
      if (DB.active === id) DB.active = DB.scenarios.planC ? 'planC' : Object.keys(DB.scenarios).sort()[0];
      refresh(id, true);
      toast(L_('live_del', { n: name }), 6000);
      return;
    }
    const row = p.new;
    if (row && row.data && row.version && !(p.errors && p.errors.length)) return applyRemote(row);
    const { data: r } = await sb.from('scenarios').select('id, name, data, meta, version, updated_by_name').eq('id', id).maybeSingle();
    if (r) applyRemote(r);
  }
  // after a dropped connection: fetch what changed while we were away
  async function catchUp() {
    const { data: list } = await sb.from('scenarios').select('id, version');
    if (!list) return;
    for (const x of list) if ((SNAP.ver.get(x.id) || 0) < x.version && !isDirty(x.id)) {
      const { data: r } = await sb.from('scenarios').select('id, name, data, meta, version, updated_by_name').eq('id', x.id).maybeSingle();
      if (r) await applyRemote(r);
    }
  }
  function listen() {
    sb.channel('planner-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scenarios' }, p => { onScenarioEvent(p).catch(e => console.error(e)); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_meta', filter: 'key=in.(seed,bundle)' }, () => {
        if (SEED_NOTICE) return;
        SEED_NOTICE = true;
        notify({ sev: 'ok', title: L_('live_seed'), lines: [L_('live_seed_m')], action: ['cloud.reload', '', L_('reload')], noUndo: true });
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED' && LIVE_DOWN) { LIVE_DOWN = false; catchUp().catch(e => console.error(e)); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') LIVE_DOWN = true;
      });
  }

  /* ------------------------------------------------------------ start the planner, then add the website parts */
  function bootPlanner() {
    show('loading', T('starting'));
    const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('script ' + src)); document.body.appendChild(s); });
    load(CFG.app).then(() => {
      extend();
      gate.hidden = true;
      gate.innerHTML = '';
      document.body.classList.add('signed-in');
      if (!canEdit()) setStatus('readonly');
      listen();
      const h1 = document.querySelector('#top h1');
      if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus(); }
      if (PW_JUST_CHANGED) toast(L_('pw_changed'));
    }).catch(e => { console.error(e); show('error', T('generic')); });
  }
  const L_ = (k, v) => t(k, v); // the planner's text function, once it is running

  function goReadOnly() {
    document.body.classList.add('ro');
    window.commit = function () { toast(L_('view_only')); render(); return false; }; // re-render so refused inputs show the stored value
    ['sheet.keep', 'sheet.apply', 'sheet.pull', 'sc.ren', 'sc.dup', 'sc.new', 'sc.del', 'sc.seed', 'import.json', 'import.paste', 'trainer.new', 'smart', 'apply.max']
      .forEach(k => { if (ACT[k]) ACT[k] = () => toast(L_('view_only')); });
    setStatus('readonly');
    renderTop();
  }

  function extend() {
    Object.assign(L, {
      users: ['المستخدمون', 'Users'], sub_users: ['حسابات الدخول والصلاحيات وسجل النشاط', 'Sign-in accounts, roles and the activity log'],
      my_account: ['حسابي', 'My account'], role_admin: ['مسؤول النظام', 'Admin'], role_editor: ['محرر', 'Editor'], role_viewer: ['مشاهد', 'Viewer'],
      role_admin_d: ['كل شيء، وإدارة المستخدمين', 'Everything, and manages users'], role_editor_d: ['يعدّل الخطط والجداول', 'Changes plans and timetables'], role_viewer_d: ['يشاهد فقط', 'Views only'],
      view_only: ['صلاحيتك مشاهدة فقط، فلا تُحفظ التعديلات.', 'You have view-only access, so changes are not saved.'],
      view_only_banner: ['مشاهدة فقط', 'View only'],
      add_user: ['إضافة مستخدم', 'Add user'], role: ['الصلاحية', 'Role'], last_seen: ['آخر دخول', 'Last sign-in'], never: ['لم يدخل بعد', 'Never'],
      status_col: ['الحالة', 'Status'], actions_col: ['إجراءات', 'Actions'], when_col: ['الوقت', 'When'], who_col: ['من', 'Who'], what_col: ['ماذا', 'What'],
      temp_pw: ['كلمة مرور مؤقتة', 'Temporary password'], new_temp: ['كلمة جديدة', 'Generate another'], copy: ['نسخ', 'Copy'],
      temp_note: ['سيُطلب من المستخدم تغييرها عند أول دخول.', 'They will be asked to change it at first sign-in.'],
      reset_pw: ['إعادة تعيين كلمة المرور', 'Reset password'], remove_user: ['إزالة', 'Remove'],
      remove_q: ['إزالة {n}؟ لن يستطيع الدخول بعد الآن.', 'Remove {n}? They will no longer be able to sign in.'],
      reset_q: ['تعيين كلمة مرور مؤقتة جديدة لـ {n}؟ كلمة مروره الحالية تتوقف فورًا.', 'Set a new temporary password for {n}? Their current password stops working now.'],
      role_q: ['تغيير صلاحية {n} إلى «{r}»؟', 'Change {n} to {r}?'], role_done: ['{n} الآن «{r}»', '{n} is now {r}'], removed_done: ['أُزيل {n}', '{n} was removed'],
      creds_t: ['بيانات الدخول', 'Sign-in details'], creds_d: ['أرسلها للمستخدم بطريقة آمنة. لن تظهر كلمة المرور مرة أخرى، فانسخها قبل الإغلاق.', 'Send these to the person privately. The password is not shown again, so copy it before closing.'],
      creds_copied: ['نُسخت بيانات الدخول', 'Sign-in details copied'], link: ['الرابط', 'Link'], done_ok: ['تم', 'Done'], close_creds: ['نسختها، أغلق', 'Copied, close'],
      must_change: ['بانتظار تغيير كلمة المرور', 'Must change password'], active_acc: ['نشط', 'Active'], you: ['أنت', 'You'],
      own_pw_hint: ['لتغيير كلمة مرورك استخدم «حسابي».', 'To change your own password, use My account.'],
      activity: ['سجل النشاط', 'Activity'], activity_d: ['آخر 150 تغييرًا: من غيّر ماذا ومتى', 'The last 150 changes: who changed what, and when'], activity_empty: ['لا يوجد نشاط بعد.', 'No activity yet.'],
      refresh: ['تحديث', 'Refresh'],
      e_exists: ['هذا البريد مضاف مسبقًا.', 'That email is already added.'], e_last_admin: ['لا يمكن إزالة آخر مسؤول للنظام أو تغيير صلاحيته.', 'You cannot remove or demote the last admin.'],
      e_self: ['لا يمكنك إزالة حسابك.', 'You cannot remove your own account.'], e_server: ['تعذّر التنفيذ. حاول مرة أخرى.', 'That did not work. Try again.'],
      e_email: ['البريد الإلكتروني غير صحيح.', 'That email address is not valid.'], e_pw: ['كلمة المرور أقل من 8 أحرف.', 'The password is shorter than 8 characters.'],
      change_pw: ['تغيير كلمة المرور', 'Change password'], signout: ['تسجيل الخروج', 'Sign out'], pw_changed: ['تم تغيير كلمة المرور', 'Password changed'],
      sync_saved: ['محفوظ على الخادم', 'Saved'], sync_saving: ['جارٍ الحفظ…', 'Saving…'], sync_offline: ['غير متصل، سيُعاد الحفظ تلقائيًا', 'Offline; will retry'],
      sync_error: ['تعذّر الحفظ، سيُعاد تلقائيًا', 'Save failed; retrying'], sync_readonly: ['مشاهدة فقط', 'View only'],
      sync_warn_m: ['استمر في العمل؛ ستُحفظ التعديلات عند عودة الاتصال. لا تغلق الصفحة قبل أن تظهر «محفوظ».', 'Keep working; changes are saved when the connection is back. Do not close the page before it says Saved.'],
      save_refused_t: ['رفض الخادم حفظ «{n}»', 'The server refused to save “{n}”'], save_refused_m: ['التعديل الأخير لهذه الخطة لم يُحفظ. غيّر الاسم أو البيانات ثم حاول مرة أخرى.', 'The last change to this plan was not saved. Change the name or data, then it is tried again.'],
      rights_lost_t: ['لم تعد تملك صلاحية التعديل', 'You can no longer edit'], rights_lost_m: ['غيّر مسؤول النظام صلاحيتك. أعد التحميل لترى آخر نسخة محفوظة.', 'The admin changed your role. Reload to see the last saved version.'],
      del_kept_t: ['لم تُحذف «{n}»', '“{n}” was not deleted'], del_kept_m: ['عدّلها {u} بعد آخر تحميل لك، فبقيت نسخته.', '{u} changed it after you loaded it, so their version was kept.'],
      my_copy: ['نسختي', 'my copy'], conflict_t: ['عدّل شخص آخر «{n}» في نفس الوقت', 'Someone else changed “{n}” at the same time'],
      conflict_m: ['حُمّلت نسخة {u}، وحُفظت تعديلاتك في «{c}» حتى لا تضيع.', '{u}’s version is loaded; your changes are kept in “{c}” so nothing is lost.'],
      live_upd: ['عدّل {u} الخطة «{n}»', '{u} updated “{n}”'], live_add: ['أضاف {u} الخطة «{n}»', '{u} added “{n}”'], live_del: ['حُذفت الخطة «{n}»', '“{n}” was deleted'],
      live_seed: ['وصلت بيانات جديدة من الشيت', 'New data from the sheet'], live_seed_m: ['أعد التحميل لرؤيتها.', 'Reload to see it.'], reload: ['إعادة التحميل', 'Reload'],
      wipe_cloud: ['المسح الكامل غير متاح في النسخة المشتركة.', 'Wiping everything is not available in the shared version.'],
      unsaved_q: ['بعض التعديلات لم تُحفظ بعد على الخادم. تسجيل الخروج الآن قد يضيّعها. هل تخرج على أي حال؟', 'Some changes are not on the server yet. Signing out now may lose them. Sign out anyway?'],
      loading_users: ['جارٍ التحميل…', 'Loading…'], new_pw: ['كلمة المرور الجديدة', 'New password'], confirm_pw: ['تأكيد كلمة المرور', 'Confirm password'],
      // the planner's own words that described the offline, single-browser version
      storage_d: ['تُحفظ الخطط على الخادم المشترك لكل الأعضاء.', 'Plans are saved to the shared server for every member.'],
      backup_d: ['احفظ كل الخطط في ملف. الاستعادة تضيف خططه كخطط جديدة ولا تحذف شيئًا.', 'Save every plan to a file. Restoring adds its plans as new plans and deletes nothing.'],
      paste_hint: ['الصق نسخة احتياطية (JSON). ستُضاف خططها كخطط جديدة، ولا يُستبدل أو يُحذف شيء.', 'Paste a backup (JSON). Its plans are added as new plans; nothing is replaced or deleted.'],
      danger: ['خطة جديدة', 'New plan'],
      sheet_pull: ['تحميل الشيت (.xlsx)', 'Load the sheet (.xlsx)'],
      pull_pick_q: ['نزّل الشيت من Google Sheets (File → Download → Microsoft Excel) ثم اختر الملف. تصل البيانات الجديدة لكل الأعضاء.', 'Download the sheet from Google Sheets (File → Download → Microsoft Excel), then pick the file. The new data reaches every member.'],
    });
    IC.users = ic('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c2.3.1 4.3 1.6 4.9 4.8"/>');
    IC.user = ic('<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/>');
    IC.signout = ic('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>');
    if (isAdmin()) { const g = ROUTES.find(r => r[0] === 'nav_sys'); if (g && !g[1].includes('users')) g[1].push('users'); }

    // account button + save status in the top bar (visible at every width)
    const baseTop = window.renderTop;
    window.renderTop = function () {
      baseTop();
      const roleCls = ME.role === 'admin' ? 'brand' : ME.role === 'editor' ? 'info' : 'mute';
      const grp = document.createElement('div');
      grp.className = 'tb-group acct-group';
      grp.innerHTML = `${!canEdit() ? `<span class="pill mute ro-pill">${esc(L_('view_only_banner'))}</span>` : ''}
        <span class="sync-pill sync-${STATUS}" data-sync title="${esc(statusText())}"><i aria-hidden="true"></i><span class="sync-t">${esc(statusText())}</span></span>
        <button class="btn sm acct-chip" data-act="cloud.me" aria-haspopup="dialog" aria-label="${esc(`${L_('my_account')}: ${ME.name}, ${L_('role_' + ME.role)}`)}">${IC.user}<span class="acct-name">${esc(ME.name)}</span><span class="pill ${roleCls}">${esc(L_('role_' + ME.role))}</span></button>`;
      const top = document.getElementById('top'), last = top.querySelector('.tb-group:last-child');
      if (last) top.insertBefore(grp, last); else top.appendChild(grp);
    };
    // side rail: save status and where the data comes from (no "this browser only" wording)
    window.renderFoot = function () {
      const el = document.getElementById('railFoot');
      if (!el) return;
      const m = DB.meta || {};
      el.innerHTML = `<div class="sync-line sync-${STATUS}" data-sync><i aria-hidden="true"></i><span class="sync-t">${esc(statusText())}</span></div>
        <div>${t('source')}: <b>${esc(m.source || '')}</b></div>${sheetDate() ? `<div>${t('sheet_as_of')}: <b>${fmtD(sheetDate(), 'long')}</b></div>` : ''}<div>${t('storage_d')}</div>`;
    };
    if (!document.getElementById('syncLive')) { const s = document.createElement('div'); s.id = 'syncLive'; s.className = 'sr-only'; s.setAttribute('role', 'status'); document.body.appendChild(s); }

    if (!canEdit()) goReadOnly();
    ACT.wipe = () => toast(L_('wipe_cloud'));
    const baseDel = ACT['sc.del'];
    if (canEdit() && baseDel) ACT['sc.del'] = el => { ALLOW_DELETE.add(el.dataset.v); baseDel(el); }; // only a person deletes a shared plan
    ACT['cloud.reload'] = () => location.reload();
    ACT['cloud.me'] = accountForm;
    ACT['cloud.signout'] = signOut;
    ACT['cu.add'] = addUserForm;
    ACT['cu.reset'] = el => resetForm(el.dataset.v);
    ACT['cu.del'] = el => removeUser(el.dataset.v);
    ACT['cu.copy'] = el => { copyText(el.dataset.v, L_('creds_copied')); };
    ACT['cu.refresh'] = () => { USERS.list = null; USERS.at = 0; refreshUsers(); };
    CHG['cu.role'] = el => changeRole(el.dataset.v, el.value, el);
    if (isAdmin()) {
      VIEWS.users = usersView;
      if (location.hash === '#users') UI.route = 'users';
    } else if (UI.route === 'users' || location.hash === '#users') {
      UI.route = 'dashboard';
      history.replaceState(null, '', '#dashboard');
    }
    render();
  }

  async function signOut() {
    await settle();
    if (unsaved()) { confirmBox(L_('unsaved_q'), async () => { await sb.auth.signOut(); location.reload(); }, { ok: L_('signout') }); return; }
    await sb.auth.signOut();
    location.reload();
  }

  /* ------------------------------------------------------------ my account */
  function accountForm() {
    openModal({
      title: L_('my_account'), narrow: true, ok: L_('change_pw'), focus: '[data-act="cloud.signout"]',
      body: `<div class="stack" style="gap:12px">
        <div class="acct-card">${IC.user}<div><b>${esc(ME.name)}</b><div class="mono acct-mail">${esc(ME.email)}</div></div>
          <span class="pill ${ME.role === 'admin' ? 'brand' : ME.role === 'editor' ? 'info' : 'mute'}">${esc(L_('role_' + ME.role))}</span></div>
        <div class="acct-note">${esc(L_('role_' + ME.role + '_d'))}</div>
        <label class="field"><span>${esc(L_('new_pw'))}</span><input class="input" type="password" name="pw" autocomplete="new-password" minlength="8" aria-describedby="acctHint"></label>
        <label class="field"><span>${esc(L_('confirm_pw'))}</span><input class="input" type="password" name="pw2" autocomplete="new-password" minlength="8"></label>
        <div class="acct-note" id="acctHint">${esc(T('pw_rules'))}</div>
        <div><button type="button" class="btn ghost danger" data-act="cloud.signout">${IC.signout}${esc(L_('signout'))}</button></div></div>`,
      onOk: f => {
        const pw = f.pw.value;
        if (pw.length < 8) { f.pw.setAttribute('aria-invalid', 'true'); f.pw.focus(); return L_('e_pw'); }
        if (pw !== f.pw2.value) { f.pw2.setAttribute('aria-invalid', 'true'); f.pw2.focus(); return T('pw_mismatch'); }
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        sb.auth.updateUser({ password: pw }).then(({ error }) => {
          btn.disabled = false;
          const box = document.querySelector('#modalHost .modal-err');
          if (error) { if (box) box.textContent = /same_password|different from the old/i.test(String(error.code || error.message)) ? T('pw_same_current') : authMsg(error); return; }
          sb.rpc('password_changed').then(() => {}, () => {});
          closeModal(); toast(L_('pw_changed'));
        });
        return '';
      },
    });
  }

  /* ------------------------------------------------------------ users page (admins) */
  const USERS = { list: null, audit: null, busy: false, err: '', at: 0 };
  async function fnCall(action, payload) {
    const { data, error } = await sb.functions.invoke('admin-users', { body: Object.assign({ action }, payload || {}) });
    if (error) throw new Error(await fnError(error));
    return data;
  }
  const errText = code => L_({ exists: 'e_exists', last_admin: 'e_last_admin', self: 'e_self', bad_email: 'e_email', weak_password: 'e_pw' }[code] || 'e_server');
  async function refreshUsers(keepFocus) {
    if (USERS.busy) return;
    USERS.busy = true;
    try {
      const [l, a] = await Promise.all([
        fnCall('list'),
        sb.from('audit_log').select('at, user_name, action, detail').order('at', { ascending: false }).limit(150),
      ]);
      USERS.list = l.members || [];
      USERS.audit = a.data || [];
      USERS.err = '';
      USERS.at = Date.now();
    } catch (e) { USERS.err = errText(e.message); }
    USERS.busy = false;
    if (UI.route === 'users') {
      render();
      if (keepFocus) { const el = document.querySelector(keepFocus); if (el) el.focus(); }
    }
  }
  const nameOf = u => u.name || u.email;
  function usersView() {
    if (!isAdmin()) return `<div class="empty">—</div>`;
    if ((!USERS.list || Date.now() - USERS.at > 30000) && !USERS.busy && !USERS.err) refreshUsers();
    if (!USERS.list) {
      return USERS.err ? `<div class="banner bad">${IC.alert}<div>${esc(USERS.err)}</div><button class="btn sm" data-act="cu.refresh">${esc(L_('refresh'))}</button></div>`
        : `<div class="panel"><div class="panel-b muted" role="status">${esc(L_('loading_users'))}</div></div>`;
    }
    const when = s => (s ? esc(new Date(s).toLocaleString(isAR() ? 'ar-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })) : `<span class="muted">${esc(L_('never'))}</span>`);
    const rows = USERS.list.map(u => {
      const self = u.user_id === ME.id, n = nameOf(u);
      return `<tr><td><div class="name">${esc(n)}${self ? ` <span class="pill mute">${esc(L_('you'))}</span>` : ''}</div><div class="sub mono">${esc(u.email)}</div></td>
        <td><select class="input sm" data-chg="cu.role" data-v="${esc(u.user_id)}" aria-label="${esc(`${L_('role')}: ${n}`)}" ${self ? `disabled title="${esc(L_('own_pw_hint'))}"` : ''}>
          ${['admin', 'editor', 'viewer'].map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${esc(L_('role_' + r))}</option>`).join('')}</select></td>
        <td class="sub">${when(u.last_sign_in_at)}</td>
        <td>${u.must_change_password ? `<span class="pill warn">${esc(L_('must_change'))}</span>` : `<span class="pill ok">${esc(L_('active_acc'))}</span>`}</td>
        <td>${self ? `<span class="sub">${esc(L_('own_pw_hint'))}</span>` : `<div class="row" style="gap:4px;flex-wrap:nowrap">
          <button class="btn sm" data-act="cu.reset" data-v="${esc(u.user_id)}" aria-label="${esc(`${L_('reset_pw')}: ${n}`)}">${esc(L_('reset_pw'))}</button>
          <button class="btn sm icon ghost danger" data-act="cu.del" data-v="${esc(u.user_id)}" aria-label="${esc(`${L_('remove_user')}: ${n}`)}" title="${esc(L_('remove_user'))}">${IC.trash}</button></div>`}</td></tr>`;
    }).join('');
    const audit = (USERS.audit || []).map(a => `<tr><td class="when">${esc(new Date(a.at).toLocaleString(isAR() ? 'ar-u-nu-latn' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }))}</td>
      <td><b>${esc(a.user_name || '—')}</b></td><td>${esc(a.action)}</td></tr>`).join('');
    return `<div class="stack">
      ${USERS.err ? `<div class="banner bad">${IC.alert}<div>${esc(USERS.err)}</div><button class="btn sm" data-act="cu.refresh">${esc(L_('refresh'))}</button></div>` : ''}
      <section class="panel"><div class="panel-h"><h2>${esc(L_('users'))}</h2><span class="hint">${esc(L_('role_admin'))}: ${esc(L_('role_admin_d'))} · ${esc(L_('role_editor'))}: ${esc(L_('role_editor_d'))} · ${esc(L_('role_viewer'))}: ${esc(L_('role_viewer_d'))}</span>
        <div class="grow"></div><button class="btn sm primary" data-act="cu.add">${IC.plus}${esc(L_('add_user'))}</button></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('name'))}</th><th>${esc(L_('role'))}</th><th>${esc(L_('last_seen'))}</th><th>${esc(L_('status_col'))}</th><th>${esc(L_('actions_col'))}</th></tr></thead><tbody>${rows}</tbody></table></div></section>
      <section class="panel"><div class="panel-h"><h2>${esc(L_('activity'))}</h2><span class="hint">${esc(L_('activity_d'))}</span><div class="grow"></div>
        <button class="btn sm ghost" data-act="cu.refresh">${IC.refresh || ''}${esc(L_('refresh'))}</button></div>
        <div class="panel-b log" style="max-height:420px;overflow:auto">${audit ? `<table class="tbl"><thead><tr><th>${esc(L_('when_col'))}</th><th>${esc(L_('who_col'))}</th><th>${esc(L_('what_col'))}</th></tr></thead><tbody>${audit}</tbody></table>`
          : `<div class="muted">${esc(L_('activity_empty'))}</div>`}</div></section></div>`;
  }
  const PW_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  function tempPassword(n = 12) {
    const out = [];
    while (out.length < n) { const r = crypto.getRandomValues(new Uint8Array(1))[0]; if (r < 228) out.push(PW_ABC[r % PW_ABC.length]); } // no modulo bias
    return out.join('');
  }
  const siteLink = () => location.origin + location.pathname;
  function showCreds(email, pw) {
    const text = `${L_('link')}: ${siteLink()}\n${T('email')}: ${email}\n${L_('temp_pw')}: ${pw}`;
    openModal({
      title: L_('creds_t'), narrow: true, ok: L_('close_creds'), sticky: true, focus: '[data-act="cu.copy"]',
      body: `<p class="acct-note" id="credsNote" style="margin:0 0 10px">${esc(L_('creds_d'))}</p>
        <pre class="creds mono" aria-describedby="credsNote">${esc(text)}</pre><button type="button" class="btn primary" data-act="cu.copy" data-v="${esc(text)}">${IC.copy}${esc(L_('copy'))}</button>`,
      onOk: () => {},
    });
  }
  function addUserForm() {
    const pw = tempPassword();
    openModal({
      title: L_('add_user'), narrow: true, ok: L_('add_user'),
      body: `<div class="stack" style="gap:12px">
        <label class="field"><span>${esc(t('name'))}</span><input class="input" name="name" autocomplete="off" dir="auto"></label>
        <label class="field"><span>${esc(T('email'))}</span><input class="input" name="email" type="email" dir="ltr" autocomplete="off"></label>
        <label class="field"><span>${esc(L_('role'))}</span><select class="input" name="role">
          ${['editor', 'viewer', 'admin'].map(r => `<option value="${r}">${esc(L_('role_' + r))} — ${esc(L_('role_' + r + '_d'))}</option>`).join('')}</select></label>
        <div class="field"><label for="cuPw">${esc(L_('temp_pw'))}</label>
          <div class="pw-row"><input class="input mono" id="cuPw" name="pw" value="${pw}" dir="ltr" autocomplete="off" aria-describedby="cuPwNote">
          <button type="button" class="btn" data-g2="regen">${esc(L_('new_temp'))}</button></div><small id="cuPwNote">${esc(L_('temp_note'))}</small></div></div>`,
      onOpen: f => { f.querySelector('[data-g2="regen"]').addEventListener('click', () => { f.pw.value = tempPassword(); f.pw.focus(); }); },
      onOk: f => {
        const email = f.email.value.trim().toLowerCase(), password = f.pw.value, name = f.name.value.trim(), role = f.role.value;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { f.email.setAttribute('aria-invalid', 'true'); f.email.focus(); return L_('e_email'); }
        if (password.length < 8) { f.pw.setAttribute('aria-invalid', 'true'); f.pw.focus(); return L_('e_pw'); }
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        fnCall('create', { email, password, name, role }).then(() => {
          closeModal(); USERS.at = 0; refreshUsers(); showCreds(email, password);
        }).catch(e => { btn.disabled = false; const m = document.querySelector('#modalHost .modal-err'); if (m) m.textContent = errText(e.message); });
        return '';
      },
    });
  }
  const userById = id => (USERS.list || []).find(u => u.user_id === id) || {};
  function resetForm(id) {
    const u = userById(id);
    confirmBox(L_('reset_q', { n: nameOf(u) }), () => {
      const pw = tempPassword();
      fnCall('reset_password', { user_id: id, password: pw }).then(() => { USERS.at = 0; refreshUsers(); showCreds(u.email, pw); })
        .catch(e => toast(errText(e.message), 6000));
    }, { ok: L_('reset_pw'), danger: false });
  }
  function removeUser(id) {
    const u = userById(id);
    confirmBox(L_('remove_q', { n: nameOf(u) }), () => {
      fnCall('delete', { user_id: id }).then(() => { USERS.at = 0; refreshUsers(); toast(L_('removed_done', { n: nameOf(u) })); })
        .catch(e => toast(errText(e.message), 6000));
    }, { ok: L_('remove_user') });
  }
  function changeRole(id, role, el) {
    const u = userById(id), sel = `select[data-v="${CSS.escape(id)}"]`;
    // a role changes only after a clear yes (arrow keys on a closed list fire "change" in some browsers)
    el.value = u.role;
    openModal({
      title: L_('role'), narrow: true, ok: L_('role_' + role),
      body: `<p style="margin:0">${esc(L_('role_q', { n: nameOf(u), r: L_('role_' + role) }))}</p><p class="acct-note" style="margin:8px 0 0">${esc(L_('role_' + role + '_d'))}</p>`,
      onOk: () => {
        fnCall('update', { user_id: id, role }).then(() => { u.role = role; USERS.at = 0; refreshUsers(sel); toast(L_('role_done', { n: nameOf(u), r: L_('role_' + role) })); })
          .catch(e => { toast(errText(e.message), 6000); USERS.at = 0; refreshUsers(sel); });
      },
    });
  }

  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && BOOTED()) location.reload(); });
  start();
})();
