'use strict';
/* RPI Manpower Planner — trainers, courses, sections, rooms and weekly load across staggered batch terms. */
let SEED = window.__SEED__; // replaced at run time by data pulled from the sheet when that is newer
const ARTIFACT = !!window.__ARTIFACT__; // inside a claude.ai link: printing is not available, downloads go through the viewer
let DL = null; // the link's `downloads` capability (null until granted, or when this view cannot save files)
const canDownload = () => !ARTIFACT || !!DL;
const KEY = 'rpi-manpower-planner/v1';
const UIKEY = 'rpi-manpower-planner/ui/v1';
// Where plans are kept: this browser (offline file, claude.ai link), or the shared database when the website
// signs people in (src/cloud.js installs window.__STORE__ before this script runs). UI preferences stay in the browser.
const STORE = window.__STORE__ || {
  get: k => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  del: k => localStorage.removeItem(k),
};
const DAY = 864e5;

/* ============================================================ 1. utils */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const uid = (p = 'x') => p + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7);
const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
const r1 = n => Math.round(n * 10) / 10;
const fmtN = n => { const v = r1(n); return Number.isInteger(v) ? String(v) : v.toFixed(1); };
const pct = n => Math.round(n * 100) + '%';
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const P = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const ISO = ms => new Date(ms).toISOString().slice(0, 10);
const addDays = (s, n) => ISO(P(s) + n * DAY);
const dow = s => new Date(P(s)).getUTCDay();
const sundayOf = s => addDays(s, -dow(s));
const nextSunday = s => addDays(s, (7 - dow(s)) % 7 || 7);
const todayISO = () => { const d = new Date(); return ISO(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };
const weeksBetween = (a, b) => Math.max(1, Math.ceil((P(b) - P(a) + DAY) / (7 * DAY)));
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

/* ============================================================ 2. i18n */
const L = {
  appName: ['مخطط القوى التدريبية', 'Manpower Planner'],
  appSub: ['قسم التدريب · RPI', 'Training Department · RPI'],
  nav_main: ['التخطيط', 'Planning'], nav_data: ['البيانات الأساسية', 'Master data'], nav_sys: ['النظام', 'System'],
  dashboard: ['لوحة القيادة', 'Dashboard'], timeline: ['الخط الزمني والأحمال', 'Timeline & load'],
  assign: ['توزيع المقررات', 'Course assignment'], trainers: ['المدربون', 'Trainers'], batches: ['الدفعات والفصول', 'Batches & terms'],
  plan: ['الخطة الدراسية', 'Study plan'], rooms: ['القاعات والمعامل والورش', 'Rooms, labs & workshops'],
  reports: ['التقارير والسيناريوهات', 'Reports & scenarios'], prefs: ['الإعدادات', 'Settings'],
  sub_dashboard: ['ملخص الفترة المختارة وما يحتاج قرارك', 'The selected period and what needs your decision'],
  sub_timeline: ['حمل كل مدرب أسبوعًا بأسبوع مع تداخل الدفعات', 'Each trainer’s weekly load against overlapping batches'],
  sub_assign: ['اختر الدفعة والفصل ثم وزّع الشعب على المدربين', 'Pick a batch term, then split its sections between trainers'],
  sub_trainers: ['الطاقة والحمل والتأهيل لكل مدرب', 'Capacity, load and qualifications per trainer'],
  sub_batches: ['تواريخ كل فصل لكل دفعة، بما فيها الدفعات المتأخرة', 'Term dates per batch, including off-cycle intakes'],
  sub_plan: ['المقررات وساعاتها (نظري، معمل، ورشة، تمارين) ومن يدرّسها', 'Courses, their L/Lab/WS/T hours and who can teach them'],
  sub_rooms: ['السعة والتجهيزات والطلب الأسبوعي', 'Capacity, equipment and weekly demand'],
  sub_reports: ['تصدير Excel، نسخ احتياطي، مقارنة الخطط وسجل التغييرات', 'Excel export, backups, plan comparison and change log'],
  sub_prefs: ['حدود المدربين، قواعد الحساب، التوزيع الذكي، التقويم والأقسام', 'Trainer limits, calculation rules, Smart assign, calendar and departments'],
  window: ['فترة التخطيط', 'Planning period'], scenario: ['الخطة', 'Plan'],
  undo: ['تراجع', 'Undo'], redo: ['إعادة', 'Redo'], theme: ['المظهر', 'Theme'],
  saved: ['حُفظ تلقائيًا', 'Autosaved'], source: ['المصدر', 'Source'], today: ['اليوم', 'Today'],
  h: ['س', 'h'], hpw: ['س/أسبوع', 'h/wk'], weeks: ['أسابيع', 'weeks'], wk: ['أسبوع', 'week'],
  semN: ['الفصل {n}', 'Semester {n}'], sN: ['ف{n}', 'S{n}'],
  st_active: ['نشط', 'Active'], st_vacancy: ['شاغر · توظيف', 'Vacancy'], st_inactive: ['غير نشط', 'Inactive'],
  bs_active: ['نشطة', 'Active'], bs_planned: ['مخطط لها', 'Planned'], bs_graduated: ['متخرجة', 'Graduated'],
  rt_classroom: ['قاعة دراسية', 'Classroom'], rt_lab: ['معمل حاسب', 'Computer lab'], rt_workshop: ['ورشة', 'Workshop'], rt_meeting: ['قاعة اجتماعات', 'Meeting room'],
  rtp_classroom: ['القاعات الدراسية', 'Classrooms'], rtp_lab: ['المعامل', 'Labs'], rtp_workshop: ['الورش', 'Workshops'],
  k_L: ['نظري', 'Lecture'], k_LB: ['معمل', 'Lab'], k_W: ['ورشة', 'Workshop'], k_T: ['تمارين', 'Tutorial'],
  // dashboard
  kpi_trainees: ['المتدربون في الذروة', 'Trainees at peak'], kpi_trainers: ['المدربون النشطون', 'Active trainers'],
  kpi_ratio: ['متدرب لكل مدرب', 'Trainees per trainer'], kpi_util: ['متوسط الاستغلال', 'Average utilization'],
  kpi_missing: ['شعب بلا مدرب', 'Sections without trainer'], kpi_hire: ['احتياج التوظيف', 'Hiring need'],
  planned_n: ['منهم {n} مخطط لهم', '{n} of them planned'], target: ['المستهدف {a}–{b}', 'Target {a}–{b}'],
  over_n: ['{n} فوق الطاقة', '{n} over capacity'], in_courses: ['في {n} مقررات', 'in {n} courses'],
  fte: ['مدرب', 'FTE'], no_hire: ['لا يلزم توظيف', 'No hiring needed'],
  alerts: ['ما يحتاج قرارك', 'Needs your decision'], alerts_none: ['لا توجد تنبيهات في هذه الفترة.', 'Nothing needs attention in this period.'],
  demand_cap: ['الطلب الأسبوعي مقابل طاقة القسم', 'Weekly demand vs department capacity'],
  demand_hint: ['الأعمدة المخططة = شعب بلا مدرب · الخط المتقطع = الطاقة', 'Hatched = unassigned sections · dashed line = capacity'],
  batches_on_time: ['الدفعات على الخط الزمني', 'Batches on the timeline'],
  dept_summary: ['الأقسام', 'Departments'], dept: ['القسم', 'Department'], capacity: ['الطاقة', 'Capacity'],
  peak_demand: ['ذروة الطلب', 'Peak demand'], gap: ['العجز', 'Shortfall'], util: ['الاستغلال', 'Utilization'],
  status_line: ['{a} فوق الطاقة · {b} شعبة بلا مدرب · {c} تداخل دفعات', '{a} over capacity · {b} unassigned sections · {c} batch overlaps'],
  // alerts
  al_overlap_t: ['تداخل: {a} و{b} في {s} معًا', 'Overlap: {a} and {b} both in {s}'],
  al_overlap_m: ['من {from} إلى {to} ({n} أسابيع). نفس المقررات ({c}) تعمل مرتين في نفس الوقت، فيتضاعف الطلب على مدربيها.', 'From {from} to {to} ({n} weeks). The same courses ({c}) run twice at once, so demand on their trainers doubles.'],
  al_selfoverlap_t: ['تواريخ متداخلة داخل {a}', 'Term dates overlap inside {a}'],
  al_selfoverlap_m: ['{s1} ينتهي بعد بداية {s2}. صحّح التواريخ من صفحة الدفعات.', '{s1} ends after {s2} starts. Fix the dates on the Batches page.'],
  al_over_t: ['{n}: {h} س/أسبوع من أصل {m}', '{n}: {h} h/wk of {m}'],
  al_over_m: ['الذروة أسبوع {w}. السبب: {why}', 'Peak in the week of {w}. Load: {why}'],
  al_missing_t: ['{b}: {n} شعبة بلا مدرب', '{b}: {n} sections without a trainer'],
  al_missing_m: ['في {c}. استخدم التوزيع التلقائي أو أسندها يدويًا.', 'In {c}. Use auto-assign or assign them by hand.'],
  al_overasg_t: ['{b} · {c}: مسند {a} من {r} شعب', '{b} · {c}: {a} of {r} sections assigned'],
  al_overasg_m: ['عدد الشعب المسندة أكبر من عدد شعب الدفعة.', 'More sections are assigned than the batch has.'],
  al_hire_t: ['{d}: عجز {n} مدرب', '{d}: short by {n} trainer(s)'],
  al_hire_m: ['أسبوع {w}: الطلب {dm} س مقابل طاقة {cp} س. إعادة التوزيع وحدها لا تكفي.', 'Week of {w}: demand {dm} h against {cp} h capacity. Rebalancing alone will not close it.'],
  al_rebal_t: ['{d}: يمكن الحل بإعادة التوزيع', '{d}: fixable by rebalancing'],
  al_rebal_m: ['يوجد مدربون فوق الطاقة، لكن مجموع القسم ({dm} س) أقل من طاقته ({cp} س) في الذروة.', 'Some trainers are over capacity, but the department total ({dm} h) stays under its capacity ({cp} h) at peak.'],
  al_room_t: ['{r}: الطلب {p} من الطاقة', '{r}: demand at {p} of capacity'],
  al_room_m: ['أسبوع {w}: {dm} حصة مطلوبة مقابل {cp} حصة متاحة ({n} × {pp} حصة).', 'Week of {w}: {dm} periods needed against {cp} available ({n} × {pp} periods).'],
  al_bld_t: ['المتدربون في RPI ({n}) أكثر من سعة المبنى ({c})', 'RPI trainees ({n}) exceed building capacity ({c})'],
  al_bld_m: ['في أسبوع {w}. راجع توزيع الفترات أو التدريب عن بعد.', 'In the week of {w}. Review shifts or online delivery.'],
  al_ratio_t: ['نسبة المتدربين للمدربين {r} خارج المستهدف', 'Trainee-to-trainer ratio {r} is outside the target'],
  al_ratio_m: ['المستهدف بين {a} و{b}.', 'The target is between {a} and {b}.'],
  al_inactive_t: ['{n} مسند له تدريس وحالته "{s}"', '{n} has teaching but is marked "{s}"'],
  al_inactive_m: ['{c}. فعّل المدرب أو انقل الشعب.', '{c}. Activate the trainer or move the sections.'],
  al_unq_t: ['{n} يدرّس {c} وليس ضمن المؤهلين', '{n} teaches {c} but is not on its qualified list'],
  al_unq_m: ['أضفه لقائمة المؤهلين من الخطة الدراسية إذا كان هذا مقصودًا.', 'Add them to the qualified list in the study plan if this is intended.'],
  go_assign: ['افتح التوزيع', 'Open assignment'], go_trainer: ['اعرض المدرب', 'View trainer'], go_timeline: ['اعرض الخط الزمني', 'View timeline'],
  go_batches: ['الدفعات', 'Batches'], go_rooms: ['القاعات', 'Rooms'], go_plan: ['الخطة', 'Plan'],
  // timeline
  tl_batches: ['الدفعات والفصول', 'Batches & terms'], tl_depts: ['الطلب حسب القسم', 'Demand by department'],
  tl_rooms: ['القاعات في RPI', 'RPI rooms'], tl_trainers: ['المدربون', 'Trainers'],
  all: ['الكل', 'All'], active_only: ['النشطون فقط', 'Active only'], range_win: ['الفترة فقط', 'Period only'], range_all: ['كامل السنة', 'Full year'],
  zoom: ['الحجم', 'Zoom'], sort_name: ['بالاسم', 'By name'], sort_peak: ['بالحمل', 'By load'],
  lg_0: ['لا يوجد', 'None'], lg_1: ['أقل من 50%', 'Under 50%'], lg_2: ['50–80%', '50–80%'], lg_3: ['80–95%', '80–95%'], lg_4: ['95–100%', '95–100%'],
  lg_5: ['فوق الطاقة حتى 115%', 'Over, up to 115%'], lg_6: ['أكثر من 115%', 'Over 115%'], lg_break: ['إجازة', 'Break'], lg_overlap: ['تداخل نفس الفصل', 'Same-semester overlap'],
  tip_week: ['أسبوع {d}', 'Week of {d}'], tip_total: ['المجموع', 'Total'], tip_max: ['الحد', 'Max'], tip_break: ['إجازة — لا تدريس', 'Break — no teaching'],
  tip_dept: ['الطلب المسند', 'Assigned demand'], tip_unf: ['بلا مدرب', 'Unassigned'], tip_cap: ['الطاقة', 'Capacity'],
  // assign
  terms_in_win: ['الفصول في الفترة', 'Terms in period'], show_all_terms: ['كل الفصول', 'All terms'],
  no_offerings: ['لا توجد مقررات لهذا الفصل بعد.', 'No courses for this term yet.'],
  gen_plan: ['توليد من الخطة الدراسية', 'Generate from study plan'], gen_plan_n: ['أضف {n} مقررات ناقصة من الخطة', 'Add {n} missing plan courses'],
  auto_term: ['توزيع تلقائي للنواقص', 'Auto-assign missing'], auto_one: ['توزيع تلقائي لهذا المقرر', 'Auto-assign this course'],
  copy_from: ['نسخ التوزيع من…', 'Copy assignment from…'], add_course: ['إضافة مقرر', 'Add course'], copy_tsv: ['نسخ كجدول', 'Copy as table'],
  trainees: ['المتدربون', 'Trainees'], sections: ['الشعب', 'Sections'], contact: ['ساعات الاتصال', 'Contact hours'],
  per_section: ['لكل شعبة', 'per section'], total_weekly: ['إجمالي أسبوعي', 'Weekly total'], online: ['عن بعد', 'Online'],
  required_auto: ['تلقائي', 'auto'], add_trainer: ['إضافة مدرب', 'Add trainer'], ideal_rooms: ['القاعات المناسبة', 'Suitable rooms'],
  backup_rooms: ['البديلة', 'Backup'], edit_rooms: ['تعديل القاعات', 'Edit rooms'], not_qualified: ['غير مؤهل', 'Not qualified'],
  og_qualified: ['مؤهلون لهذا المقرر', 'Qualified for this course'], og_dept: ['من نفس القسم', 'Same department'],
  og_other: ['مدربون آخرون', 'Other trainers'], og_off: ['شواغر وغير نشطين', 'Vacancies & inactive'],
  load_in_term: ['الحمل الأقصى خلال هذا الفصل', 'Peak load during this term'],
  tr_courses_tip: ['اضغط لعرض المواد التي يدرسها وساعاتها', 'Click to see the courses this trainer teaches and their hours'], remove: ['إزالة', 'Remove'],
  overlap_banner: ['هذا الفصل يتداخل مع <b>{o}</b> من {from} إلى {to} ({n} أسابيع) وبنفس المقررات. أي مدرب مشترك بينهما يتضاعف حمله في هذه الأسابيع — راجع الخط الزمني.', 'This term overlaps <b>{o}</b> from {from} to {to} ({n} weeks) with the same courses. Any trainer shared by both carries double load in those weeks — check the timeline.'],
  no_dates: ['لا توجد تواريخ لهذا الفصل. أضفها من صفحة الدفعات ليُحسب الحمل.', 'This term has no dates. Add them on the Batches page so load can be calculated.'],
  auto_done: ['أُسندت {a} شعبة تلقائيًا', '{a} sections assigned automatically'], auto_left: ['وبقيت {b} بلا مدرب متاح (تحتاج توظيف أو رفع الحد)', 'and {b} remain with no trainer available (hire or raise the limit)'],
  auto_none: ['لا توجد شعب ناقصة', 'Nothing is missing'], pick_course: ['اختر المقرر', 'Pick a course'],
  copied: ['نُسخ — الصقه في Google Sheets أو Excel', 'Copied — paste it into Google Sheets or Excel'], copy_fail: ['تعذّر النسخ', 'Copy failed'],
  copy_from_t: ['نسخ التوزيع إلى {t}', 'Copy assignment into {t}'], copy_src: ['انسخ من', 'Copy from'],
  copy_hint: ['ينسخ المدربين والشعب والقاعات لكل مقرر مشترك. المقررات الموجودة سيُستبدل توزيعها.', 'Copies trainers, sections and rooms for every shared course. Existing assignments are replaced.'],
  copy_done: ['نُسخ توزيع {n} مقررات', 'Copied {n} course assignments'],
  // trainers
  add: ['إضافة', 'Add'], edit: ['تعديل', 'Edit'], del: ['حذف', 'Delete'], save: ['حفظ', 'Save'], cancel: ['إلغاء', 'Cancel'], close: ['إغلاق', 'Close'],
  name: ['الاسم', 'Name'], email: ['البريد', 'Email'], major: ['التخصص', 'Major'], status: ['الحالة', 'Status'],
  max_load: ['الحد الأسبوعي', 'Weekly limit'], peak: ['الحمل الأقصى', 'Peak load'], avg: ['المتوسط', 'Average'],
  courses: ['المقررات', 'Courses'], tasks: ['مهام إضافية', 'Extra tasks'], notes: ['ملاحظات', 'Notes'], search: ['بحث', 'Search'],
  new_trainer: ['مدرب جديد', 'New trainer'], edit_trainer: ['تعديل مدرب', 'Edit trainer'], all_status: ['كل الحالات', 'All statuses'],
  qualifications: ['المقررات المؤهل لها', 'Qualified courses'], edit_quals: ['تعديل التأهيل', 'Edit qualifications'],
  assignments_in_win: ['التدريس في الفترة المختارة', 'Teaching in the selected period'], weekly_load: ['الحمل الأسبوعي على مدار السنة', 'Weekly load across the year'],
  peak_week: ['أسبوع الذروة', 'Peak week'], no_teaching: ['لا يوجد تدريس في هذه الفترة.', 'No teaching in this period.'],
  del_trainer_q: ['حذف {n}؟ ستُزال {k} شعبة مسندة له.', 'Delete {n}? {k} assigned sections will be removed.'],
  id_exists: ['هذا المعرف مستخدم من قبل.', 'This ID is already in use.'], bad_date: ['أدخل تاريخًا صحيحًا.', 'Enter a valid date.'], keep_started: ['لا تغيّر توزيع الفصول التي بدأت (يملأ نواقصها فقط)', 'Leave terms that already started as they are (only fill their gaps)'], required: ['هذا الحقل مطلوب.', 'This field is required.'],
  trainer_id: ['المعرف (كما في البريد)', 'ID (as in email)'],
  // batches
  new_batch: ['دفعة جديدة', 'New batch'], edit_batch: ['تعديل دفعة', 'Edit batch'], program: ['البرنامج', 'Program'], location: ['الموقع', 'Location'],
  sections_auto: ['الشعب (تلقائي = المتدربون ÷ {n})', 'Sections (auto = trainees ÷ {n})'], start: ['البداية', 'Start'], end: ['النهاية', 'End'],
  term: ['الفصل', 'Term'], regen_dates: ['إعادة توليد التواريخ', 'Regenerate dates'], first_start: ['بداية الفصل الأول', 'First term start'],
  regen_hint: ['يولّد كل الفصول متتالية: {w} أسبوعًا لكل فصل وبينها {g} أسبوع.', 'Builds consecutive terms: {w} weeks each with {g} weeks between.'],
  gen_first: ['أضف مقررات الفصل الأول من الخطة', 'Add first-term courses from the plan'],
  phase_in: ['الآن في {s} · الأسبوع {w} من {t}', 'Now in {s} · week {w} of {t}'], phase_before: ['تبدأ {d}', 'Starts {d}'],
  phase_after: ['أنهت كل الفصول', 'All terms finished'], phase_break: ['بين فصلين · التالي {s}', 'Between terms · next {s}'],
  del_batch_q: ['حذف {n} وكل توزيعاته ({k} مقرر)؟', 'Delete {n} and all its assignments ({k} courses)?'],
  open_assign: ['التوزيع', 'Assign'], courses_n: ['{n} مقررات', '{n} courses'],
  // plan
  new_course: ['مقرر جديد', 'New course'], edit_course: ['تعديل مقرر', 'Edit course'], code: ['الرمز', 'Code'], course_name: ['اسم المقرر', 'Course name'],
  credit: ['الساعات المعتمدة', 'Credits'], prereq: ['المتطلب السابق', 'Prerequisite'], qualified: ['المؤهلون', 'Qualified'],
  pref_rooms: ['القاعات المفضلة', 'Preferred rooms'], sem: ['الفصل', 'Semester'], total: ['المجموع', 'Total'],
  new_program: ['برنامج جديد', 'New program'], prog_id: ['رمز البرنامج', 'Program code'], prog_name_ar: ['الاسم بالعربي', 'Arabic name'],
  prog_name_en: ['الاسم بالإنجليزي', 'English name'], n_sems: ['عدد الفصول', 'Semesters'],
  del_course_q: ['حذف {c}؟ مستخدم في {k} توزيع وسيُحذف منها.', 'Delete {c}? It is used in {k} assignments, which will be removed.'],
  contact_auto: ['تُحسب تلقائيًا = نظري + معمل + ورشة + تمارين', 'Calculated = lecture + lab + workshop + tutorial'],
  filter_list: ['تصفية القائمة…', 'Filter list…'],
  // rooms
  new_room: ['قاعة جديدة', 'New room'], edit_room: ['تعديل قاعة', 'Edit room'], room_code: ['رمز القاعة', 'Room code'], type: ['النوع', 'Type'],
  seats: ['المقاعد', 'Seats'], ideal_size: ['السعة المثالية للشعبة', 'Ideal section size'], features: ['التجهيزات', 'Equipment'],
  f_projector: ['بروجكتر', 'Projector'], f_pc: ['جهاز مدرب', 'Instructor PC'], f_clock: ['ساعة حائط', 'Wall clock'], f_speakers: ['سماعات', 'Speakers'],
  used_in: ['مذكورة في', 'Listed in'], supply: ['المتاح أسبوعيًا', 'Weekly supply'], periods: ['حصة', 'periods'],
  rooms_n: ['{n} قاعات', '{n} rooms'], peak_use: ['ذروة الاستخدام', 'Peak use'], del_room_q: ['حذف القاعة {n}؟', 'Delete room {n}?'],
  building: ['سعة المبنى', 'Building capacity'],
  // reports
  export: ['التصدير والنسخ الاحتياطي', 'Export & backup'], export_xlsx: ['تصدير تقرير Excel', 'Export Excel report'],
  export_xlsx_d: ['ملف واحد فيه: الملخص، القوى البشرية، التوزيع، الحمل الأسبوعي، الدفعات، الخطة، القاعات، التنبيهات.', 'One workbook: summary, manpower, assignments, weekly load, batches, plan, rooms, alerts.'],
  backup: ['نسخة احتياطية (JSON)', 'Backup (JSON)'], restore: ['استعادة من نسخة', 'Restore from backup'],
  backup_d: ['احفظ كل الخطط في ملف، وشاركه مع زميلك ليستعيده عنده.', 'Save every plan to a file; a colleague can restore it on their machine.'],
  print: ['طباعة الصفحة الحالية', 'Print this page'], copy_manpower: ['نسخ جدول القوى البشرية', 'Copy manpower table'],
  scenarios: ['الخطط (سيناريوهات)', 'Plans (scenarios)'], scenarios_d: ['جرّب بدائل مثل "خطة ب" دون المساس بالخطة الأصلية، وقارن بينها.', 'Try alternatives such as "Plan B" without touching the original, and compare them.'],
  duplicate: ['نسخ كخطة جديدة', 'Duplicate'], rename: ['إعادة تسمية', 'Rename'], switch_to: ['افتح', 'Open'], active_plan: ['المفتوحة', 'Open'],
  updated: ['آخر تعديل', 'Updated'], overloaded: ['فوق الطاقة', 'Over capacity'], missing: ['شعب ناقصة', 'Missing sections'],
  hire: ['توظيف', 'Hiring'], import_notes: ['ملاحظات على بيانات الشيت الأصلي', 'Notes on the source sheet data'],
  import_notes_d: ['وجدها النظام أثناء قراءة ملف المان باور ({d}). راجعها مع صاحب الشيت.', 'Found while reading the Manpower file ({d}). Review them with the sheet owner.'],
  log: ['سجل التغييرات', 'Change log'], log_empty: ['لا توجد تغييرات بعد.', 'No changes yet.'],
  danger: ['البيانات المحلية', 'Local data'], reset_seed: ['خطة جديدة من بيانات الشيت الأصلية', 'New plan from the original sheet data'],
  wipe: ['مسح كل البيانات من هذا المتصفح', 'Erase all data in this browser'],
  wipe_q: ['سيُحذف كل شيء محفوظ في هذا المتصفح (كل الخطط). صدّر نسخة احتياطية أولًا إن احتجت. متأكد؟', 'Everything saved in this browser (all plans) will be erased. Export a backup first if needed. Continue?'],
  storage_d: ['البيانات تُحفظ في هذا المتصفح فقط. للعمل الجماعي: صدّر نسخة احتياطية وشاركها.', 'Data is stored in this browser only. To work as a team, export a backup and share it.'],
  plan_name: ['اسم الخطة', 'Plan name'], base_plan: ['الخطة الأساسية (من الشيت)', 'Base plan (from sheet)'],
  copy_of: ['نسخة من {n}', 'Copy of {n}'], del_plan_q: ['حذف الخطة "{n}"؟', 'Delete plan "{n}"?'], cant_del_last: ['لا يمكن حذف آخر خطة.', 'The last plan cannot be deleted.'],
  restored: ['تمت الاستعادة', 'Restored'], bad_file: ['الملف غير صالح', 'This file is not a valid backup'], exported: ['تم التصدير', 'Exported'],
  // prefs
  rules: ['قواعد الحساب', 'Calculation rules'], section_size: ['حجم الشعبة', 'Section size'], section_size_d: ['الشعب = المتدربون ÷ هذا الرقم (مقرّب)', 'Sections = trainees ÷ this (rounded)'],
  def_max: ['الحد الأسبوعي الافتراضي للمدرب', 'Default weekly limit'], def_max_d: ['للمدربين الجدد. الحد الفعلي يُعدّل لكل مدرب.', 'For new trainers. Each trainer’s own limit can differ.'],
  apply_all: ['تطبيق على كل المدربين', 'Apply to all trainers'], tolerance: ['السماح بتجاوز الحد (%)', 'Overload allowance (%)'],
  tolerance_d: ['يُستخدم في التوزيع التلقائي والتنبيهات', 'Used by auto-assign and alerts'], ratio_min: ['أدنى نسبة متدرب/مدرب', 'Min trainee/trainer ratio'],
  ratio_max: ['أعلى نسبة متدرب/مدرب', 'Max trainee/trainer ratio'], term_weeks: ['أسابيع الفصل (مع الاختبارات)', 'Weeks per term (with exams)'],
  gap_weeks: ['أسابيع بين الفصول', 'Weeks between terms'], periods_pw: ['الحصص المتاحة لكل قاعة أسبوعيًا', 'Periods per room per week'],
  online_merge: ['دمج الحصص عن بعد (شعب لكل جلسة)', 'Online merge (sections per session)'], online_merge_d: ['الحمل الأسبوعي والحدود تُحسب بالساعات بعد الدمج', 'Weekly load and limits count hours after merging'],
  horizon: ['نطاق الخط الزمني', 'Timeline range'], windows: ['فترات التخطيط', 'Planning periods'], breaks: ['الإجازات', 'Breaks'],
  breaks_d: ['الأسابيع التي يقع معظمها في إجازة لا يُحسب فيها حمل. التواريخ التقريبية عدّلها حسب التقويم الرسمي.', 'Weeks that mostly fall in a break carry no load. Adjust approximate dates to the official calendar.'],
  depts: ['الأقسام', 'Departments'], add_row: ['إضافة صف', 'Add row'], method: ['كيف تُحسب الأرقام', 'How the numbers are calculated'],
  applied: ['طُبّق على {n} مدرب', 'Applied to {n} trainers'],
  // misc
  confirm: ['تأكيد', 'Confirm'], yes_del: ['نعم، احذف', 'Yes, delete'], done: ['تم', 'Done'], undone: ['تم التراجع: {x}', 'Undone: {x}'],
  nothing_undo: ['لا يوجد ما يُتراجع عنه', 'Nothing to undo'], other_plan_undo: ['التراجع يخص خطة أخرى', 'That undo belongs to another plan'],
  save_fail: ['تعذّر الحفظ في المتصفح (المساحة ممتلئة؟)', 'Could not save in this browser (storage full?)'],
  lg_hours: ['الرقم = ساعات الأسبوع', 'Number = hours that week'],
  // log messages
  lg_split: ['تعديل توزيع {c} ({b})', 'Changed {c} assignment ({b})'], lg_auto: ['توزيع تلقائي: {n} شعبة', 'Auto-assign: {n} sections'],
  lg_add: ['إضافة {x}', 'Added {x}'], lg_edit: ['تعديل {x}', 'Edited {x}'], lg_del: ['حذف {x}', 'Deleted {x}'], lg_dates: ['تعديل تواريخ {x}', 'Changed dates of {x}'],
  lg_settings: ['تعديل الإعدادات', 'Changed settings'], lg_copy: ['نسخ توزيع من {x}', 'Copied assignment from {x}'], lg_gen: ['توليد مقررات {x} من الخطة', 'Generated {x} courses from plan'],
  // v2 · dashboard
  readiness: ['جاهزية الخطة', 'Plan readiness'],
  rd_ok: ['جاهزة', 'Ready'], rd_warn: ['تحتاج مراجعة', 'Needs review'], rd_bad: ['غير جاهزة', 'Not ready'],
  m_coverage: ['الشعب المسندة', 'Sections assigned'], m_load: ['مدربون ضمن الحد', 'Trainers within limit'], m_rooms: ['القاعات ضمن السعة', 'Rooms within capacity'],
  room_types: ['أنواع', 'types'],
  cta_title: ['وزّع بضغطة زر', 'Assign in one click'],
  cta_desc: ['يملأ الشعب الناقصة ويعالج الأحمال الزائدة حسب المتطلبات والتفضيلات، وتراجع النتيجة قبل اعتمادها.', 'Fills unassigned sections and fixes overloads using your requirements and preferences. You review the result before anything changes.'],
  smart_assign: ['التوزيع الذكي', 'Smart assign'], smart_term: ['توزيع ذكي لهذا الفصل', 'Smart assign this term'],
  t_missing: ['شعب بلا مدرب', 'Sections without a trainer'], t_over: ['مدربون فوق الحد', 'Trainers over their limit'],
  t_hire: ['احتياج التوظيف', 'Hiring need'], t_ratio: ['متدرب لكل مدرب', 'Trainees per trainer'],
  of_n: ['من {n}', 'of {n}'], highest: ['الأعلى: {n} · {h}/{m} س', 'Highest: {n} · {h}/{m} h'],
  cap_covers: ['طاقة الأقسام تغطي الطلب', 'Department capacity covers demand'],
  sv_ok: ['سليم', 'On track'], sv_warn: ['تنبيه', 'Attention'], sv_bad: ['حرج', 'Critical'], sv_info: ['معلومة', 'Info'],
  f_trainees: ['متدربون في الذروة', 'Trainees at peak'], f_trainers: ['مدربون نشطون', 'Active trainers'], f_util: ['متوسط الاستغلال', 'Average utilization'], f_building: ['متدربو RPI مقابل سعة المبنى', 'RPI trainees vs building'],
  action_center: ['مركز الإجراءات', 'Action center'], action_d: ['مرتبة حسب الأولوية. افتح أي بند لرؤية التفاصيل.', 'Sorted by priority. Open any item for the details.'],
  g_over: ['مدربون فوق حدهم الأسبوعي', 'Trainers above their weekly limit'],
  g_over_d1: ['طاقة الأقسام تكفي، فالتوزيع الذكي ينقل الشعب لمدربين لديهم وقت.', 'Department capacity is enough, so Smart assign can move sections to trainers with spare time.'],
  g_over_d2: ['بعض الأقسام تحتاج توظيفًا إضافة لإعادة التوزيع.', 'Some departments need hiring as well as rebalancing.'],
  g_hire: ['عجز في طاقة الأقسام', 'Department capacity shortfall'], g_hire_d: ['حتى بعد إعادة التوزيع لا تكفي الساعات المتاحة.', 'Even after rebalancing, the available hours fall short.'],
  g_missing: ['شعب بلا مدرب أو زائدة', 'Sections without a trainer or over-assigned'], g_missing_d: ['التوزيع الذكي يسندها لأنسب مدرب مؤهل.', 'Smart assign gives them to the best-fit qualified trainer.'],
  g_overlap: ['تداخل الدفعات والتواريخ', 'Batch overlaps and dates'], g_overlap_d: ['دفعات في نفس الفصل وفي نفس الوقت، فتعمل المقررات مرتين.', 'Batches in the same semester at the same time, so their courses run twice.'],
  g_rooms: ['القاعات وسعة المبنى', 'Rooms and building capacity'], g_rooms_d: ['الطلب الأسبوعي أعلى من الحصص المتاحة.', 'Weekly demand is above the available periods.'],
  g_checks: ['فحوصات البيانات', 'Data checks'], g_checks_d: ['لا تمنع الخطة لكن يُستحسن مراجعتها.', 'They do not block the plan but are worth a look.'],
  all_clear: ['لا يوجد ما يحتاج إجراء في هذه الفترة.', 'Nothing needs action in this period.'],
  top_loads: ['أعلى الأحمال', 'Highest loads'], top_loads_d: ['الشريط = أعلى ساعات أسبوعية في الفترة · العلامة = الحد الأسبوعي', 'Bar = highest weekly hours in the period · tick = weekly limit'],
  lg_assigned: ['ساعات مسندة', 'Assigned hours'], lg_unassigned: ['شعب بلا مدرب', 'Unassigned sections'], lg_overcap: ['فوق الطاقة', 'Above capacity'], lg_capline: ['الطاقة', 'Capacity'],
  over_tag: ['فوق الحد', 'Over'],
  // v2 · smart assign
  scope: ['النطاق', 'Scope'], scope_win: ['كل الفصول في {p}', 'All terms in {p}'], scope_term: ['هذا الفصل: {t}', 'This term: {t}'],
  mode: ['طريقة التوزيع', 'Approach'],
  mode_fill: ['ملء النواقص فقط', 'Fill gaps only'], mode_fill_d: ['يحتفظ بالتوزيع الحالي ويسند الشعب الناقصة فقط.', 'Keeps every current assignment and assigns only the missing sections.'],
  mode_fix: ['ملء النواقص ومعالجة الأحمال', 'Fill gaps and fix overloads'], mode_fix_d: ['يسند النواقص وينقل شعبًا من المدربين فوق الحد. موصى به.', 'Assigns missing sections and moves some away from trainers over their limit. Recommended.'],
  mode_rebuild: ['إعادة بناء التوزيع', 'Rebuild'], mode_rebuild_d: ['يعيد توزيع كل الشعب من جديد عدا المقفلة.', 'Redistributes every section from scratch, except locked ones.'],
  requirements: ['المتطلبات (لا تُكسر)', 'Requirements (never broken)'],
  req_list: ['مدرب مؤهل للمقرر · ضمن حده الأسبوعي (+{p}%) · {m} مقررات مختلفة كحد أقصى · التوزيع المقفل لا يتغير', 'A trainer qualified for the course · within their weekly limit (+{p}%) · at most {m} different courses · locked assignments stay'],
  preferences: ['التفضيلات', 'Preferences'],
  w_balance: ['توازن الأحمال بين المدربين', 'Balance workload across trainers'], w_cont: ['نفس المدرب لنفس المقرر', 'Keep the same trainer for a course'], w_pref: ['المدربون المفضلون للمقرر', 'Use preferred trainers first'],
  max_preps: ['أقصى عدد مقررات مختلفة للمدرب', 'Max different courses per trainer'], use_vac: ['أسند للشواغر لإظهار احتياج التوظيف', 'Assign to vacancies to show hiring needs'],
  result: ['النتيجة قبل الاعتماد', 'Result before you apply'],
  r_missing: ['شعب بلا مدرب', 'Unassigned sections'], r_over: ['مدربون فوق الحد', 'Trainers over limit'], r_peak: ['أعلى حمل أسبوعي', 'Highest weekly load'], r_changes: ['شعب تتغير', 'Sections changed'],
  what_changes: ['ما الذي سيتغير', 'What will change'], no_changes: ['لا توجد تغييرات: التوزيع الحالي هو الأنسب حسب القواعد.', 'No changes: the current assignment already fits the rules best.'],
  left_note: ['{n} شعبة بقيت بلا مدرب لأن لا أحد من المؤهلين لديه وقت: {c}. الحلول: توظيف، أو رفع حد، أو إضافة مؤهلين.', '{n} sections still have no trainer because no qualified trainer has time: {c}. Options: hire, raise a limit, or add qualified trainers.'],
  stuck_title: ['{n} مدرب ما زال فوق الحد في بعض الأسابيع', '{n} trainers are still over their limit in some weeks'],
  stuck_overlap: ['أغلب هذه الزيادات تقع في أسابيع تداخل الدفعات فقط، لأن أي شعبة تُنقل تبقى مع المدرب طوال الفصل. الحلول: أخّر بداية الدفعة اللاحقة من صفحة الدفعات، أو ألغِ خيار "لا تغيّر الفصول التي بدأت"، أو اعتمد زيادة مؤقتة لهذه الأسابيع، أو وظّف مدربًا مؤقتًا.', 'Most of these overloads fall only in batch-overlap weeks, because a moved section stays with its trainer for the whole term. Options: start the later batch later (Batches page), untick "Leave terms that already started", approve a temporary overload for those weeks, or bring in a temporary trainer.'],
  stuck_note2: ['لا يوجد مدرب مؤهل لديه وقت طوال الفصل. الحلول: إضافة مؤهلين للمقرر، رفع حد مدرب، أو التوظيف.', 'No qualified trainer has time for the whole term. Options: add qualified trainers to the course, raise a limit, or hire.'],
  stuck_note: ['ما زال فوق الحد: {n}. السبب: شعب مقفلة أو لا يوجد بديل مؤهل لديه وقت.', 'Still over limit: {n}. Reason: locked sections or no qualified alternative with time.'],
  apply_n: ['اعتماد {n} تغيير', 'Apply {n} changes'], applied_smart: ['اعتُمد التوزيع الذكي. يمكنك التراجع بـ Ctrl+Z.', 'Smart assign applied. Press Ctrl+Z to undo.'],
  lg_smart: ['توزيع ذكي: {n} شعبة', 'Smart assign: {n} sections'], edit_prefs: ['تعديل القواعد', 'Edit rules'],
  // v2 · locks, preferred, rules
  lock: ['اقفل هذا التوزيع (لن يغيّره التوزيع الذكي)', 'Lock (Smart assign will not change it)'], unlock: ['فك القفل', 'Unlock'],
  preferred: ['مفضّل', 'Preferred'], preferred_tr: ['المدربون المفضلون (الأولوية عند التوزيع)', 'Preferred trainers (first choice when assigning)'],
  quals_hint: ['مؤهل = يمكن إسناد المقرر له · مفضّل = أولوية عند التوزيع', 'Qualified = can be assigned · Preferred = first choice when assigning'],
  smart_rules: ['قواعد التوزيع الذكي', 'Smart assign rules'],
  smart_rules_d: ['تُستخدم عند الضغط على "التوزيع الذكي". الأوزان من 0 (تجاهل) إلى 10 (أهمية قصوى).', 'Used when you press Smart assign. Weights run from 0 (ignore) to 10 (most important).'],
  def_mode: ['الطريقة الافتراضية', 'Default approach'],
  // v2 · search
  search_ph: ['ابحث عن مدرب أو مقرر أو دفعة أو صفحة…', 'Search a trainer, course, batch or page…'],
  k_page: ['صفحة', 'Page'], k_trainer: ['مدرب', 'Trainer'], k_course: ['مقرر', 'Course'], k_term: ['فصل', 'Term'], no_results: ['لا نتائج', 'No results'],
  // v2 · section bookkeeping notifications
  sections_short: ['شعب', 'sections'], over_limit_by: ['فوق الحد بـ {h} س', 'over limit by {h} h'],
  nothing_to_give: ['لا توجد شعب متاحة في {c}', 'No sections available in {c}'], all_locked: ['كل الشعب مقفلة أو مسندة. فك القفل أو زد عدد الشعب.', 'Every section is locked or taken. Unlock one or raise the number of sections.'],
  from_unassigned: ['مأخوذة من الشعب غير المسندة: {n}', 'Taken from unassigned sections: {n}'],
  n_unassigned: ['شعب بلا مدرب الآن: {n}', 'Sections now without a trainer: {n}'], n_extra: ['شعب زائدة عن عدد شعب الدفعة: {n}', 'Sections above the batch’s count: {n}'],
  course_complete: ['المقرر مكتمل: {n}/{n} شعب', 'Course complete: {n}/{n} sections'],
  not_qualified_for: ['المدرب ليس ضمن المؤهلين لـ {c}', 'This trainer is not on the qualified list for {c}'],
  added_to: ['أُضيف {n} إلى {c} بـ {k} شعب', '{n} added to {c} with {k} sections'],
  removed_from: ['أُزيل {n} من {c} ({k} شعب)', '{n} removed from {c} ({k} sections)'],
  cant_add: ['لا يمكن الزيادة: {c} له {n} شعب فقط', 'Cannot add: {c} has only {n} sections'], raise_sections_first: ['زد عدد شعب المقرر أولًا أو فك قفل مدرب آخر.', 'Raise the course’s sections first, or unlock another trainer.'],
  only_n_sections: ['المقرر له {n} شعب فقط، فأُعطي المتاح.', 'The course has only {n} sections, so the available ones were given.'],
  changed_sections: ['{n} في {c}: {a} → {b} شعب', '{n} in {c}: {a} → {b} sections'],
  swapped: ['نُقلت {k} شعب في {c} من {a} إلى {b}', '{k} sections of {c} moved from {a} to {b}'],
  sections_changed: ['شعب {c}: {a} → {b}', '{c} sections: {a} → {b}'], contact_changed: ['ساعات {c}: {a} → {b} لكل شعبة', '{c} hours: {a} → {b} per section'],
  batch_resized: ['{b}: الشعب {a} → {c}', '{b}: sections {a} → {c}'],
  add_trainer_t: ['إضافة مدرب إلى {c}', 'Add a trainer to {c}'], give_sections: ['عدد الشعب التي يأخذها', 'Sections to give'],
  add_hint: ['تُؤخذ الشعب أولًا من غير المسندة، ثم من المدرب صاحب أكبر عدد شعب. سيصلك تقرير بكل ما تغيّر.', 'Sections come from unassigned ones first, then from the trainer with the most sections. You will see a report of every change.'],
  st_complete: ['مكتمل', 'Complete'], st_missing_n: ['ناقص {n}', '{n} missing'], st_extra_n: ['زائد {n}', '{n} extra'],
  status_good: ['مكتمل', 'Good'], status_missing: ['ناقص', 'Missing'],
  // v3 · settings & trainer limits
  pt_trainers: ['حدود المدربين', 'Trainer limits'], pt_general: ['قواعد الحساب', 'Calculation rules'], pt_smart: ['التوزيع الذكي', 'Smart assign'],
  pt_calendar: ['الفترات والإجازات', 'Periods & breaks'], pt_depts: ['الأقسام', 'Departments'],
  tl_title: ['حد الساعات والإتاحة لكل مدرب', 'Weekly limit and availability per trainer'],
  tl_desc: ['غيّر أي رقم وسيُحفظ مباشرة. الحد يدخل في كل الحسابات والتنبيهات والتوزيع الذكي.', 'Change any number and it saves right away. The limit drives every calculation, alert and Smart assign.'],
  max_courses: ['أقصى مقررات', 'Max courses'], avail_from: ['متاح من', 'Available from'], avail_to: ['متاح حتى', 'Available until'],
  in_smart: ['في التوزيع الذكي', 'In Smart assign'], limit_note: ['السبب / ملاحظة', 'Reason / note'], note_ph: ['مثال: مهام إدارية…', 'e.g. admin duties…'],
  current_peak: ['الحمل الحالي', 'Current load'], reduced: ['حد مخفّض', 'Reduced'], reduced_n: ['{n} مدربين بحد مخفّض', '{n} trainers with a reduced limit'],
  show_inactive: ['إظهار الشواغر وغير النشطين', 'Show vacancies & inactive'], bulk_limit: ['حد موحّد لـ', 'Set one limit for'], apply: ['تطبيق', 'Apply'],
  bulk_q: ['تغيير الحد الأسبوعي لـ {n} مدرب إلى {v} ساعة؟', 'Set the weekly limit of {n} trainers to {v} hours?'],
  bulk_done: ['تم تعيين {v} ساعة لـ {n} مدرب', '{n} trainers set to {v} hours'],
  limit_changed: ['{n}: الحد {a} → {b} س/أسبوع', '{n}: limit {a} → {b} h/wk'],
  limit_over: ['حمله الحالي {p} س، أي فوق الحد بـ {o} س. شغّل التوزيع الذكي لنقل الشعب الزائدة.', 'Current load is {p} h, {o} h over the new limit. Run Smart assign to move the extra sections.'],
  limit_ok: ['حمله الحالي {p} س ضمن الحد.', 'Current load {p} h is within the limit.'],
  manual_only: ['يدوي فقط', 'Manual only'], manual_only_d: ['لا يعطيه التوزيع الذكي شعبًا جديدة، ويمكنك الإسناد له يدويًا.', 'Smart assign will not give them new sections; you can still assign by hand.'],
  advanced: ['إعدادات متقدمة', 'Advanced settings'],
  al_unavail_t: ['{n} مسند له تدريس خارج فترة إتاحته', '{n} is assigned outside their availability'], al_unavail_m: ['{c}. متاح من {a} إلى {b}.', '{c}. Available {a} – {b}.'],
  g_avail: ['تدريس خارج فترة الإتاحة', 'Teaching outside availability'], g_avail_d: ['التوزيع الذكي يسحب هذه الشعب ويعطيها لمدرب متاح.', 'Smart assign moves these sections to an available trainer.'],
  skip: ['تخطَّ إلى المحتوى', 'Skip to content'], one_plan: ['خطة واحدة', 'One plan'],
  link_note: ['في هذا الرابط لا يمكن تحميل الملفات. انسخ الجداول والصقها في Excel أو Google Sheets، أو افتح نسخة الملف لتحميل Excel.', 'Downloads are not available in this link. Copy the tables and paste them into Excel or Google Sheets, or open the file version to download Excel.'],
  copy_assign: ['نسخ جدول التوزيع', 'Copy assignments table'], copy_weekly: ['نسخ جدول الحمل الأسبوعي', 'Copy weekly load table'],
  copy_backup: ['نسخ النسخة الاحتياطية', 'Copy backup'], paste_backup: ['لصق نسخة احتياطية', 'Paste a backup'],
  paste_hint: ['الصق هنا النسخة الاحتياطية (JSON) المنسوخة من نسخة أخرى من النظام. ستحل محل البيانات الحالية في هذا المتصفح.', 'Paste the backup (JSON) copied from another copy of the planner. It replaces the data in this browser.'],
  dl_unavailable: ['التحميل غير متاح هنا. استخدم أزرار النسخ.', 'Downloads are not available here. Use the copy buttons.'],
  dl_busy: ['نافذة حفظ مفتوحة بالفعل. أكملها ثم حاول مرة أخرى.', 'A save prompt is already open. Finish it, then try again.'],
  sheet_as_of: ['بيانات الشيت حتى', 'Sheet data as of'],
  sheet_synced: ['حُدّثت الخطة الأساسية من ملف المان باور ({d})', 'Base plan updated from the Manpower sheet ({d})'],
  sheet_updated_t: ['تحدّث ملف المان باور ({d})', 'The Manpower sheet was updated ({d})'],
  sheet_updated_m: ['خطتك الأساسية فيها تعديلات منك، لذلك لم تُستبدل تلقائيًا. الخطط الأخرى لا تتأثر.', 'Your base plan has your own edits, so it was not replaced automatically. Other plans are not affected.'],
  sheet_apply: ['تحديث الخطة الأساسية من الشيت', 'Update base plan from sheet'], sheet_keep: ['إبقاء تعديلاتي', 'Keep my edits'],
  sheet_apply_q: ['ستُستبدل الخطة الأساسية ببيانات الشيت الجديدة وتضيع تعديلاتك عليها. الخطط الأخرى تبقى كما هي. متابعة؟', 'The base plan will be replaced with the new sheet data and your edits to it will be lost. Other plans stay as they are. Continue?'],
  sheet_applied: ['تم التحديث من الشيت', 'Updated from the sheet'],
  sheet_pull: ['سحب من الشيت', 'Pull from sheet'],
  sheet_pull_t: ['اسحب آخر بيانات ملف المان باور (Google Sheet) والخطط A و B و C', 'Pull the latest Manpower Google Sheet data and Plans A, B and C'],
  pull_busy: ['جارٍ سحب الشيت…', 'Pulling the sheet…'],
  pull_done: ['تم السحب من الشيت ({d})', 'Pulled from the sheet ({d})'],
  pull_same: ['لا تغييرات جديدة في الشيت ({d})', 'No new changes in the sheet ({d})'],
  pull_base: ['الخطة الأساسية: حُدّثت', 'Base plan: updated'],
  pull_base_kept: ['الخطة الأساسية فيها تعديلاتك: لم تُستبدل (زر التحديث في لوحة التحكم)', 'Base plan has your edits: not replaced (update button on the dashboard)'],
  pull_added: ['خطط أُضيفت: {n}', 'Plans added: {n}'],
  pull_updated: ['خطط حُدّثت: {n}', 'Plans updated: {n}'],
  pull_pick: ['اختر ملف Excel', 'Choose an Excel file'],
  pull_pick_q: ['لا يمكن الوصول إلى Google Drive من هنا. نزّل الشيت من Google Sheets (ملف ← تنزيل ← Microsoft Excel) ثم اختر الملف.', 'Google Drive cannot be reached from here. Download the sheet from Google Sheets (File → Download → Microsoft Excel), then choose the file.'],
  pull_e_auth: ['أعد ربط Google Drive من إعدادات claude.ai ← Connectors ثم حاول مرة أخرى.', 'Reconnect Google Drive in claude.ai Settings → Connectors, then try again.'],
  pull_e_conn: ['أضف Google Drive من إعدادات claude.ai ← Connectors ثم حاول مرة أخرى.', 'Add Google Drive in claude.ai Settings → Connectors, then try again.'],
  pull_e_denied: ['لم يُسمح لهذه الصفحة باستخدام Google Drive. فعّله من قائمة الأذونات في أعلى الصفحة.', 'This page is not allowed to use Google Drive. Turn it on from the page’s Permissions menu.'],
  pull_e_busy: ['Google Drive لا يرد الآن. حاول بعد قليل.', 'Google Drive is not answering right now. Try again shortly.'],
  pull_e_file: ['تعذّرت قراءة الشيت: {m}', 'Could not read the sheet: {m}'],
  pull_e_tool: ['رفض Google Drive الطلب: {m}', 'Google Drive refused the request: {m}'],
  timetable: ['الجدول والقاعات', 'Timetable & rooms'],
  sub_timetable: ['قاعة ووقت أسبوعي لكل شعبة، بدون تعارض في القاعات أو المدربين أو الشعب', 'A room and a weekly time for every section, with no clashes between rooms, trainers or sections'],
  prev_week: ['السابق', 'Previous'], this_week: ['هذا الأسبوع', 'This week'], next_week: ['التالي', 'Next'],
  view_section: ['الشعبة', 'Section'], view_room: ['القاعة', 'Room'], view_trainer: ['المدرب', 'Trainer'], view_batch: ['الدفعة', 'Batch'], view_rooms: ['لوحة القاعات', 'Rooms board'],
  scheduled: ['المجدول', 'Scheduled'], conflicts: ['تعارضات', 'Clashes'], auto_schedule: ['جدولة تلقائية', 'Auto-schedule'], clear_tt: ['مسح الجدول', 'Clear'],
  tt_none_yet: ['لم يُنشأ الجدول بعد. اضغط "جدولة تلقائية" لتوزيع حصص كل شعبة على القاعات والأوقات بدون تعارض.', 'No timetable yet. Press Auto-schedule to place every section’s sessions in rooms and times without clashes.'],
  break_week: ['هذا الأسبوع إجازة، فلا حصص فيه.', 'This is a break week, so there are no classes.'],
  tt_empty: ['لا توجد حصص في هذا الأسبوع لهذا الاختيار.', 'No sessions this week for this selection.'],
  time: ['الوقت', 'Time'], period_n: ['الحصة {n}', 'Period {n}'], no_trainer: ['بلا مدرب', 'No trainer'], free: ['متاحة', 'Free'], busy: ['محجوزة', 'Taken'],
  late_periods: ['حصص متأخرة', 'Late periods'], usage: ['الإشغال', 'Use'], room: ['القاعة', 'Room'], day: ['اليوم', 'Day'],
  move_session: ['نقل الحصة', 'Move session'], start_period: ['تبدأ من الحصة', 'Starts at period'], suggestions: ['أوقات وقاعات متاحة مقترحة', 'Suggested free times and rooms'],
  lock_session: ['اقفل الحصة (لا تنقلها الجدولة التلقائية)', 'Lock (Auto-schedule will not move it)'], unschedule: ['إزالة من الجدول', 'Remove from timetable'],
  clash_room: ['القاعة {r} محجوزة: {w}', 'Room {r} is taken: {w}'], clash_trainer: ['المدرب مشغول: {w}', 'The trainer is busy: {w}'], clash_section: ['الشعبة عندها حصة أخرى: {w}', 'The section has another class: {w}'],
  no_conflict: ['لا تعارض', 'No clash'], session_moved: ['نُقلت حصة {c} للشعبة {s}', '{c} for {s} moved'],
  tt_mode_fill: ['جدولة الناقص فقط', 'Schedule what is missing'], tt_mode_fill_d: ['تبقى الحصص الموجودة كما هي، ويُجدول ما لم يُجدول بعد.', 'Keeps every existing session and places only what is not scheduled yet.'],
  tt_mode_rebuild: ['إعادة الجدولة من جديد', 'Rebuild the timetable'], tt_mode_rebuild_d: ['يعيد توزيع كل الحصص في الفترة عدا المقفلة.', 'Re-places every session in the period except locked ones.'],
  tt_rules_note: ['الفترة: {p}. لا قاعة ولا مدرب ولا شعبة في مكانين بنفس الوقت، وبحد أقصى {m} حصص يوميًا للشعبة، وتُتجنب الحصص من الحصة {l} فما بعد قدر الإمكان.', 'Period: {p}. No room, trainer or section is in two places at once; at most {m} periods a day per section; periods from {l} on are avoided when possible.'],
  tt_done: ['جُدولت {a} حصة', '{a} sessions scheduled'], tt_failed: ['تعذّرت جدولة {n} ساعة: {c}', '{n} hours could not be placed: {c}'], tt_title_done: ['اكتملت الجدولة التلقائية', 'Auto-schedule finished'],
  tt_clear_q: ['مسح كل الحصص غير المقفلة في فترة {p}؟', 'Remove every unlocked session in {p}?'],
  tt_stage_t: ['المرحلة 2: الجداول', 'Stage 2: timetable'],
  tt_stage_m: ['بعد الانتهاء من توزيع الساعات، ابنِ جدول {p} من سيناريو «{s}». بعدها اسحب أي حصة إلى يوم أو حصة أخرى، وتظهر التعارضات أثناء السحب.', 'Once the hours are settled, build the {p} timetable from the scenario “{s}”. Then drag any session to another day or period; clashes show while you drag.'],
  tt_hours_ok: ['الساعات مكتملة: كل الشعب ({r}) لها مدرب.', 'Hours complete: all {r} sections have a trainer.'],
  tt_hours_gap: ['{n} شعبة من {r} بدون مدرب بعد. حصصها تُجدول بدون مدرب، ويمكن إكمال الساعات لاحقًا.', '{n} of {r} sections still have no trainer. Their sessions are placed without one; you can finish the hours later.'],
  tt_hours_over: ['{n} مدرب فوق حده الأسبوعي.', '{n} trainers are above their weekly limit.'],
  tt_build: ['ابنِ الجدول تلقائيًا', 'Build the timetable'],
  tt_build_d: ['يوزّع كل الحصص على القاعات والأوقات بدون تعارض، ثم تعدّل بالسحب والإفلات.', 'Places every session in a room and time without clashes; then adjust by drag and drop.'],
  tt_start_empty: ['ابدأ بجدول فارغ وضع الحصص بالسحب', 'Start empty and place sessions by dragging'],
  tt_go_hours: ['أكمل الساعات أولًا', 'Finish the hours first'],
  tt_drag_hint: ['اسحب أي حصة إلى يوم أو حصة أخرى: الأخضر متاح، والأحمر فيه تعارض. اضغط على الحصة لتفاصيلها.', 'Drag a session to another day or period: green is free, red clashes. Click a session for its details.'],
  tray_t: ['حصص لم تُجدول بعد', 'Not scheduled yet'], tray_d: ['اسحبها إلى الجدول، أو اضغطها لوضعها في أنسب وقت', 'Drag one into the timetable, or click it to place it at the best free time'],
  tray_drop: ['أفلت الحصة هنا لإزالتها من الجدول', 'Drop a session here to take it off the timetable'], tray_empty: ['كل الحصص مجدولة', 'Every session is scheduled'],
  tray_more: ['و{n} أخرى. اختر شعبة أو مدربًا لعرضها', '+{n} more. Pick a section or trainer to see them'],
  dz_free: ['متاح', 'Free'], dz_room: ['متاح في القاعة {r}', 'Free in room {r}'], dz_clash: ['تعارض', 'Clash'],
  moved_room_changed: ['القاعة {a} مشغولة في هذا الوقت، فانتقلت الحصة إلى {b}', 'Room {a} is taken at that time, so the session moved to {b}'],
  session_added: ['أُضيفت حصة {c} للشعبة {s}', 'Added {c} for {s}'], session_clash_t: ['نُقلت حصة {c} مع تعارض', '{c} moved, with a clash'],
  no_free_room: ['لا توجد قاعة مناسبة فارغة في هذا الوقت', 'No suitable room is free at that time'], no_free_slot: ['لا يوجد وقت فارغ بدون تعارض لهذه الحصة', 'No clash-free time is left for this session'],
  semester: ['السمستر', 'Semester'], scenario_chip: ['السيناريو', 'Scenario'], new_scenario: ['سيناريو جديد', 'New scenario'],
  new_scenario_d: ['نسخة من السيناريو المفتوح تعدّل فيها بحرية', 'A copy of the open scenario to change freely'],
  restored_tag: ['مسترجعة', 'restored'], restored_added: ['أُضيفت {n} خطة من النسخة الاحتياطية كخطط جديدة، ولم يُحذف شيء.', 'Added {n} plans from the backup as new plans; nothing was replaced or deleted.'],
  nav_stage1: ['المرحلة 1 · الساعات', 'Stage 1 · Hours'], nav_stage2: ['المرحلة 2 · الجداول', 'Stage 2 · Timetable'],
  al_ttc_t: ['{n} حصة متعارضة في الجدول', '{n} sessions clash in the timetable'], al_ttc_m: ['قاعة أو مدرب أو شعبة في مكانين بنفس الوقت. اضغط على الحصة لنقلها.', 'A room, trainer or section is booked twice at once. Click a session to move it.'],
  al_ttu_t: ['{n} ساعة أسبوعية لم تُجدول بعد', '{n} weekly hours not scheduled yet'], al_ttu_m: ['شغّل الجدولة التلقائية لتوزيعها على القاعات والأوقات.', 'Run Auto-schedule to place them in rooms and times.'],
  open_tt: ['افتح الجدول', 'Open timetable'], g_tt: ['الجدول الأسبوعي والقاعات', 'Weekly timetable & rooms'], g_tt_d: ['حصص بلا قاعة ووقت، أو حصص متعارضة.', 'Sessions without a room and time, or clashing sessions.'],
  room_tt: ['جدول القاعة', 'Room timetable'], trainer_tt: ['الجدول الأسبوعي', 'Weekly timetable'],
  pt_timetable: ['الجدول الأسبوعي', 'Timetable'], periods_list: ['الحصص اليومية', 'Daily periods'], tt_rules: ['قواعد الجدولة', 'Scheduling rules'],
  max_per_day: ['أقصى حصص يوميًا للشعبة', 'Max periods a day per section'], trainer_max_day: ['أقصى حصص يوميًا للمدرب', 'Max periods a day per trainer'], late_from: ['تجنّب الحصص من الحصة رقم', 'Avoid periods from number'],
  tt_rules_d: ['أيام الدوام من الأحد إلى الخميس. الحصص العملية (معمل وورشة) تُجدول في كتل من حصتين متتاليتين.', 'Teaching days are Sunday to Thursday. Lab and workshop hours are placed in blocks of two back-to-back periods.'],
  export_mp: ['تصدير بنفس شكل شيت المان باور', 'Export in Manpower sheet format'],
  export_mp_d: ['تاب لكل فترة تخطيط: الدفعات، والمدربون بساعاتهم واستغلالهم، والقاعات، ثم لكل دفعة مقرراتها بالمدربين والشعب والساعات وحالة Good/Missing.', 'One tab per planning period: batches, trainers with hours and utilization, rooms, then each batch’s courses with trainers, sections, hours and Good/Missing.'],
  bundled_added: ['أُضيفت خطط جاهزة إلى قائمة "الخطة": {n}', 'Ready-made plans added to the Plan list: {n}'],
  bundled_updated: ['حُدّثت الخطط الجاهزة حسب آخر تعديل في الشيت: {n}', 'Ready-made plans updated to the latest sheet: {n}'],
  backup_copied: ['نُسخت النسخة الاحتياطية. الصقها في ملف نصي أو رسالة لحفظها.', 'Backup copied. Paste it into a text file or a message to keep it.'],
};
let UI;
const t = (k, v) => {
  let s = (L[k] || [k, k])[UI && UI.lang === 'ar' ? 0 : 1];
  if (v) s = s.replace(/\{(\w+)\}/g, (_, x) => (v[x] ?? ''));
  return s;
};
const AR = () => UI.lang === 'ar';
const fmtD = (s, kind = 'short') => {
  if (!isDate(s)) return '—';
  const loc = AR() ? 'ar-u-ca-gregory-nu-latn' : 'en-GB';
  const o = kind === 'short' ? { day: 'numeric', month: 'short' } : kind === 'long' ? { day: 'numeric', month: 'short', year: 'numeric' } : kind === 'month' ? { month: 'short', year: '2-digit' } : { month: 'long' };
  return new Intl.DateTimeFormat(loc, { ...o, timeZone: 'UTC' }).format(new Date(P(s)));
};
const fmtR = (a, b) => `${fmtD(a)} – ${fmtD(b, 'long')}`;

/* ============================================================ 3. icons */
const ic = (p, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${p}</svg>`;
const IC = {
  dashboard: ic('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
  timeline: ic('<path d="M3 5h8M7 10h10M5 15h7M10 20h11"/><path d="M3 3v18"/>'),
  assign: ic('<path d="M9 4h6v3H9z"/><path d="M15 5h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3"/><path d="m9 14 2 2 4-4"/>'),
  trainers: ic('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6.5 6.5 0 0 0-3-5.5"/>'),
  batches: ic('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'),
  plan: ic('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7M8 11h5"/>'),
  rooms: ic('<path d="M3 21h18M5 21V5l9-2v18M14 7h5v14"/><circle cx="11" cy="13" r=".6" fill="currentColor"/>'),
  reports: ic('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  prefs: ic('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  undo: ic('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  redo: ic('<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
  sun: ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: ic('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
  auto: ic('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 12h8M12 8v8"/>'),
  plus: ic('<path d="M12 5v14M5 12h14"/>'),
  trash: ic('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  edit: ic('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
  wand: ic('<path d="m15 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1zM5 19 16 8"/><path d="M19 13l.5 1 1 .5-1 .5-.5 1-.5-1-1-.5 1-.5z"/>'),
  copy: ic('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  download: ic('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  upload: ic('<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>'),
  alert: ic('<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h0"/>'),
  info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h0"/>'),
  x: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
  search: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  print: ic('<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><rect x="7" y="14" width="10" height="7"/>'),
  projector: ic('<rect x="3" y="8" width="18" height="9" rx="2"/><circle cx="15" cy="12.5" r="2.5"/><path d="M6 17v2M18 17v2"/>'),
  pc: ic('<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/>'),
  clock: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  speakers: ic('<path d="M5 9h3l5-4v14l-5-4H5z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>'),
  calendar: ic('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  refresh: ic('<path d="M20 11a8 8 0 0 0-14.7-4.4L3 9M4 13a8 8 0 0 0 14.7 4.4L21 15"/><path d="M3 4v5h5M21 20v-5h-5"/>'),
  bolt: ic('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  check: ic('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>'),
  xcircle: ic('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'),
  lock: ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  unlock: ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'),
  star: ic('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'),
  chevron: ic('<path d="m9 6 6 6-6 6"/>'),
  timetable: ic('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2.5v4M16 2.5v4M7 13h3M14 13h3M7 17h3"/>'),
  contrast: ic('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>'),
};
IC.sliders = IC.prefs;
IC.prefs = ic('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M2.5 12h3M18.5 12h3M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/><circle cx="12" cy="12" r="6.5"/>');
const sevIcon = s => (s === 'ok' ? IC.check : s === 'bad' ? IC.xcircle : s === 'warn' ? IC.alert : IC.info);
const sevPill = (s, label) => `<span class="pill ${s === 'bad' ? 'bad' : s === 'warn' ? 'warn' : s === 'ok' ? 'ok' : 'info'} with-ic">${sevIcon(s)}${esc(label || t('sv_' + s))}</span>`;

/* ============================================================ 4. store */
let DB;
const UNDO = [], REDO = [];
let VER = 0, CACHE = null, lastSaved = null;

// Plans can come from a shared database or a pasted backup, so ids, numbers and dates are cleaned here, before any page
// puts them into markup: ids lose characters that could break out of an attribute, numbers must be numbers, dates must be dates.
const safeId = v => String(v ?? '').replace(/[<>"'`&\\]/g, '').slice(0, 120);
const safeNum = (v, dflt = 0) => { const n = Number(v); return Number.isFinite(n) ? n : dflt; };
const safeDate = v => (isDate(v) ? v : '');
const fillDefaults = (obj, defs) => { Object.keys(defs).forEach(k => { if (!(k in obj)) obj[k] = defs[k]; }); return obj; };
function cleanData(d) {
  (d.batches || []).forEach(b => {
    b.id = safeId(b.id); b.trainees = safeNum(b.trainees); if (b.sections !== null && b.sections !== undefined) b.sections = safeNum(b.sections, null);
    Object.values(b.terms || {}).forEach(tm => { if (tm) { tm.start = safeDate(tm.start); tm.end = safeDate(tm.end); } });
  });
  (d.offerings || []).forEach(o => {
    o.id = safeId(o.id); o.batch = safeId(o.batch); o.course = safeId(o.course); o.sem = safeNum(o.sem, 1);
    o.contact = safeNum(o.contact); o.online = safeNum(o.online); if (o.required !== null && o.required !== undefined) o.required = safeNum(o.required, null);
    (o.splits || []).forEach(sp => { sp.trainer = safeId(sp.trainer); sp.sections = safeNum(sp.sections); });
    o.rooms = (o.rooms || []).map(safeId); o.backup = (o.backup || []).map(safeId);
  });
  (d.trainers || []).forEach(x => { x.id = safeId(x.id); x.maxLoad = safeNum(x.maxLoad, 25); x.availFrom = safeDate(x.availFrom); x.availTo = safeDate(x.availTo); });
  (d.courses || []).forEach(c => {
    c.code = safeId(c.code); ['lec', 'lab', 'ws', 'tut', 'contact', 'credit', 'sem'].forEach(k => { c[k] = safeNum(c[k]); });
    c.qualified = (c.qualified || []).map(safeId); c.rooms = (c.rooms || []).map(safeId); c.preferred = (c.preferred || []).map(safeId);
  });
  (d.rooms || []).forEach(r => { r.id = safeId(r.id); r.capacity = safeNum(r.capacity); r.ideal = safeNum(r.ideal); });
  (d.windows || []).forEach(w => { w.id = safeId(w.id); w.start = safeDate(w.start); w.end = safeDate(w.end); });
  (d.breaks || []).forEach(k => { k.id = safeId(k.id); k.start = safeDate(k.start); k.end = safeDate(k.end); });
  ((d.timetable || {}).entries || []).forEach(e => {
    e.id = safeId(e.id); e.oid = safeId(e.oid); e.room = safeId(e.room); e.kind = safeId(e.kind);
    ['sec', 'len', 'day', 'p'].forEach(k => { e[k] = safeNum(e[k]); });
  });
  if (d.settings) Object.keys(d.settings).forEach(k => { const v = d.settings[k]; if (typeof v === 'string' && !isDate(v) && !/^[\w.\- ]{0,60}$/.test(v)) d.settings[k] = safeId(v); });
}
function migrate(d) {
  d.log = d.log || [];
  d.breaks = d.breaks || [];
  d.windows = d.windows || [];
  d.departments = d.departments || [];
  d.settings.smart = fillDefaults(d.settings.smart || {}, SMART_DEFAULT);
  if (!Array.isArray(d.settings.periods) || !d.settings.periods.length) d.settings.periods = DEFAULT_PERIODS.map(x => ({ ...x }));
  d.settings.tt = fillDefaults(d.settings.tt || {}, TT_DEFAULT);
  d.timetable = d.timetable || { entries: [] };
  d.timetable.entries = d.timetable.entries || [];
  d.courses.forEach(c => {
    c.qualified = c.qualified || []; c.rooms = c.rooms || []; c.preferred = c.preferred || [];
    if (!c.dept) c.dept = guessDept(c, d);
  });
  d.batches.forEach(b => { if (b.sections === undefined) b.sections = null; b.terms = b.terms || {}; });
  d.offerings.forEach(o => { o.splits = o.splits || []; o.rooms = o.rooms || []; o.backup = o.backup || []; o.online = o.online || 0; });
  d.trainers.forEach(x => {
    if (!x.maxLoad && x.maxLoad !== 0) x.maxLoad = d.settings.maxLoad;
    if (x.maxPreps === undefined) x.maxPreps = null;
    x.availFrom = x.availFrom || ''; x.availTo = x.availTo || ''; x.noAuto = !!x.noAuto; x.limitNote = x.limitNote || '';
  });
  d.applied = d.applied || [];
  if (!d.applied.includes('limits-2026-11')) {
    const LIM = (window.__EXTRACT_CONFIG__ || {}).limits || {}; // reduced limits live in the private config, not in this code
    d.trainers.forEach(x => { if (LIM[x.id] && x.maxLoad === 25) x.maxLoad = LIM[x.id]; });
    d.applied.push('limits-2026-11');
  }
  cleanData(d);
  return d;
}
function guessDept(c, d) {
  if (/^ENG/.test(c.code) || c.code === 'ELT101') return 'ESL';
  const n = {};
  c.qualified.forEach(id => { const tr = d.trainers.find(x => x.id === id); if (tr) n[tr.dept] = (n[tr.dept] || 0) + 1; });
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  return /^(CMP|ETH|MGT)/.test(c.code) ? 'CC' : 'TT';
}
function seedData() { const d = clone(SEED); delete d.meta; return migrate(d); }
function newScenario(name, data) {
  const now = new Date().toISOString();
  return { id: uid('s'), name, created: now, updated: now, data };
}
function freshDB() {
  const s = newScenario(t('base_plan'), seedData());
  s.fromSheet = true;
  return { v: 1, active: s.id, scenarios: { [s.id]: s }, meta: SEED.meta, sheetVersion: (SEED.meta || {}).version };
}
// Plans that mirror the Manpower sheet. They follow sheet updates unless someone has edited them.
const isSheetPlan = sc => !!sc.fromSheet || /^(Base plan \(from sheet\)|الخطة الأساسية \(من الشيت\))/.test(sc.name || '');
const sheetDate = () => { const m = (SEED.meta || {}).sheetModified || (SEED.meta || {}).extractedAt || ''; return m.slice(0, 10); };
function sheetSync() {
  const cur = SEED.meta || {};
  if (!cur.version) return null;
  const seen = DB.sheetVersion || (DB.meta || {}).version || null;
  if (seen === cur.version) return null;
  if ((cur.sameAs || []).includes(seen)) { DB.meta = cur; DB.sheetVersion = cur.version; return null; }
  let updated = 0, kept = 0;
  Object.values(DB.scenarios).filter(isSheetPlan).forEach(sc => {
    if (!(sc.data.log || []).length) { sc.data = seedData(); sc.fromSheet = true; sc.updated = new Date().toISOString(); updated++; } else kept++;
  });
  DB.meta = cur; DB.sheetVersion = cur.version; DB.basePending = kept > 0;
  bump(); save();
  return { updated, kept };
}
function sheetBanner() {
  if (!DB.basePending) return '';
  return `<div class="banner info">${IC.refresh}<div><b>${t('sheet_updated_t', { d: fmtD(sheetDate(), 'long') })}</b><div>${t('sheet_updated_m')}</div></div>
    <div class="row" style="flex-wrap:nowrap"><button class="btn sm primary" data-act="sheet.apply">${t('sheet_apply')}</button><button class="btn sm ghost" data-act="sheet.keep">${t('sheet_keep')}</button></div></div>`;
}
function loadDB() {
  try {
    const raw = STORE.get(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.v === 1 && d.scenarios) {
        const bad = [];
        Object.keys(d.scenarios).forEach(id => {
          const s = d.scenarios[id];
          try {
            if (!/^[A-Za-z0-9_.-]{1,80}$/.test(id) || !s || !s.data) throw new Error('unreadable plan');
            s.id = id; s.name = String(s.name || id).slice(0, 200); migrate(s.data);
          } catch (e) { bad.push(s); delete d.scenarios[id]; console.warn('Plan set aside, it could not be read:', id, e); }
        });
        if (bad.length) { try { const k = KEY + '/set-aside'; STORE.set(k, JSON.stringify(JSON.parse(STORE.get(k) || '[]').concat(bad))); } catch (e) { /* nothing more to do */ } }
        if (!d.scenarios[d.active]) d.active = d.scenarios.planC ? 'planC' : Object.keys(d.scenarios).sort()[0];
        if (d.active) { d.meta = d.meta || SEED.meta; return d; }
      }
    }
  } catch (e) { /* fall through to fresh */ }
  return freshDB();
}
function loadUI() {
  let u = {};
  try { u = JSON.parse(localStorage.getItem(UIKEY) || '{}') || {}; } catch (e) { u = {}; }
  return Object.assign({
    route: 'dashboard', lang: 'en', theme: 'auto', win: null, selTerm: null, allTerms: false, planProg: null, prefTab: 'trainers', lim: { q: '', dept: 'all', all: false },
    tl: { dept: 'all', range: 'win', zoom: 22, activeOnly: true, sort: 'name' }, tt: { week: null, by: 'section', sel: null },
    tr: { dept: 'all', status: 'active', q: '', sort: 'peak' },
  }, u);
}
function saveUI() { try { localStorage.setItem(UIKEY, JSON.stringify(UI)); } catch (e) { /* ignore */ } }
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { STORE.set(KEY, JSON.stringify(DB)); lastSaved = new Date(); renderFoot(); } catch (e) { toast(t('save_fail')); }
  }, 200);
}
const SC = () => DB.scenarios[DB.active];
const D = () => SC().data;
function bump() { VER++; CACHE = null; }
function commit(label, fn) {
  const before = JSON.stringify(D());
  const res = fn(D());
  if (res === false) return false;
  UNDO.push({ sid: DB.active, data: before, label });
  if (UNDO.length > 50) UNDO.shift();
  REDO.length = 0;
  D().log.unshift({ at: new Date().toISOString(), msg: label });
  if (D().log.length > 300) D().log.length = 300;
  SC().updated = new Date().toISOString();
  bump(); save(); render();
  return res;
}
function undo() {
  const u = UNDO[UNDO.length - 1];
  if (!u) return toast(t('nothing_undo'));
  if (u.sid !== DB.active) return toast(t('other_plan_undo'));
  UNDO.pop();
  REDO.push({ sid: u.sid, data: JSON.stringify(D()), label: u.label });
  SC().data = JSON.parse(u.data);
  bump(); save(); render(); toast(t('undone', { x: u.label }));
}
function redo() {
  const r = REDO.pop();
  if (!r || r.sid !== DB.active) return;
  UNDO.push({ sid: r.sid, data: JSON.stringify(D()), label: r.label });
  SC().data = JSON.parse(r.data);
  bump(); save(); render();
}

/* ============================================================ 5. domain / derived model */
const byId = (arr, k = 'id') => new Map(arr.map(x => [x[k], x]));
const deptName = id => { const d = D().departments.find(x => x.id === id); return d ? (AR() ? d.nameAr : d.name) : id; };
const progName = id => { const p = D().programs.find(x => x.id === id); return p ? (AR() ? p.nameAr : p.name) : id; };
const tName = id => (D().trainers.find(x => x.id === id) || {}).name || id;
const secOf = (b, st) => (b.sections ?? Math.max(1, Math.round((b.trainees || 0) / (st.sectionSize || 25))));
const termKey = (b, s) => `${b}|${s}`;
const parseKey = k => { const [b, s] = String(k || '').split('|'); return { b, s: +s }; };

function X() {
  if (CACHE && CACHE.ver === VER && CACHE.winKey === UI.win) return CACHE;
  CACHE = derive(D(), UI.win);
  CACHE.ver = VER; CACHE.winKey = UI.win;
  return CACHE;
}

// Online merge: the online hours of `onlineMerge` sections are taught as one session, so a trainer with n sections of
// a course saves online × (n − ⌈n ÷ merge⌉) hours a week. Weekly load and limits count the hours left after that.
const mergeDed = (o, n, st) => (o.online > 0 ? o.online * (n - Math.ceil(n / Math.max(1, num(st.onlineMerge, 1)))) : 0);
const netHrs = (o, n, st) => n * o.contact - mergeDed(o, n, st);

function derive(d, winId) {
  const st = d.settings;
  const T = byId(d.trainers), C = byId(d.courses, 'code'), B = byId(d.batches), R = d.rooms;
  const RT = new Map(R.map(r => [r.id, r.type]));
  const h0 = sundayOf(st.horizonStart), h1 = st.horizonEnd;
  const weeks = [];
  for (let s = h0; s <= h1 && weeks.length < 160; s = addDays(s, 7)) weeks.push(s);
  const W = weeks.length;
  const wIndex = s => Math.floor((P(s) - P(h0)) / (7 * DAY));
  const isBreak = weeks.map(ws => {
    let n = 0;
    for (let i = 0; i < 5; i++) { const day = addDays(ws, i); if (d.breaks.some(k => isDate(k.start) && isDate(k.end) && day >= k.start && day <= k.end)) n++; }
    return n >= 3;
  });
  const win = d.windows.find(w => w.id === winId) || d.windows.find(w => w.id === st.window) || d.windows[0] ||
    { id: 'all', name: '—', start: weeks[0], end: h1 };
  const winIdx = [];
  weeks.forEach((ws, i) => { if (addDays(ws, 6) >= win.start && ws <= win.end) winIdx.push(i); });
  if (!winIdx.length) for (let i = 0; i < W; i++) winIdx.push(i);
  const inWin = new Uint8Array(W); winIdx.forEach(i => { inWin[i] = 1; });
  const today = todayISO();
  const todayIdx = wIndex(today);
  const tol = 1 + (num(st.overloadTolerance) / 100);

  const load = new Map(), gross = new Map(), items = new Map(); // load = hours after online merge; gross = before it
  d.trainers.forEach(x => { load.set(x.id, new Float64Array(W)); gross.set(x.id, new Float64Array(W)); items.set(x.id, []); });
  const deptDemand = {}, deptUnf = {};
  d.departments.forEach(dp => { deptDemand[dp.id] = new Float64Array(W); deptUnf[dp.id] = new Float64Array(W); });
  const roomDemand = {};
  const rd = key => (roomDemand[key] = roomDemand[key] || new Float64Array(W));

  const offs = [];
  for (const o of d.offerings) {
    const b = B.get(o.batch), c = C.get(o.course);
    if (!b || !c) continue;
    const term = b.terms[o.sem] || b.terms[String(o.sem)];
    const r = term && isDate(term.start) && isDate(term.end) && term.end >= term.start ? { a: wIndex(term.start), z: wIndex(term.end) } : null;
    const req = o.required ?? secOf(b, st);
    const asg = sum(o.splits.map(s => s.sections));
    const status = asg === req ? 'ok' : asg < req ? 'missing' : 'over';
    const f = c.contact ? o.contact / c.contact : 1;
    // Hours go to the room types this course actually uses (its suitable rooms): e.g. ELM lab hours run in workshops.
    const rtypes = o.rooms.map(id => RT.get(id)).filter(ty => ty && ty !== 'meeting');
    const has = new Set(rtypes);
    const cnt = {}; rtypes.forEach(ty => { cnt[ty] = (cnt[ty] || 0) + 1; });
    const maj = Object.entries(cnt).sort((p, q) => q[1] - p[1])[0];
    const pick = (pref, dflt) => (has.size ? (pref.find(p => has.has(p)) || maj[0]) : dflt);
    const per = { classroom: 0, lab: 0, workshop: 0 };
    per[pick(['classroom'], 'classroom')] += (num(c.lec) + num(c.tut)) * f;
    per[pick(['lab', 'workshop'], 'lab')] += num(c.lab) * f;
    per[pick(['workshop', 'lab'], 'workshop')] += num(c.ws) * f;
    if (!per.classroom && !per.lab && !per.workshop) per[pick(['classroom'], 'classroom')] = o.contact;
    const inW = !!r && r.z >= winIdx[0] && r.a <= winIdx[winIdx.length - 1];
    const x = { o, b, c, term, r, req, asg, status, per, inWin: inW, missing: Math.max(0, req - asg), extra: Math.max(0, asg - req), key: termKey(b.id, o.sem) };
    offs.push(x);
    if (!r) continue;
    const a = Math.max(0, r.a), z = Math.min(W - 1, r.z);
    for (const s of o.splits) {
      const full = s.sections * o.contact, ded = mergeDed(o, s.sections, st), hrs = full - ded;
      const tr = T.get(s.trainer);
      const Lw = load.get(s.trainer), Gw = gross.get(s.trainer);
      const dept = tr ? tr.dept : c.dept;
      for (let i = a; i <= z; i++) {
        if (isBreak[i]) continue;
        if (Lw) { Lw[i] += hrs; Gw[i] += full; }
        if (deptDemand[dept]) deptDemand[dept][i] += hrs;
      }
      if (items.has(s.trainer)) items.get(s.trainer).push({ x, s, hrs, full, ded });
    }
    for (let i = a; i <= z; i++) {
      if (isBreak[i]) continue;
      if (x.missing && deptUnf[c.dept]) deptUnf[c.dept][i] += x.missing * o.contact;
      for (const ty of ['classroom', 'lab', 'workshop']) if (per[ty]) rd(`${b.location}|${ty}`)[i] += req * per[ty];
    }
  }

  // trainees on site per week
  const traineesW = new Float64Array(W), traineesRPI = new Float64Array(W);
  for (const b of d.batches) {
    if (b.status === 'graduated') continue;
    const on = new Uint8Array(W);
    Object.values(b.terms).forEach(tm => {
      if (!isDate(tm.start) || !isDate(tm.end)) return;
      for (let i = Math.max(0, wIndex(tm.start)); i <= Math.min(W - 1, wIndex(tm.end)); i++) on[i] = 1;
    });
    for (let i = 0; i < W; i++) if (on[i]) { traineesW[i] += b.trainees; if (b.location === 'RPI') traineesRPI[i] += b.trainees; }
  }

  // capacity
  const deptCap = {};
  d.departments.forEach(dp => { deptCap[dp.id] = sum(d.trainers.filter(x => x.status === 'active' && x.dept === dp.id).map(x => x.maxLoad)); });
  const roomSupply = {};
  R.filter(r => r.active !== false && r.type !== 'meeting').forEach(r => {
    const k = `${r.location}|${r.type}`;
    roomSupply[k] = roomSupply[k] || { n: 0, seats: 0, periods: 0 };
    roomSupply[k].n++; roomSupply[k].seats += num(r.capacity); roomSupply[k].periods += num(st.periodsPerWeek, 35);
  });

  // trainer stats inside the window
  const teachIdx = winIdx.filter(i => !isBreak[i]);
  const tstats = new Map();
  for (const tr of d.trainers) {
    const Lw = load.get(tr.id);
    let peak = 0, pi = -1, s = 0;
    for (const i of teachIdx) { s += Lw[i]; if (Lw[i] > peak) { peak = Lw[i]; pi = i; } }
    const its = items.get(tr.id).filter(it => it.x.inWin);
    tstats.set(tr.id, {
      peak, pi, avg: teachIdx.length ? s / teachIdx.length : 0, util: tr.maxLoad ? peak / tr.maxLoad : 0,
      courses: new Set(its.map(it => it.x.c.code)).size, sections: sum(its.map(it => it.s.sections)), items: its,
      over: peak > tr.maxLoad * tol + 1e-9,
    });
  }

  // same-semester overlaps between batches of one program + broken term order within a batch
  const overlaps = [], selfOverlaps = [];
  const bl = d.batches.filter(b => b.status !== 'graduated');
  for (let i = 0; i < bl.length; i++) {
    const b1 = bl[i];
    const sems = Object.keys(b1.terms).map(Number).sort((a, b) => a - b);
    for (let k = 0; k < sems.length - 1; k++) {
      const t1 = b1.terms[sems[k]], t2 = b1.terms[sems[k + 1]];
      if (isDate(t1.end) && isDate(t2.start) && t2.start <= t1.end) selfOverlaps.push({ b: b1, s1: sems[k], s2: sems[k + 1] });
    }
    for (let j = i + 1; j < bl.length; j++) {
      const b2 = bl[j];
      if (b1.program !== b2.program) continue;
      for (const s of sems) {
        const t1 = b1.terms[s], t2 = b2.terms[s];
        if (!t1 || !t2 || !isDate(t1.start) || !isDate(t2.start)) continue;
        if (t1.start <= t2.end && t2.start <= t1.end) {
          const from = t1.start > t2.start ? t1.start : t2.start, to = t1.end < t2.end ? t1.end : t2.end;
          const c1 = new Set(d.offerings.filter(o => o.batch === b1.id && o.sem === s).map(o => o.course));
          const common = [...new Set(d.offerings.filter(o => o.batch === b2.id && o.sem === s && c1.has(o.course)).map(o => o.course))];
          const fromI = wIndex(from), toI = wIndex(to);
          overlaps.push({ b1, b2, sem: s, from, to, weeks: weeksBetween(from, to), common, fromI, toI, inWin: toI >= winIdx[0] && fromI <= winIdx[winIdx.length - 1] });
        }
      }
    }
  }

  // KPIs
  let traineesPeak = 0, traineesPeakI = winIdx[0], rpiPeak = 0, rpiPeakI = winIdx[0];
  for (const i of winIdx) {
    if (traineesW[i] > traineesPeak) { traineesPeak = traineesW[i]; traineesPeakI = i; }
    if (traineesRPI[i] > rpiPeak) { rpiPeak = traineesRPI[i]; rpiPeakI = i; }
  }
  const plannedTrainees = sum(d.batches.filter(b => b.status === 'planned').map(b => b.trainees));
  const active = d.trainers.filter(x => x.status === 'active');
  const utils = active.map(x => tstats.get(x.id).util);
  const deptRows = d.departments.map(dp => {
    let peak = 0, pi = winIdx[0], gapMax = 0, gi = -1;
    for (const i of teachIdx) {
      const dem = deptDemand[dp.id][i] + deptUnf[dp.id][i];
      if (dem > peak) { peak = dem; pi = i; }
      const g = dem - deptCap[dp.id];
      if (g > gapMax) { gapMax = g; gi = i; }
    }
    const trs = active.filter(x => x.dept === dp.id);
    return {
      dp, n: trs.length, cap: deptCap[dp.id], peak, pi, gap: gapMax, gi, fte: gapMax > 0 ? Math.ceil(gapMax / num(st.maxLoad, 25)) : 0,
      overN: trs.filter(x => tstats.get(x.id).over).length, util: deptCap[dp.id] ? peak / deptCap[dp.id] : 0,
    };
  });
  const roomRows = ['classroom', 'lab', 'workshop'].map(ty => {
    const k = `RPI|${ty}`, sup = roomSupply[k] || { n: 0, seats: 0, periods: 0 }, dem = roomDemand[k] || new Float64Array(W);
    let peak = 0, pi = winIdx[0];
    for (const i of teachIdx) if (dem[i] > peak) { peak = dem[i]; pi = i; }
    return { ty, sup, dem, peak, pi, util: sup.periods ? peak / sup.periods : 0 };
  });
  const offsWin = offs.filter(x => x.inWin);
  const kpi = {
    traineesPeak, traineesPeakI, plannedTrainees, rpiPeak, rpiPeakI,
    activeN: active.length, ratio: active.length ? traineesPeak / active.length : 0,
    avgUtil: utils.length ? sum(utils) / utils.length : 0,
    overN: active.filter(x => tstats.get(x.id).over).length,
    missing: sum(offsWin.map(x => x.missing)), missingCourses: offsWin.filter(x => x.missing).length,
    fte: sum(deptRows.map(r => r.fte)),
  };

  return {
    d, st, T, C, B, weeks, W, wIndex, isBreak, win, winIdx, inWin, teachIdx, today, todayIdx, tol,
    load, net: load, gross, items, deptDemand, deptUnf, deptCap, roomDemand, roomSupply, traineesW, traineesRPI,
    offs, tstats, overlaps, selfOverlaps, deptRows, roomRows, kpi, roomType: RT,
    weekLabel: i => (weeks[i] ? fmtR(weeks[i], addDays(weeks[i], 4)) : '—'),
  };
}

function peakIn(arr, a, z, isBreak) {
  let m = 0;
  for (let i = Math.max(0, a); i <= Math.min(arr.length - 1, z); i++) if (!isBreak[i] && arr[i] > m) m = arr[i];
  return m;
}
const level = u => (u <= 0 ? 0 : u < 0.5 ? 1 : u < 0.8 ? 2 : u < 0.95 ? 3 : u <= 1.0001 ? 4 : u <= 1.15 ? 5 : 6);

/* ---------------- alerts */
function buildAlerts(x) {
  const out = [];
  const st = x.st;
  x.overlaps.filter(o => o.inWin).forEach(o => out.push({
    sev: o.common.length ? 'bad' : 'warn', kind: 'overlap',
    title: t('al_overlap_t', { a: o.b1.name, b: o.b2.name, s: t('semN', { n: o.sem }) }),
    msg: t('al_overlap_m', { from: fmtD(o.from), to: fmtD(o.to, 'long'), n: o.weeks, c: o.common.join('، ') || '—' }),
    acts: [['go', 'timeline', t('go_timeline')], ['term', termKey(o.b2.id, o.sem), t('go_assign')]],
  }));
  x.selfOverlaps.forEach(s => out.push({
    sev: 'bad', kind: 'dates', title: t('al_selfoverlap_t', { a: s.b.name }),
    msg: t('al_selfoverlap_m', { s1: t('semN', { n: s.s1 }), s2: t('semN', { n: s.s2 }) }), acts: [['go', 'batches', t('go_batches')]],
  }));
  x.d.trainers.filter(tr => x.tstats.get(tr.id).over).sort((a, b) => x.tstats.get(b.id).util - x.tstats.get(a.id).util).forEach(tr => {
    const s = x.tstats.get(tr.id);
    const why = x.items.get(tr.id).filter(it => it.x.r && s.pi >= it.x.r.a && s.pi <= it.x.r.z)
      .map(it => `${it.x.b.name} ${it.x.c.code} (${fmtN(it.hrs)})`).join('، ');
    out.push({
      sev: 'bad', kind: 'over', title: t('al_over_t', { n: tr.name, h: fmtN(s.peak), m: tr.maxLoad }) + ` · ${pct(s.util)}`,
      msg: t('al_over_m', { w: fmtD(x.weeks[s.pi]), why }), acts: [['trainer', tr.id, t('go_trainer')]],
    });
  });
  x.deptRows.forEach(r => {
    if (r.fte > 0) out.push({
      sev: 'bad', kind: 'hire', title: t('al_hire_t', { d: deptName(r.dp.id), n: r.fte }),
      msg: t('al_hire_m', { w: fmtD(x.weeks[r.gi]), dm: fmtN(r.gap + r.cap), cp: fmtN(r.cap) }), acts: [['go', 'timeline', t('go_timeline')]],
    });
    else if (r.overN) out.push({
      sev: 'info', kind: 'rebal', title: t('al_rebal_t', { d: deptName(r.dp.id) }),
      msg: t('al_rebal_m', { dm: fmtN(r.peak), cp: fmtN(r.cap) }), acts: [['go', 'timeline', t('go_timeline')]],
    });
  });
  const groups = {};
  x.offs.filter(o => o.inWin && o.missing).forEach(o => { (groups[o.key] = groups[o.key] || []).push(o); });
  Object.entries(groups).forEach(([k, arr]) => out.push({
    sev: 'warn', kind: 'missing', title: t('al_missing_t', { b: `${arr[0].b.name} · ${t('semN', { n: arr[0].o.sem })}`, n: sum(arr.map(o => o.missing)) }),
    msg: t('al_missing_m', { c: arr.map(o => `${o.c.code} (${o.missing})`).join('، ') }), acts: [['term', k, t('go_assign')]],
  }));
  x.offs.filter(o => o.inWin && o.extra).forEach(o => out.push({
    sev: 'warn', kind: 'extra', title: t('al_overasg_t', { b: `${o.b.name} · ${t('sN', { n: o.o.sem })}`, c: o.c.code, a: o.asg, r: o.req }),
    msg: t('al_overasg_m'), acts: [['term', o.key, t('go_assign')]],
  }));
  x.roomRows.filter(r => r.util > 1).forEach(r => out.push({
    sev: 'warn', kind: 'room', title: t('al_room_t', { r: t('rtp_' + r.ty), p: pct(r.util) }),
    msg: t('al_room_m', { w: fmtD(x.weeks[r.pi]), dm: fmtN(r.peak), cp: r.sup.periods, n: r.sup.n, pp: st.periodsPerWeek }), acts: [['go', 'rooms', t('go_rooms')]],
  }));
  if (st.buildingCapacity && x.kpi.rpiPeak > st.buildingCapacity) out.push({
    sev: 'warn', kind: 'building', title: t('al_bld_t', { n: x.kpi.rpiPeak, c: st.buildingCapacity }),
    msg: t('al_bld_m', { w: fmtD(x.weeks[x.kpi.rpiPeakI]) }), acts: [['go', 'rooms', t('go_rooms')]],
  });
  const ratio = x.kpi.ratio;
  if (ratio && (ratio < st.ratioMin || ratio > st.ratioMax)) out.push({
    sev: 'info', kind: 'ratio', title: t('al_ratio_t', { r: fmtN(ratio) }), msg: t('al_ratio_m', { a: st.ratioMin, b: st.ratioMax }), acts: [],
  });
  x.d.trainers.filter(tr => tr.status !== 'active' && x.tstats.get(tr.id).items.length).forEach(tr => out.push({
    sev: 'info', kind: 'inactive', title: t('al_inactive_t', { n: tr.name, s: t('st_' + tr.status) }),
    msg: t('al_inactive_m', { c: x.tstats.get(tr.id).items.map(it => `${it.x.b.name} ${it.x.c.code}`).join('، ') }), acts: [['trainer', tr.id, t('go_trainer')]],
  }));
  const seen = new Set();
  x.offs.filter(o => o.inWin).forEach(o => o.o.splits.forEach(s => {
    const k = s.trainer + o.c.code;
    if (!o.c.qualified.includes(s.trainer) && !seen.has(k)) {
      seen.add(k);
      out.push({ sev: 'info', kind: 'unq', title: t('al_unq_t', { n: tName(s.trainer), c: o.c.code }), msg: t('al_unq_m'), acts: [['course', o.c.code, t('go_plan')]] });
    }
  }));
  if (((x.d.timetable || {}).entries || []).length) {
    const TS = ttStats(x);
    if (TS.bad.size) out.push({ sev: 'warn', kind: 'ttc', title: t('al_ttc_t', { n: TS.bad.size }), msg: t('al_ttc_m'), acts: [['go', 'timetable', t('open_tt')]] });
    if (TS.need > TS.have) out.push({ sev: 'info', kind: 'ttu', title: t('al_ttu_t', { n: TS.need - TS.have }), msg: t('al_ttu_m'), acts: [['go', 'timetable', t('open_tt')]] });
  }
  x.d.trainers.filter(tr => tr.availFrom || tr.availTo).forEach(tr => {
    const bad = x.tstats.get(tr.id).items.filter(it => it.x.term && ((tr.availFrom && it.x.term.start < tr.availFrom) || (tr.availTo && it.x.term.end > tr.availTo)));
    if (bad.length) out.push({
      sev: 'bad', kind: 'unavail', title: t('al_unavail_t', { n: tr.name }),
      msg: t('al_unavail_m', { c: bad.map(it => `${it.x.b.name} ${it.x.c.code}`).join('، '), a: tr.availFrom ? fmtD(tr.availFrom, 'long') : '—', b: tr.availTo ? fmtD(tr.availTo, 'long') : '—' }),
      acts: [['trainer', tr.id, t('go_trainer')]],
    });
  });
  const rank = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
}

/* ---------------- smart assign
   Requirements (hard): qualified trainer, within weekly limit (+allowance) in every week of the term,
   at most N different courses at once, locked splits never change.
   Preferences (weighted): balanced load, same trainer for the same course, preferred trainers. */
const SMART_DEFAULT = { mode: 'fix', wBalance: 7, wContinuity: 6, wPref: 8, maxPreps: 4, useVacancies: false, keepStarted: true };
function smartAssign(d, { ids, mode }) {
  const st = d.settings;
  const sm = Object.assign({}, SMART_DEFAULT, st.smart || {});
  const tol = 1 + num(st.overloadTolerance) / 100;
  const scope = new Set(ids);
  const today = todayISO();
  const startOf = o => { const b = d.batches.find(z => z.id === o.batch); const tm = b && (b.terms[o.sem] || b.terms[String(o.sem)]); return tm && tm.start; };
  const frozen = new Set(sm.keepStarted ? d.offerings.filter(o => scope.has(o.id) && startOf(o) && startOf(o) <= today).map(o => o.id) : []);
  if (mode === 'rebuild') d.offerings.forEach(o => { if (scope.has(o.id) && !frozen.has(o.id)) o.splits = o.splits.filter(s => s.locked); });
  const x = derive(d, UI.win);
  const loads = new Map([...x.load].map(([k, v]) => [k, Float64Array.from(v)]));
  const idxOf = new Map();
  x.offs.forEach(xo => {
    if (!xo.r) return;
    const idx = [];
    for (let i = Math.max(0, xo.r.a); i <= Math.min(x.W - 1, xo.r.z); i++) if (!x.isBreak[i]) idx.push(i);
    idxOf.set(xo.o.id, idx);
  });
  // trainer -> Map(offeringId -> {code, a, z}) : what each trainer teaches and when
  const tc = new Map(d.trainers.map(tr => [tr.id, new Map()]));
  x.offs.forEach(xo => xo.o.splits.forEach(s => {
    if (xo.r && s.sections > 0 && tc.has(s.trainer)) tc.get(s.trainer).set(xo.o.id, { code: xo.c.code, a: xo.r.a, z: xo.r.z });
  }));
  const offById = new Map(d.offerings.map(o => [o.id, o]));
  const work = x.offs.filter(xo => scope.has(xo.o.id) && xo.r);
  const availOk = (tr, xo) => (!tr.availFrom || !xo.term || xo.term.start >= tr.availFrom) && (!tr.availTo || !xo.term || xo.term.end <= tr.availTo);
  const elig = xo => d.trainers.filter(tr => (tr.status === 'active' && !tr.noAuto && availOk(tr, xo) && xo.c.qualified.includes(tr.id)) ||
    (sm.useVacancies && tr.status === 'vacancy' && tr.dept === xo.c.dept));
  const prepsOk = (tr, xo) => {
    const m = tc.get(tr.id);
    if (!m) return true;
    const codes = new Set();
    for (const v of m.values()) if (v.z >= xo.r.a && v.a <= xo.r.z) { if (v.code === xo.c.code) return true; codes.add(v.code); }
    return codes.size < Math.max(1, num(tr.maxPreps || sm.maxPreps, 4));
  };
  const teachesCode = (tr, code) => { const m = tc.get(tr.id); if (m) for (const v of m.values()) if (v.code === code) return true; return false; };
  // hours one more section adds for this trainer, after online merge (every other one can share an online session)
  const gain = (tid, off) => { const sp = off.splits.find(s => s.trainer === tid && !s.locked), n = sp ? sp.sections : 0; return netHrs(off, n + 1, st) - netHrs(off, n, st); };
  function evalCand(tr, xo, off, exclude) {
    if (tr.id === exclude) return null;
    if (off.splits.some(sp => sp.trainer === tr.id && sp.locked)) return null;
    if (!prepsOk(tr, xo)) return null;
    const Lw = loads.get(tr.id), idx = idxOf.get(off.id);
    if (!Lw || !idx) return null;
    let pk = 0;
    const g = gain(tr.id, off);
    for (const i of idx) pk = Math.max(pk, Lw[i] + g);
    if (tr.status === 'active' && pk > tr.maxLoad * tol + 1e-9) return null;
    let s = (sm.wBalance / 10) * (pk / (tr.maxLoad || 25));
    if (off.splits.some(sp => sp.trainer === tr.id)) s -= (sm.wContinuity / 10) * 0.5;
    else if (teachesCode(tr, xo.c.code)) s -= (sm.wContinuity / 10) * 0.3;
    if ((xo.c.preferred || []).includes(tr.id)) s -= (sm.wPref / 10) * 0.5;
    if (tr.status === 'vacancy') s += 5;
    s += Math.max(0, xo.c.qualified.indexOf(tr.id)) * 0.002;
    return s;
  }
  const addSec = (tr, xo, off) => {
    let sp = off.splits.find(s => s.trainer === tr.id && !s.locked);
    if (!sp) { sp = { trainer: tr.id, sections: 0 }; off.splits.push(sp); }
    const g = netHrs(off, sp.sections + 1, st) - netHrs(off, sp.sections, st);
    sp.sections++;
    const Lw = loads.get(tr.id);
    for (const i of idxOf.get(off.id)) Lw[i] += g;
    tc.get(tr.id).set(off.id, { code: xo.c.code, a: xo.r.a, z: xo.r.z });
  };
  const removeSec = (tid, off) => {
    const k = off.splits.findIndex(s => s.trainer === tid && !s.locked);
    if (k < 0) return false;
    const sp = off.splits[k];
    const g = netHrs(off, sp.sections, st) - netHrs(off, sp.sections - 1, st);
    sp.sections--;
    const Lw = loads.get(tid);
    if (Lw) for (const i of idxOf.get(off.id)) Lw[i] -= g;
    if (sp.sections <= 0) { off.splits.splice(k, 1); if (!off.splits.some(s => s.trainer === tid) && tc.has(tid)) tc.get(tid).delete(off.id); }
    return true;
  };

  // 0) trim over-assigned courses: take the extra sections from the busiest unlocked trainer
  let trimmed = 0;
  const peakOf = (tid, off) => { const Lw = loads.get(tid); let m = 0; if (Lw) for (const i of idxOf.get(off.id)) m = Math.max(m, Lw[i]); return m; };
  for (const xo of work) {
    const off = offById.get(xo.o.id);
    let extra = sum(off.splits.map(s => s.sections)) - (off.required ?? secOf(xo.b, st));
    while (extra > 0) {
      const sp = off.splits.filter(s => !s.locked && s.sections > 0).sort((p, q) => peakOf(q.trainer, off) - peakOf(p.trainer, off))[0];
      if (!sp) break;
      removeSec(sp.trainer, off); extra--; trimmed++;
    }
  }

  // 0b) release sections held by trainers who are not available for the whole term
  for (const xo of work) {
    if (frozen.has(xo.o.id)) continue;
    const off = offById.get(xo.o.id);
    off.splits.slice().forEach(sp => {
      const tr = d.trainers.find(z => z.id === sp.trainer);
      if (tr && !sp.locked && !availOk(tr, xo)) { let guard = 50; while (guard-- > 0 && off.splits.some(z => z.trainer === tr.id && !z.locked && z.sections > 0)) removeSec(tr.id, off); }
    });
  }

  // 1) fill unassigned sections: most constrained course first, longest contact first
  let filled = 0;
  const order = work.map(xo => ({ xo, off: offById.get(xo.o.id), n: elig(xo).length }))
    .sort((p, q) => p.n - q.n || q.off.contact - p.off.contact);
  for (const { xo, off } of order) {
    const req = off.required ?? secOf(xo.b, st);
    let need = req - sum(off.splits.map(s => s.sections));
    const C = elig(xo);
    while (need > 0) {
      let best = null, bs = Infinity;
      for (const tr of C) { const s = evalCand(tr, xo, off); if (s !== null && s < bs) { bs = s; best = tr; } }
      if (!best) break;
      addSec(best, xo, off); need--; filled++;
    }
  }

  // 2) fix overloads: repeatedly move one section away from the most overloaded trainer
  let moved = 0;
  const stuck = new Set();
  if (mode !== 'fill') {
    for (let it = 0; it < 800; it++) {
      let worst = null, wv = 0, wi = -1;
      for (const tr of d.trainers) {
        if (tr.status !== 'active' || stuck.has(tr.id)) continue;
        const Lw = loads.get(tr.id), lim = tr.maxLoad * tol;
        for (const i of x.teachIdx) if (Lw[i] - lim > wv + 1e-9) { wv = Lw[i] - lim; worst = tr; wi = i; }
      }
      if (!worst) break;
      let mv = null, bs = Infinity;
      for (const xo of work) {
        const off = offById.get(xo.o.id), idx = idxOf.get(off.id);
        if (frozen.has(off.id) || !idx || !idx.includes(wi)) continue;
        if (!off.splits.some(s => s.trainer === worst.id && !s.locked && s.sections > 0)) continue;
        for (const tr of elig(xo)) {
          const s = evalCand(tr, xo, off, worst.id);
          if (s !== null && s < bs) { bs = s; mv = { tr, xo, off }; }
        }
      }
      if (!mv) { stuck.add(worst.id); continue; }
      removeSec(worst.id, mv.off);
      addSec(mv.tr, mv.xo, mv.off);
      moved++;
    }
  }
  const left = [];
  work.forEach(xo => {
    const off = offById.get(xo.o.id);
    const miss = (off.required ?? secOf(xo.b, st)) - sum(off.splits.map(s => s.sections));
    if (miss > 0) left.push({ code: xo.c.code, batch: xo.b.name, n: miss });
  });
  const stuckInfo = [...stuck].map(id => {
    const tr = d.trainers.find(z => z.id === id), Lw = loads.get(id), lim = tr.maxLoad * tol;
    const over = x.teachIdx.filter(i => Lw[i] > lim + 1e-9);
    const inOverlap = over.length > 0 && over.every(i => x.overlaps.some(ov => i >= ov.fromI && i <= ov.toI));
    return { id, peak: Math.max(0, ...over.map(i => Lw[i])), max: tr.maxLoad, from: over.length ? x.weeks[over[0]] : null, to: over.length ? addDays(x.weeks[over[over.length - 1]], 4) : null, weeks: over.length, inOverlap };
  }).filter(sI => sI.weeks > 0).sort((p, q) => q.peak / q.max - p.peak / p.max);
  return { filled, moved, trimmed, left, stuck: stuckInfo };
}
function autoFill(d, offIds) {
  const r = smartAssign(d, { ids: offIds, mode: 'fill' });
  return { filled: r.filled, left: sum(r.left.map(l => l.n)) };
}
function diffPlans(before, after, ids) {
  const B = new Map(before.offerings.map(o => [o.id, o]));
  const rows = [];
  after.offerings.forEach(o => {
    if (!ids.has(o.id)) return;
    const m = new Map();
    ((B.get(o.id) || {}).splits || []).forEach(s => m.set(s.trainer, (m.get(s.trainer) || 0) - s.sections));
    o.splits.forEach(s => m.set(s.trainer, (m.get(s.trainer) || 0) + s.sections));
    const ch = [...m].filter(([, v]) => v !== 0).sort((p, q) => q[1] - p[1]);
    if (ch.length) rows.push({ o, ch, key: termKey(o.batch, o.sem) });
  });
  return rows;
}
function planMetrics(x) {
  const act = x.d.trainers.filter(tr => tr.status === 'active');
  let top = null;
  act.forEach(tr => { const s = x.tstats.get(tr.id); if (!top || s.util > top.util) top = { tr, ...s }; });
  return { missing: x.kpi.missing, overN: x.kpi.overN, top, avgUtil: x.kpi.avgUtil, rd: readiness(x) };
}
function readiness(x) {
  const offs = x.offs.filter(o => o.inWin);
  const req = sum(offs.map(o => o.req)), asg = sum(offs.map(o => Math.min(o.asg, o.req)));
  const coverage = req ? asg / req : 1;
  const act = x.d.trainers.filter(tr => tr.status === 'active');
  const within = act.filter(tr => !x.tstats.get(tr.id).over).length;
  const loadOk = act.length ? within / act.length : 1;
  const rooms = x.roomRows.filter(r => r.sup.n);
  const roomsWithin = rooms.filter(r => r.util <= 1.0001).length;
  const roomsOk = rooms.length ? roomsWithin / rooms.length : 1;
  return { score: Math.round(100 * (0.5 * coverage + 0.35 * loadOk + 0.15 * roomsOk)), coverage, asg, req, loadOk, within, actN: act.length, roomsOk, roomsWithin, roomsN: rooms.length };
}

/* ---------------- section bookkeeping
   Like the sheet: sections = round(trainees ÷ section size); trainer hours = sections × contact hours.
   Unlike the sheet, every course is kept consistent on its own: adding, removing or changing a trainer
   moves sections between trainers so the course total stays equal to its sections, and every move is reported. */
function offCtx(d, oid) {
  const x = derive(d, UI.win);
  const xo = x.offs.find(z => z.o.id === oid);
  const o = d.offerings.find(z => z.id === oid);
  const a = xo && xo.r ? xo.r.a : 0, z = xo && xo.r ? xo.r.z : -1;
  const tr = id => d.trainers.find(q => q.id === id);
  const peak = id => peakIn(x.load.get(id) || [], a, z, x.isBreak);
  const lim = id => { const q = tr(id); return q ? q.maxLoad * (1 + num(d.settings.overloadTolerance) / 100) : 0; };
  // hours this course gives a trainer (after online merge): when the context was made, and now
  const own = id => sum(o.splits.filter(s => s.trainer === id).map(s => netHrs(o, s.sections, d.settings)));
  const h0 = new Map(o.splits.map(s => [s.trainer, 0]));
  h0.forEach((_, id) => h0.set(id, own(id)));
  const after = id => peak(id) - (h0.get(id) || 0) + own(id);
  const room = p => after(p.trainer) + netHrs(o, p.sections + 1, d.settings) - netHrs(o, p.sections, d.settings) <= lim(p.trainer) + 1e-9;
  const req = xo ? xo.req : (o.required ?? 0);
  const asg = () => sum(o.splits.map(s => s.sections));
  const label = xo ? `${xo.c.code} · ${xo.b.name} ${t('sN', { n: o.sem })}` : o.course;
  return { x, xo, o, tr, peak, lim, after, room, req, asg, label };
}
// "Trainer A 12 → 24 h/wk": peak inside this course's term, after online merge. Call it once the splits are changed.
function hoursLine(c, id, delta) {
  const before = c.peak(id), after = c.after(id);
  const q = c.tr(id), over = q && after > c.lim(id) + 1e-9;
  return `${tName(id)} ${delta > 0 ? '+' : '−'}${Math.abs(delta)} ${t('sections_short')} · ${fmtN(before)} → ${fmtN(after)} ${t('hpw')}${over ? ' ⚠ ' + t('over_limit_by', { h: fmtN(after - q.maxLoad) }) : ''}`;
}
// take n sections from the other unlocked trainers of this course, biggest share first
function takeFrom(c, n, exceptId) {
  const got = new Map();
  while (n > 0) {
    const s = c.o.splits.filter(p => p.trainer !== exceptId && !p.locked && p.sections > 0)
      .sort((p, q) => q.sections - p.sections || c.after(q.trainer) - c.after(p.trainer))[0];
    if (!s) break;
    s.sections--; n--;
    got.set(s.trainer, (got.get(s.trainer) || 0) + 1);
  }
  c.o.splits = c.o.splits.filter(p => p.sections > 0 || p.locked);
  return { got, short: n };
}
// give n sections to the other active, unlocked trainers of this course who still have time, least loaded first
function giveTo(c, n, exceptId) {
  const got = new Map();
  while (n > 0) {
    const pick = c.o.splits
      .filter(p => p.trainer !== exceptId && !p.locked && c.tr(p.trainer) && c.tr(p.trainer).status === 'active' && c.room(p))
      .sort((u, v) => c.after(u.trainer) / c.lim(u.trainer) - c.after(v.trainer) / c.lim(v.trainer))[0];
    if (!pick) break;
    pick.sections++; n--;
    got.set(pick.trainer, (got.get(pick.trainer) || 0) + 1);
  }
  return { got, left: n };
}
const movedLines = (c, map, sign) => [...map].map(([id, k]) => hoursLine(c, id, sign * k));
const missingLine = c => { const m = c.req - c.asg(); return m > 0 ? t('n_unassigned', { n: m }) : m < 0 ? t('n_extra', { n: -m }) : t('course_complete', { n: c.req }); };

function opAddTrainer(d, oid, tid, want) {
  const c = offCtx(d, oid), o = c.o;
  const missing = Math.max(0, c.req - c.asg());
  const others = o.splits.filter(s => !s.locked && s.trainer !== tid).length;
  let k = want ?? (missing > 0 ? missing : Math.max(1, Math.floor(c.req / (others + 1))));
  k = Math.max(1, Math.round(k));
  const fromFree = Math.min(missing, k);
  const { got, short } = takeFrom(c, k - fromFree, tid);
  const gained = k - short;
  if (gained <= 0) return { sev: 'warn', title: t('nothing_to_give', { c: c.label }), lines: [t('all_locked')] };
  let sp = o.splits.find(s => s.trainer === tid && !s.locked);
  if (!sp) { sp = { trainer: tid, sections: 0 }; o.splits.push(sp); }
  sp.sections += gained;
  const lines = [hoursLine(c, tid, gained)];
  if (fromFree) lines.push(t('from_unassigned', { n: fromFree }));
  lines.push(...movedLines(c, got, -1), missingLine(c));
  const q = c.tr(tid);
  if (q && c.xo && !c.xo.c.qualified.includes(tid)) lines.push('⚠ ' + t('not_qualified_for', { c: c.xo.c.code }));
  return { sev: q && c.after(tid) > c.lim(tid) + 1e-9 ? 'warn' : 'ok', title: t('added_to', { n: tName(tid), k: gained, c: c.label }), lines };
}
function opRemoveTrainer(d, oid, i) {
  const c = offCtx(d, oid), o = c.o, s = o.splits[i];
  if (!s) return null;
  const n = s.sections, tid = s.trainer;
  o.splits.splice(i, 1);
  const { got, left } = giveTo(c, n, tid);
  const lines = [hoursLine(c, tid, -n), ...movedLines(c, got, 1)];
  if (left) lines.push(t('n_unassigned', { n: left }));
  else lines.push(missingLine(c));
  return { sev: left ? 'warn' : 'ok', title: t('removed_from', { n: tName(tid), k: n, c: c.label }), lines };
}
function opSetSections(d, oid, i, v) {
  const c = offCtx(d, oid), o = c.o, s = o.splits[i];
  if (!s) return null;
  v = Math.max(0, Math.round(v));
  const cur = s.sections, delta = v - cur;
  if (!delta) return false;
  if (v === 0) return opRemoveTrainer(d, oid, i);
  const lines = [];
  if (delta > 0) {
    const missing = Math.max(0, c.req - c.asg());
    const fromFree = Math.min(missing, delta);
    const { got, short } = takeFrom(c, delta - fromFree, s.trainer);
    const gained = delta - short;
    if (gained <= 0) return { sev: 'warn', title: t('cant_add', { c: c.label, n: c.req }), lines: [t('raise_sections_first')] };
    s.sections += gained;
    lines.push(hoursLine(c, s.trainer, gained));
    if (fromFree) lines.push(t('from_unassigned', { n: fromFree }));
    lines.push(...movedLines(c, got, -1));
    if (short) lines.push(t('only_n_sections', { n: c.req }));
  } else {
    s.sections = v;
    const { got, left } = giveTo(c, -delta, s.trainer);
    lines.push(hoursLine(c, s.trainer, delta), ...movedLines(c, got, 1));
    if (left) lines.push(t('n_unassigned', { n: left }));
  }
  if (!lines.some(l => l === t('n_unassigned', { n: c.req - c.asg() }))) lines.push(missingLine(c));
  return { sev: c.asg() === c.req ? 'ok' : 'warn', title: t('changed_sections', { n: tName(s.trainer), c: c.label, a: cur, b: s.sections }), lines };
}
function opSwapTrainer(d, oid, i, tid) {
  const c = offCtx(d, oid), o = c.o, s = o.splits[i];
  if (!s || s.trainer === tid) return false;
  const from = s.trainer, n = s.sections;
  const dup = o.splits.find((p, k) => k !== i && p.trainer === tid);
  if (dup) { dup.sections += n; o.splits.splice(i, 1); } else s.trainer = tid;
  const lines = [hoursLine(c, from, -n), hoursLine(c, tid, n)];
  if (c.xo && !c.xo.c.qualified.includes(tid)) lines.push('⚠ ' + t('not_qualified_for', { c: c.xo.c.code }));
  return { sev: c.after(tid) > c.lim(tid) + 1e-9 ? 'warn' : 'ok', title: t('swapped', { a: tName(from), b: tName(tid), k: n, c: c.label }), lines };
}
// after the required number of sections changes: trim extras (biggest share first) or report new gaps
function reconcileOffering(d, oid) {
  const c = offCtx(d, oid);
  const diff = c.asg() - c.req;
  if (diff > 0) {
    const { got } = takeFrom(c, diff, null);
    return { lines: movedLines(c, got, -1), label: c.label, extra: diff - [...got.values()].reduce((p, q) => p + q, 0) };
  }
  return { lines: diff < 0 ? [t('n_unassigned', { n: -diff })] : [], label: c.label };
}
function opRequired(d, oid, val) {
  const o = d.offerings.find(z => z.id === oid);
  const before = offCtx(d, oid).req;
  o.required = val;
  const r = reconcileOffering(d, oid), after = offCtx(d, oid).req;
  return { sev: r.lines.length ? 'warn' : 'ok', title: t('sections_changed', { c: r.label, a: before, b: after }), lines: r.lines.length ? r.lines : [missingLine(offCtx(d, oid))] };
}
function opContact(d, oid, val) {
  const c = offCtx(d, oid), o = c.o, old = o.contact;
  if (val === old) return false;
  const lines = o.splits.map(s => { const b = c.peak(s.trainer); return `${tName(s.trainer)} · ${fmtN(b)} → ${fmtN(b + s.sections * (val - old))} ${t('hpw')}`; });
  o.contact = val;
  return { sev: 'ok', title: t('contact_changed', { c: c.label, a: fmtN(old), b: fmtN(val) }), lines };
}
function reconcileBatch(d, bid) {
  const lines = [];
  d.offerings.filter(o => o.batch === bid && o.required == null).forEach(o => {
    const r = reconcileOffering(d, o.id);
    r.lines.forEach(l => lines.push(`${r.label}: ${l}`));
  });
  return lines;
}

function genFromPlan(d, bid, sem) {
  const b = d.batches.find(x => x.id === bid);
  if (!b) return 0;
  const have = new Set(d.offerings.filter(o => o.batch === bid && o.sem === sem).map(o => o.course));
  const add = d.courses.filter(c => c.program === b.program && c.sem === sem && !have.has(c.code));
  add.forEach(c => d.offerings.push({ id: uid('o'), batch: bid, sem, course: c.code, contact: c.contact, required: null, splits: [], rooms: [...c.rooms], backup: [], online: 0, note: '' }));
  return add.length;
}
function cascadeTerms(start, n, st) {
  const terms = {};
  let s = start;
  for (let k = 1; k <= n; k++) {
    const e = addDays(s, num(st.termWeeks, 17) * 7 - 3);
    terms[k] = { start: s, end: e };
    s = addDays(nextSunday(e), num(st.gapWeeks, 0) * 7);
  }
  return terms;
}

/* ============================================================ 6. shell rendering */
const ROUTES = [
  ['nav_stage1', ['dashboard', 'timeline', 'assign']],
  ['nav_stage2', ['timetable']],
  ['nav_data', ['trainers', 'batches', 'plan', 'rooms']],
  ['nav_sys', ['reports', 'prefs']],
];
function renderNav() {
  const x = X();
  const al = buildAlerts(x).filter(a => a.sev === 'bad').length;
  const badge = { dashboard: al ? `<span class="badge">${al}</span>` : '', assign: x.kpi.missing ? `<span class="badge amber">${x.kpi.missing}</span>` : '' };
  $('#nav').innerHTML = ROUTES.map(([g, rs]) => `<div class="nav-label">${t(g)}</div>` + rs.map(r =>
    `<a href="#${r}" class="${UI.route === r ? 'on' : ''}" ${UI.route === r ? 'aria-current="page"' : ''}>${IC[r]}<span>${t(r)}</span>${badge[r] || ''}</a>`).join('')).join('');
}
function renderFoot() {
  const el = $('#railFoot');
  if (!el) return;
  const m = DB.meta || {};
  el.innerHTML = `<div>${t('saved')}: <b>${lastSaved ? lastSaved.toLocaleTimeString(AR() ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</b></div>
    <div>${t('source')}: <b>${esc(m.source || '')}</b></div>${sheetDate() ? `<div>${t('sheet_as_of')}: <b>${fmtD(sheetDate(), 'long')}</b></div>` : ''}<div>${t('storage_d')}</div>`;
}
function renderTop() {
  const d = D(), x = X();
  $('#top').innerHTML = `
    <div><h1>${t(UI.route)}</h1><div class="sub">${t('sub_' + UI.route)}</div></div>
    <div class="grow"></div>
    <div class="tb-group"><label for="selWin">${t('semester')}</label>
      <select id="selWin" class="input sm" data-chg="win" title="${t('semester')}">${d.windows.map(w => `<option value="${esc(w.id)}" ${w.id === x.win.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></div>
    ${Object.keys(DB.scenarios).length > 1 ? `<div class="tb-group"><button class="btn sm ghost sc-chip" data-act="go" data-v="reports" title="${esc(t('scenarios'))}"><span class="muted">${t('scenario_chip')}</span><b>${esc(SC().name)}</b></button></div>` : ''}
    <div class="tb-group">
      <button class="btn sm" data-act="sheet.pull" title="${esc(t('sheet_pull_t'))}" ${PULLING ? 'disabled' : ''}>${IC.refresh}<span>${PULLING ? t('pull_busy') : t('sheet_pull')}</span></button><input type="file" id="xlsxIn" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
      <button class="btn sm search-btn" data-act="search" title="${t('search')} (Ctrl+K)">${IC.search}<span>${t('search')}</span><kbd>Ctrl K</kbd></button>
      <button class="btn sm primary" data-act="smart" data-v="${UI.route === 'assign' ? 'term' : 'window'}">${IC.bolt}${t('smart_assign')}</button>
    </div>
    <div class="tb-group">
      <button class="btn sm icon ghost" data-act="undo" title="${t('undo')} (Ctrl+Z)" aria-label="${t('undo')}" ${UNDO.length ? '' : 'disabled'}>${IC.undo}</button>
      <button class="btn sm icon ghost" data-act="redo" title="${t('redo')}" aria-label="${t('redo')}" ${REDO.length ? '' : 'disabled'}>${IC.redo}</button>
      <button class="btn sm" data-act="lang" title="Language">${AR() ? 'EN' : 'ع'}</button>
      <button class="btn sm icon ghost" data-act="theme" title="${t('theme')}" aria-label="${t('theme')}">${UI.theme === 'dark' ? IC.moon : UI.theme === 'light' ? IC.sun : IC.contrast}</button>
      <button class="btn sm icon ${UI.route === 'prefs' ? 'primary' : ''}" data-act="go" data-v="prefs" title="${t('prefs')}" aria-label="${t('prefs')}">${IC.prefs}</button>
    </div>`;
}
function applyTheme() {
  const r = document.documentElement;
  if (UI.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', UI.theme);
  r.lang = AR() ? 'ar' : 'en';
  r.dir = AR() ? 'rtl' : 'ltr';
}
function render() {
  applyTheme();
  const keep = {};
  $$('[data-keep]').forEach(el => { keep[el.dataset.keep] = [el.scrollLeft, el.scrollTop]; });
  $('#brandName').textContent = t('appName');
  $('#brandSub').textContent = t('appSub');
  const sk = $('.skip'); if (sk) sk.textContent = t('skip');
  renderNav(); renderTop(); renderFoot();
  const v = VIEWS[UI.route] || VIEWS.dashboard;
  $('#view').innerHTML = v();
  $$('[data-keep]').forEach(el => { const k = keep[el.dataset.keep]; if (k) { el.scrollLeft = k[0]; el.scrollTop = k[1]; } else if (el.dataset.scrollToday) scrollToToday(el); });
  if (UI.drawer) renderDrawer();
  document.title = `${t(UI.route)} · ${t('appName')}`;
}
function scrollToToday(el) {
  const c = el.querySelector('.wk-today');
  if (c) el.scrollLeft += (c.getBoundingClientRect().left - el.getBoundingClientRect().left) - el.clientWidth / 3;
}

/* ============================================================ 7. view helpers */
const pillStatus = s => `<span class="pill ${s === 'active' ? 'ok' : s === 'vacancy' ? 'warn' : 'mute'}">${t('st_' + s)}</span>`;
const pillBatch = s => `<span class="pill ${s === 'active' ? 'ok' : s === 'planned' ? 'info' : 'mute'}">${t('bs_' + s)}</span>`;
const deptTag = id => `<span class="dept dept-${esc(id)}"><i></i>${esc(deptName(id))}</span>`;
function ubar(val, max, opts = {}) {
  const u = max ? val / max : 0;
  const cls = u > 1.0001 ? 'bad' : u >= 0.95 ? 'warn' : '';
  return `<div class="ubar" ${opts.tip ? `data-tip="${esc(opts.tip)}"` : ''}><div class="track"><div class="fill ${cls}" style="width:${Math.min(100, u * 100)}%"></div></div><span class="val">${fmtN(val)}/${fmtN(max)}</span></div>`;
}
function hoursChips(c, f = 1) {
  return [['L', c.lec], ['LB', c.lab], ['W', c.ws], ['T', c.tut]].filter(([, v]) => num(v) > 0)
    .map(([k, v]) => `<span class="chip k-${k}" title="${t('k_' + k)}">${fmtN(num(v) * f)}${k}</span>`).join('');
}
const opt = (v, label, sel) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(label)}</option>`;
const seg = (act, cur, items) => `<div class="seg" role="group">${items.map(([v, l]) => `<button type="button" class="${String(cur) === String(v) ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${String(cur) === String(v)}">${esc(l)}</button>`).join('')}</div>`;
const termLabel = (b, s) => `${b.name} · ${t('semN', { n: s })}`;

/* ---------- timeline grid (shared by dashboard and timeline view) */
function timelineGrid(x, o) {
  const cw = o.cw || 22;
  const idx = o.range === 'all' ? x.weeks.map((_, i) => i) : x.winIdx;
  const first = idx[0], last = idx[idx.length - 1];
  const cells = (fn) => idx.map(i => fn(i)).join('');
  const cls = i => `${x.isBreak[i] ? ' wk-break' : ''}${i === x.todayIdx ? ' wk-today' : ''}${o.range === 'all' && !x.inWin[i] ? ' win-out' : ''}`;
  // months
  const months = [];
  idx.forEach(i => { const m = x.weeks[i].slice(0, 7); if (!months.length || months[months.length - 1].m !== m) months.push({ m, n: 1, s: x.weeks[i] }); else months[months.length - 1].n++; });
  let h = `<div class="tl" style="--cw:${cw}px">`;
  h += `<div class="tl-head"><div class="tl-row"><div class="tl-lab"></div><div class="tl-month">${months.map(m => `<div style="width:${m.n * cw}px">${m.n * cw > 40 ? esc(fmtD(m.s, 'month')) : ''}</div>`).join('')}</div></div>`;
  h += `<div class="tl-row"><div class="tl-lab">${t('wk')}</div><div class="tl-cells">${cells(i => `<div class="tl-c${cls(i)}" data-tip="${esc(x.weekLabel(i) + (x.isBreak[i] ? ' · ' + t('lg_break') : ''))}">${+x.weeks[i].slice(8)}</div>`)}</div></div></div>`;

  if (o.sections.includes('batches')) {
    h += `<div class="tl-row tl-sec"><div class="tl-lab">${t('tl_batches')}</div><div class="tl-cells">${cells(i => `<div class="tl-c${cls(i)}"></div>`)}</div></div>`;
    const clashSet = new Set();
    x.overlaps.forEach(ov => { clashSet.add(ov.b1.id + '|' + ov.sem); clashSet.add(ov.b2.id + '|' + ov.sem); });
    for (const b of x.d.batches.filter(b => b.status !== 'graduated')) {
      let bars = '';
      Object.entries(b.terms).forEach(([s, tm]) => {
        if (!isDate(tm.start) || !isDate(tm.end)) return;
        const a = Math.max(first, x.wIndex(tm.start)), z = Math.min(last, x.wIndex(tm.end));
        if (z < first || a > last || z < a) return;
        const left = (a - first) * cw, w = (z - a + 1) * cw - 2;
        const k = termKey(b.id, +s);
        bars += `<div class="tl-bar s${Math.min(4, +s)} ${b.status === 'planned' ? 'planned' : ''} ${clashSet.has(k) ? 'clash' : ''}" style="inset-inline-start:${left}px;width:${w}px" data-act="term" data-v="${k}"
          data-tip="${esc(`${termLabel(b, s)} · ${fmtR(tm.start, tm.end)} · ${b.trainees} ${t('trainees')}`)}">${w > 44 ? `${t('sN', { n: s })}${w > 130 ? ' · ' + esc(fmtD(tm.start)) + ' – ' + esc(fmtD(tm.end)) : ''}` : ''}</div>`;
      });
      x.overlaps.filter(ov => ov.b1.id === b.id || ov.b2.id === b.id).forEach(ov => {
        const a = Math.max(first, ov.fromI), z = Math.min(last, ov.toI);
        if (z >= a) bars += `<div class="tl-overlap" style="inset-inline-start:${(a - first) * cw}px;width:${(z - a + 1) * cw}px"></div>`;
      });
      h += `<div class="tl-row"><div class="tl-lab"><span class="led ${b.status === 'active' ? 'ok' : 'warn'}"></span><b class="name">${esc(b.name)}</b><span class="muted num">${b.trainees}</span></div>
        <div class="tl-cells tl-track" style="width:${idx.length * cw}px">${cells(i => `<div class="tl-c${cls(i)}"></div>`)}${bars}</div></div>`;
    }
  }
  if (o.sections.includes('depts')) {
    h += `<div class="tl-row tl-sec"><div class="tl-lab">${t('tl_depts')}</div><div class="tl-cells">${cells(i => `<div class="tl-c${cls(i)}"></div>`)}</div></div>`;
    for (const dp of x.d.departments) {
      const cap = x.deptCap[dp.id];
      h += `<div class="tl-row"><div class="tl-lab">${deptTag(dp.id)}<span class="muted num">${fmtN(cap)}${t('h')}</span></div><div class="tl-cells">${cells(i => {
        const dem = x.deptDemand[dp.id][i] + x.deptUnf[dp.id][i];
        const u = cap ? dem / cap : (dem ? 2 : 0);
        return `<div class="tl-c hm l${x.isBreak[i] ? 0 : level(u)}${cls(i)}" data-dp="${dp.id}|${i}">${dem && !x.isBreak[i] ? Math.round(u * 100) : ''}</div>`;
      })}</div></div>`;
    }
  }
  if (o.sections.includes('rooms')) {
    h += `<div class="tl-row tl-sec"><div class="tl-lab">${t('tl_rooms')}</div><div class="tl-cells">${cells(i => `<div class="tl-c${cls(i)}"></div>`)}</div></div>`;
    for (const r of x.roomRows) {
      h += `<div class="tl-row"><div class="tl-lab">${t('rtp_' + r.ty)}<span class="muted num">${r.sup.n}</span></div><div class="tl-cells">${cells(i => {
        const u = r.sup.periods ? r.dem[i] / r.sup.periods : 0;
        return `<div class="tl-c hm l${x.isBreak[i] ? 0 : level(u)}${cls(i)}" data-tip="${esc(`${t('rtp_' + r.ty)} · ${x.weekLabel(i)} · ${fmtN(r.dem[i])}/${r.sup.periods} ${t('periods')}`)}">${r.dem[i] && !x.isBreak[i] ? Math.round(u * 100) : ''}</div>`;
      })}</div></div>`;
    }
  }
  if (o.sections.includes('trainers')) {
    let list = x.d.trainers.filter(tr => (o.dept === 'all' || tr.dept === o.dept));
    if (o.activeOnly) list = list.filter(tr => tr.status === 'active' || idx.some(i => x.load.get(tr.id)[i] > 0));
    const sorter = o.sort === 'peak' ? (a, b) => x.tstats.get(b.id).peak - x.tstats.get(a.id).peak : (a, b) => a.name.localeCompare(b.name);
    for (const dp of x.d.departments) {
      const grp = list.filter(tr => tr.dept === dp.id).sort(sorter);
      if (!grp.length) continue;
      h += `<div class="tl-row tl-sec"><div class="tl-lab">${t('tl_trainers')} · ${esc(deptName(dp.id))}</div><div class="tl-cells">${cells(i => `<div class="tl-c${cls(i)}"></div>`)}</div></div>`;
      for (const tr of grp) {
        const Lw = x.load.get(tr.id), s = x.tstats.get(tr.id);
        h += `<div class="tl-row"><div class="tl-lab click" data-act="trainer" data-v="${esc(tr.id)}"><span class="led ${s.over ? 'bad' : tr.status === 'active' ? 'ok' : 'warn'}"></span><span class="name">${esc(tr.name)}</span><span class="muted num">${tr.maxLoad}</span></div>
          <div class="tl-cells">${cells(i => `<div class="tl-c hm l${x.isBreak[i] ? 0 : level(Lw[i] / (tr.maxLoad || 25))}${cls(i)}" data-hm="${esc(tr.id)}|${i}">${Lw[i] && !x.isBreak[i] ? Math.round(Lw[i]) : ''}</div>`)}</div></div>`;
      }
    }
  }
  return h + '</div>';
}
const legend = () => `<div class="legend">${[0, 1, 2, 3, 4, 5, 6].map(l => `<span><i class="hm l${l}" style="display:inline-block"></i>${t('lg_' + l)}</span>`).join('')}
  <span><i class="wk-break" style="display:inline-block"></i>${t('lg_break')}</span><span><i style="background:rgba(242,169,0,.3);box-shadow:inset 0 0 0 1.5px var(--signal)"></i>${t('lg_overlap')}</span><span class="muted">${t('lg_hours')}</span></div>`;

/* ---------- dept demand chart */
function deptChart(x, r) {
  const idx = x.winIdx;
  const dm = x.deptDemand[r.dp.id], uf = x.deptUnf[r.dp.id];
  let mx = r.cap;
  idx.forEach(i => { mx = Math.max(mx, dm[i] + uf[i]); });
  mx = mx * 1.08 || 1;
  const bars = idx.map(i => {
    const a = dm[i], u = uf[i];
    const over = a + u > r.cap + 1e-9;
    return `<div class="b stackb ${x.isBreak[i] ? 'out' : ''} ${i === x.todayIdx ? 'today' : ''}" style="height:${((a + u) / mx) * 100}%;background:none"
      data-tip="${esc(`${x.weekLabel(i)}\n${t('tip_dept')}: ${fmtN(a)} ${t('h')}\n${t('tip_unf')}: ${fmtN(u)} ${t('h')}\n${t('tip_cap')}: ${fmtN(r.cap)} ${t('h')}`)}">
      <div class="b ${over ? 'over' : ''}" style="height:${a + u ? (a / (a + u)) * 100 : 0}%"></div><div class="b unf" style="height:${a + u ? (u / (a + u)) * 100 : 0}%"></div></div>`;
  }).join('');
  return `<div class="dept-chart"><h3>${deptTag(r.dp.id)}<span class="muted num" style="font-weight:500">${r.n} · ${fmtN(r.cap)} ${t('h')}</span>${r.fte ? `<span class="pill bad">+${r.fte} ${t('fte')}</span>` : r.overN ? `<span class="pill warn">${t('over_n', { n: r.overN })}</span>` : `<span class="pill ok">${pct(r.util)}</span>`}</h3>
    <div class="bars">${bars}<div class="cap" style="bottom:${(r.cap / mx) * 100}%"><span>${fmtN(r.cap)}</span></div></div>
    <div class="bar-axis"><span>${fmtD(x.weeks[idx[0]])}</span><span>${fmtD(x.weeks[idx[Math.floor(idx.length / 2)]])}</span><span>${fmtD(x.weeks[idx[idx.length - 1]])}</span></div></div>`;
}

function alertsList(list, limit = 999) {
  if (!list.length) return `<div class="empty">${t('alerts_none')}</div>`;
  return `<div class="alerts">${list.slice(0, limit).map(a => `<div class="alert ${a.sev}"><div class="sev"></div><div><div class="t">${esc(a.title)}</div><div class="m">${esc(a.msg)}</div></div>
    <div class="acts">${a.acts.map(([k, v, l]) => `<button class="btn sm" data-act="${k}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div></div>`).join('')}</div>`;
}

/* ============================================================ 8. views */
const VIEWS = {};

VIEWS.timeline = () => {
  const x = X(), o = UI.tl;
  const depts = [['all', t('all')], ...x.d.departments.map(dp => [dp.id, deptName(dp.id)])];
  return `<div class="stack">
  <section class="panel">
    <div class="panel-h">
      ${seg('tl.dept', o.dept, depts)}
      ${seg('tl.range', o.range, [['win', t('range_win')], ['all', t('range_all')]])}
      ${seg('tl.sort', o.sort, [['name', t('sort_name')], ['peak', t('sort_peak')]])}
      ${seg('tl.zoom', o.zoom, [[16, 'S'], [22, 'M'], [30, 'L']])}
      <label class="row" style="gap:6px;font-size:12.5px"><input type="checkbox" data-chg="tl.active" ${o.activeOnly ? 'checked' : ''}> ${t('active_only')}</label>
    </div>
    <div class="panel-b">${legend()}</div>
    <div class="tl-wrap" data-keep="tl" ${o.range === 'all' ? 'data-scroll-today="1"' : ''}>${timelineGrid(x, { sections: ['batches', 'depts', 'rooms', 'trainers'], range: o.range, cw: +o.zoom, dept: o.dept, activeOnly: o.activeOnly, sort: o.sort })}</div>
  </section></div>`;
};

/* ---------- assignment board */
function termItems(x) {
  const items = [];
  for (const b of x.d.batches) {
    Object.entries(b.terms).forEach(([s, tm]) => {
      const sem = +s, key = termKey(b.id, sem);
      const offs = x.offs.filter(o => o.key === key);
      const inW = isDate(tm.start) && isDate(tm.end) && x.wIndex(tm.end) >= x.winIdx[0] && x.wIndex(tm.start) <= x.winIdx[x.winIdx.length - 1];
      if (!UI.allTerms && !inW && !offs.length) return;
      if (!UI.allTerms && !inW) return;
      const req = sum(offs.map(o => o.req)), asg = sum(offs.map(o => Math.min(o.asg, o.req)));
      const st = !offs.length ? 'bad' : offs.some(o => o.status === 'over') ? 'bad' : offs.some(o => o.missing) ? 'warn' : 'ok';
      items.push({ b, sem, key, tm, offs, req, asg, st });
    });
  }
  return items.sort((a, b) => (a.b.program.localeCompare(b.b.program)) || (a.tm.start || '').localeCompare(b.tm.start || '') || a.b.id.localeCompare(b.b.id));
}

function trainerOptions(x, off, cur, a, z, exclude) {
  const c = off.c;
  const rows = x.d.trainers.filter(tr => !exclude || tr.id === cur || !exclude.has(tr.id)).map(tr => ({ tr, pk: peakIn(x.load.get(tr.id), a, z, x.isBreak), pf: (c.preferred || []).includes(tr.id) }));
  const label = r => `${r.pf ? '★ ' : ''}${r.tr.name} — ${fmtN(r.pk)}/${r.tr.maxLoad} ${t('h')}${r.pk > r.tr.maxLoad ? ' ⚠' : ''}`;
  const grp = (title, list) => list.length ? `<optgroup label="${esc(title)}">${list.map(r => opt(r.tr.id, label(r), cur)).join('')}</optgroup>` : '';
  const act = rows.filter(r => r.tr.status === 'active');
  const q = act.filter(r => c.qualified.includes(r.tr.id)).sort((p, q2) => (q2.pf - p.pf) || p.pk / p.tr.maxLoad - q2.pk / q2.tr.maxLoad);
  const sameDept = act.filter(r => !c.qualified.includes(r.tr.id) && r.tr.dept === c.dept).sort((p, q2) => p.pk - q2.pk);
  const other = act.filter(r => !c.qualified.includes(r.tr.id) && r.tr.dept !== c.dept).sort((p, q2) => p.tr.name.localeCompare(q2.tr.name));
  const off2 = rows.filter(r => r.tr.status !== 'active');
  return grp(t('og_qualified'), q) + grp(t('og_dept'), sameDept) + grp(t('og_other'), other) + grp(t('og_off'), off2);
}

function offerCard(x, off) {
  const o = off.o, c = off.c;
  const a = off.r ? off.r.a : 0, z = off.r ? off.r.z : -1;
  const f = c.contact ? o.contact / c.contact : 1;
  const led = off.status === 'ok' ? 'ok' : off.status === 'missing' ? 'warn' : 'bad';
  const splits = o.splits.map((s, i) => {
    const tr = x.T.get(s.trainer);
    const pk = peakIn(x.load.get(s.trainer) || [], a, z, x.isBreak);
    const q = c.qualified.includes(s.trainer);
    return `<div class="split ${s.locked ? 'locked' : ''}">
      <select class="input sm" data-chg="sp.trainer" data-id="${o.id}" data-i="${i}" aria-label="${t('trainers')}">${tr ? '' : opt(s.trainer, s.trainer, s.trainer)}${trainerOptions(x, off, s.trainer, a, z)}</select>
      <div class="stepper"><button type="button" data-act="sp.step" data-id="${o.id}" data-i="${i}" data-v="-1" aria-label="-">−</button><input class="num" value="${s.sections}" data-chg="sp.sections" data-id="${o.id}" data-i="${i}" inputmode="numeric" aria-label="${t('sections')}"><button type="button" data-act="sp.step" data-id="${o.id}" data-i="${i}" data-v="1" aria-label="+">+</button></div>
      <div class="hrs"${mergeDed(o, s.sections, x.st) ? ` title="${esc(`${fmtN(s.sections * o.contact)} − ${fmtN(mergeDed(o, s.sections, x.st))} ${t('online')}`)}"` : ''}>${fmtN(netHrs(o, s.sections, x.st))}<small>${t('hpw')}</small></div>
      ${tr ? `<button type="button" class="tr-load" data-act="trainer" data-v="${esc(tr.id)}" title="${esc(t('tr_courses_tip'))}" aria-label="${esc(`${tr.name}: ${t('tr_courses_tip')}`)}"><span class="tr-name">${esc(tr.name)}</span>${ubar(pk, tr.maxLoad, { tip: t('load_in_term') })}</button>` : '<span></span>'}
      <div class="row" style="gap:6px">${q ? '' : `<span class="pill warn">${t('not_qualified')}</span>`}${tr && tr.status !== 'active' ? pillStatus(tr.status) : ''}
        <button class="btn sm icon ghost lockbtn ${s.locked ? 'on' : ''}" data-act="sp.lock" data-id="${o.id}" data-i="${i}" title="${s.locked ? t('unlock') : t('lock')}" aria-label="${s.locked ? t('unlock') : t('lock')}" aria-pressed="${!!s.locked}">${s.locked ? IC.lock : IC.unlock}</button>
        <button class="btn sm icon ghost" data-act="sp.del" data-id="${o.id}" data-i="${i}" title="${t('remove')}" aria-label="${t('remove')}">${IC.x}</button></div>
    </div>`;
  }).join('');
  const roomChips = (list, field) => list.map(r => `<span class="chip">${esc(r)}<button data-act="room.rm" data-id="${o.id}" data-f="${field}" data-v="${esc(r)}" aria-label="${t('remove')}">×</button></span>`).join('');
  return `<article class="offer st-${off.status}">
    <div class="offer-h">
      <span class="led ${led}"></span>
      <div style="min-width:0"><div class="row" style="gap:8px"><span class="code">${esc(c.code)}</span><span class="title">${esc(c.name)}</span>${deptTag(c.dept)}</div><div class="chips" style="margin-top:5px">${hoursChips(c, f)}</div></div>
      <div class="facts">
        <label>${t('contact')} <input class="input sm num" value="${o.contact}" data-chg="o.contact" data-id="${o.id}" inputmode="decimal"></label>
        ${off.status === 'ok' ? sevPill('ok', t('st_complete')) : off.status === 'missing' ? sevPill('warn', t('st_missing_n', { n: off.missing })) : sevPill('bad', t('st_extra_n', { n: off.extra }))}
        <label>${t('sections')} <b class="num" style="font-size:14px">${off.asg}/${off.req}</b>
          <input class="input sm num" style="width:52px" value="${o.required ?? ''}" placeholder="${t('required_auto')}" data-chg="o.required" data-id="${o.id}" title="${t('sections')}"></label>
        <label>${t('online')} <input class="input sm num" style="width:46px" value="${o.online}" data-chg="o.online" data-id="${o.id}" inputmode="numeric"></label>
        <button class="btn sm icon" data-act="auto.one" data-id="${o.id}" title="${t('auto_one')}" aria-label="${t('auto_one')}" ${off.missing ? '' : 'disabled'}>${IC.wand}</button>
        <button class="btn sm icon ghost danger" data-act="o.del" data-id="${o.id}" title="${t('del')}" aria-label="${t('del')}">${IC.trash}</button>
      </div>
    </div>
    <div class="offer-b">${splits}
      <div class="offer-f">
        <div class="roomline"><span>${t('ideal_rooms')}</span>${roomChips(o.rooms, 'rooms')}<span>· ${t('backup_rooms')}</span>${roomChips(o.backup, 'backup')}
          <button class="btn sm ghost" data-act="rooms.edit" data-id="${o.id}">${IC.edit}${t('edit_rooms')}</button></div>
        <button class="btn sm" data-act="sp.add" data-id="${o.id}">${IC.plus}${t('add_trainer')}</button>
      </div>
    </div></article>`;
}

VIEWS.assign = () => {
  const x = X();
  const items = termItems(x);
  if (!items.find(i => i.key === UI.selTerm)) UI.selTerm = (items.find(i => i.st !== 'ok') || items[0] || {}).key || null;
  let prog = '';
  const list = items.map(it => {
    const head = it.b.program !== prog ? `<div class="term-group">${esc(progName(it.b.program))}</div>` : '';
    prog = it.b.program;
    const p = it.req ? (it.asg / it.req) * 100 : 0;
    return head + `<button class="term-item ${it.key === UI.selTerm ? 'on' : ''}" data-act="term" data-v="${it.key}">
      <span class="led ${it.st}"></span><b>${esc(termLabel(it.b, it.sem))}</b><span class="num muted">${it.asg}/${it.req}</span>
      <span class="d">${isDate(it.tm.start) ? fmtR(it.tm.start, it.tm.end) : '—'}</span>
      <span class="prog"><i class="${p < 100 ? 'part' : ''}" style="width:${p}%"></i></span></button>`;
  }).join('');
  const side = `<aside class="stack" style="gap:8px">
    <div class="row between"><span class="eyebrow">${t('terms_in_win')}</span><label class="row" style="gap:5px;font-size:12px"><input type="checkbox" data-chg="allTerms" ${UI.allTerms ? 'checked' : ''}>${t('show_all_terms')}</label></div>
    <div class="term-list">${list || `<div class="empty">—</div>`}</div></aside>`;
  if (!UI.selTerm) return `<div class="grid g-assign">${side}<div class="panel empty">${t('no_offerings')}</div></div>`;

  const { b: bid, s: sem } = parseKey(UI.selTerm);
  const b = x.B.get(bid), tm = b.terms[sem] || {};
  const offs = x.offs.filter(o => o.key === UI.selTerm).sort((p, q) => p.c.code.localeCompare(q.c.code));
  const missingPlan = x.d.courses.filter(c => c.program === b.program && c.sem === sem && !offs.some(o => o.c.code === c.code)).length;
  const secs = secOf(b, x.st);
  const perSec = sum(offs.map(o => o.o.contact));
  const weekly = sum(offs.map(o => o.req * o.o.contact));
  const asgH = sum(offs.map(o => o.asg * o.o.contact));
  const ovs = x.overlaps.filter(ov => (ov.b1.id === bid || ov.b2.id === bid) && ov.sem === sem);
  const sources = termItems({ ...x, winIdx: [0, x.W - 1] }).length ? null : null;
  const srcOpts = [];
  x.d.batches.forEach(bb => Object.keys(bb.terms).forEach(s => {
    if (bb.program === b.program && +s === sem && bb.id !== bid && x.d.offerings.some(o => o.batch === bb.id && o.sem === +s)) srcOpts.push([termKey(bb.id, +s), termLabel(bb, s)]);
  }));
  void sources;
  const banners = [
    ...ovs.map(ov => { const other = ov.b1.id === bid ? ov.b2 : ov.b1; return `<div class="banner">${IC.alert}<div>${t('overlap_banner', { o: esc(termLabel(other, sem)), from: fmtD(ov.from), to: fmtD(ov.to, 'long'), n: ov.weeks })}</div><button class="btn sm" data-act="go" data-v="timeline">${t('go_timeline')}</button></div>`; }),
    !isDate(tm.start) ? `<div class="banner bad">${IC.alert}<div>${t('no_dates')}</div><button class="btn sm" data-act="go" data-v="batches">${t('go_batches')}</button></div>` : '',
  ].join('');
  return `<div class="grid g-assign">${side}
  <div class="stack" style="gap:14px">
    <section class="panel"><div class="panel-b stack" style="gap:12px">
      <div class="term-head">
        <div><div class="eyebrow">${esc(progName(b.program))} · ${pillBatch(b.status)}</div><h2>${esc(termLabel(b, sem))}</h2></div>
        <div class="meta"><span>${IC.calendar.replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px"')} <b>${isDate(tm.start) ? fmtR(tm.start, tm.end) : '—'}</b></span>
          <span>${t('trainees')} <b>${b.trainees}</b></span><span>${t('sections')} <b>${secs}</b></span>
          <span>${t('contact')} <b>${fmtN(perSec)}</b> ${t('per_section')}</span><span>${t('total_weekly')} <b>${fmtN(asgH)}/${fmtN(weekly)}</b> ${t('h')}</span></div>
      </div>
      <div class="row">
        <button class="btn primary" data-act="smart" data-v="term">${IC.bolt}${t('smart_term')}</button>
        ${srcOpts.length ? `<button class="btn" data-act="copy.from">${IC.copy}${t('copy_from')}</button>` : ''}
        ${missingPlan ? `<button class="btn" data-act="gen.plan">${IC.plan}${t('gen_plan_n', { n: missingPlan })}</button>` : ''}
        <button class="btn" data-act="o.add">${IC.plus}${t('add_course')}</button>
        <div class="grow"></div>
        <button class="btn ghost" data-act="tsv.term">${IC.copy}${t('copy_tsv')}</button>
      </div>
      ${banners}
    </div></section>
    ${offs.length ? offs.map(o => offerCard(x, o)).join('') : `<div class="panel empty">${t('no_offerings')}<div style="margin-top:10px"><button class="btn primary" data-act="gen.plan">${t('gen_plan')}</button></div></div>`}
  </div></div>`;
};

/* ---------- trainers */
VIEWS.trainers = () => {
  const x = X(), f = UI.tr;
  let list = x.d.trainers.filter(tr => (f.dept === 'all' || tr.dept === f.dept) && (f.status === 'all' || tr.status === f.status));
  const q = (f.q || '').toLowerCase().trim();
  if (q) list = list.filter(tr => (tr.name + ' ' + tr.id + ' ' + (tr.major || '') + ' ' + (tr.tasks || '')).toLowerCase().includes(q));
  const S = id => x.tstats.get(id);
  list.sort(f.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : f.sort === 'dept' ? (a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name) : (a, b) => S(b.id).util - S(a.id).util);
  const depts = [['all', t('all')], ...x.d.departments.map(dp => [dp.id, deptName(dp.id)])];
  return `<section class="panel">
    <div class="panel-h">
      <div class="search"><span>${IC.search}</span><input id="trQ" class="input" placeholder="${t('search')}" value="${esc(f.q)}" data-inp="tr.q" aria-label="${t('search')}"></div>
      ${seg('tr.dept', f.dept, depts)}
      <select class="input" data-chg="tr.status" aria-label="${t('status')}">${opt('all', t('all_status'), f.status)}${['active', 'vacancy', 'inactive'].map(s => opt(s, t('st_' + s), f.status)).join('')}</select>
      <select class="input" data-chg="tr.sort" aria-label="sort">${opt('peak', t('sort_peak'), f.sort)}${opt('name', t('sort_name'), f.sort)}${opt('dept', t('dept'), f.sort)}</select>
      <div class="grow"></div>
      <button class="btn ghost" data-act="tsv.manpower">${IC.copy}${t('copy_tsv')}</button>
      <button class="btn primary" data-act="trainer.new">${IC.plus}${t('new_trainer')}</button>
    </div>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>${t('name')}</th><th>${t('dept')}</th><th>${t('status')}</th><th class="n">${t('max_load')}</th><th>${t('peak')} · ${esc(x.win.name)}</th><th class="n">${t('avg')}</th><th class="n">${t('courses')}</th><th class="n">${t('sections')}</th><th></th></tr></thead>
      <tbody>${list.map(tr => {
        const s = S(tr.id);
        return `<tr class="click ${tr.status === 'inactive' ? 'dim' : ''}" data-act="trainer" data-v="${esc(tr.id)}">
          <td><div class="name">${esc(tr.name)}</div><div class="sub mono">${esc(tr.email || tr.id)}</div></td>
          <td>${deptTag(tr.dept)}</td><td>${pillStatus(tr.status)}</td><td class="n"><b>${tr.maxLoad}</b>${tr.maxLoad < x.st.maxLoad ? `<div><span class="pill info">${t('reduced')}</span></div>` : ''}${tr.noAuto ? `<div><span class="pill mute">${t('manual_only')}</span></div>` : ''}</td>
          <td>${ubar(s.peak, tr.maxLoad)}${s.pi >= 0 && s.peak ? `<div class="sub">${t('peak_week')} ${fmtD(x.weeks[s.pi])}</div>` : ''}</td>
          <td class="n">${fmtN(s.avg)}</td><td class="n">${s.courses}</td><td class="n">${s.sections}</td>
          <td><button class="btn sm icon ghost" data-act="trainer.edit" data-v="${esc(tr.id)}" title="${t('edit')}" aria-label="${t('edit')}">${IC.edit}</button></td></tr>`;
      }).join('') || `<tr><td colspan="9" class="empty">—</td></tr>`}</tbody></table></div></section>`;
};

function renderDrawer() {
  const dr = UI.drawer;
  const host = $('#drawerHost');
  if (!dr) { host.innerHTML = ''; return; }
  const x = X();
  const tr = x.T.get(dr.id);
  if (!tr) { UI.drawer = null; host.innerHTML = ''; return; }
  const s = x.tstats.get(tr.id), Lw = x.load.get(tr.id);
  let mx = tr.maxLoad;
  for (let i = 0; i < x.W; i++) mx = Math.max(mx, Lw[i]);
  mx *= 1.1;
  const quals = x.d.courses.filter(c => c.qualified.includes(tr.id));
  host.innerHTML = `<div class="drawer-scrim" data-act="drawer.close"></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(tr.name)}">
    <div class="modal-h"><div style="flex:1"><div class="eyebrow">${deptTag(tr.dept)} · ${pillStatus(tr.status)}</div><h2 style="font-size:20px;margin-top:4px">${esc(tr.name)}</h2></div>
      <button class="btn sm" data-act="tt.trainer" data-v="${esc(tr.id)}">${IC.timetable}${t('trainer_tt')}</button>
      <button class="btn sm" data-act="trainer.edit" data-v="${esc(tr.id)}">${IC.edit}${t('edit')}</button>
      <button class="btn sm icon ghost" data-act="drawer.close" aria-label="${t('close')}">${IC.x}</button></div>
    <div class="modal-b stack" style="gap:16px">
      <div class="statgrid">
        <div class="stat"><div class="v ${s.over ? '' : ''}" style="${s.over ? 'color:var(--bad)' : ''}">${fmtN(s.peak)}<small class="muted">/${tr.maxLoad}</small></div><div class="l">${t('peak')} · ${esc(x.win.name)}</div></div>
        <div class="stat"><div class="v">${fmtN(s.avg)}</div><div class="l">${t('avg')} ${t('hpw')}</div></div>
        <div class="stat"><div class="v">${s.courses} · ${s.sections}</div><div class="l">${t('courses')} · ${t('sections')}</div></div>
      </div>
      <div><div class="eyebrow" style="margin-bottom:8px">${t('weekly_load')}</div>
        <div class="spark">${x.weeks.map((w, i) => `<i class="${Lw[i] > tr.maxLoad * x.tol + 1e-9 ? 'over' : ''} ${x.inWin[i] ? '' : 'out'}" style="height:${(Lw[i] / mx) * 100}%" data-tip="${esc(`${x.weekLabel(i)} · ${fmtN(Lw[i])}/${tr.maxLoad}`)}"></i>`).join('')}<div class="cap" style="bottom:${(tr.maxLoad / mx) * 100}%"></div></div>
        <div class="bar-axis"><span>${fmtD(x.weeks[0])}</span><span>${fmtD(x.weeks[x.W - 1])}</span></div></div>
      <div><div class="eyebrow" style="margin-bottom:6px">${t('assignments_in_win')}</div>
        ${s.items.length ? `<table class="tbl"><thead><tr><th>${t('term')}</th><th>${t('code')}</th><th class="n">${t('sections')}</th><th class="n">${t('hpw')}</th><th>${t('start')} – ${t('end')}</th></tr></thead><tbody>
        ${s.items.map(it => `<tr class="click" data-act="term" data-v="${it.x.key}"><td>${esc(termLabel(it.x.b, it.x.o.sem))}</td><td><span class="mono">${esc(it.x.c.code)}</span><div class="sub">${esc(it.x.c.name)}</div></td><td class="n">${it.s.sections}</td><td class="n">${fmtN(it.hrs)}${it.ded ? ` <small class="muted" title="${esc(t('online_merge'))}">(−${fmtN(it.ded)} ${t('online')})</small>` : ''}</td><td class="sub">${it.x.term ? fmtR(it.x.term.start, it.x.term.end) : '—'}</td></tr>`).join('')}
        <tr class="group"><td colspan="2">${t('total')} · ${s.courses} ${t('courses')}</td><td class="n">${s.sections}</td><td class="n">${fmtN(sum(s.items.map(it => it.hrs)))}</td><td class="sub">${t('peak')}: ${fmtN(s.peak)}/${tr.maxLoad}</td></tr></tbody></table>` : `<div class="muted">${t('no_teaching')}</div>`}</div>
      <div><div class="row between" style="margin-bottom:6px"><span class="eyebrow">${t('qualifications')} · ${quals.length}</span><button class="btn sm" data-act="quals.edit" data-v="${esc(tr.id)}">${IC.edit}${t('edit_quals')}</button></div>
        <div class="chips">${quals.map(c => `<span class="chip ${(c.preferred || []).includes(tr.id) ? 'pref' : ''}" title="${esc(c.name)}">${(c.preferred || []).includes(tr.id) ? '★ ' : ''}${esc(c.code)}</span>`).join('') || '<span class="muted">—</span>'}</div></div>
      <dl class="kv"><dt>${t('email')}</dt><dd class="mono">${esc(tr.email || '—')}</dd><dt>${t('major')}</dt><dd>${esc(tr.major || '—')}</dd><dt>${t('tasks')}</dt><dd>${esc(tr.tasks || '—')}</dd><dt>${t('notes')}</dt><dd>${esc(tr.notes || '—')}</dd></dl>
    </div></aside>`;
}

/* ---------- batches */
function phase(b, today) {
  const sems = Object.keys(b.terms).map(Number).sort((a, c) => a - c);
  for (const s of sems) {
    const tm = b.terms[s];
    if (isDate(tm.start) && today >= tm.start && today <= tm.end) return t('phase_in', { s: t('semN', { n: s }), w: Math.floor((P(today) - P(tm.start)) / (7 * DAY)) + 1, t: weeksBetween(tm.start, tm.end) });
  }
  const first = b.terms[sems[0]];
  if (first && isDate(first.start) && today < first.start) return t('phase_before', { d: fmtD(first.start, 'long') });
  const nxt = sems.find(s => isDate(b.terms[s].start) && b.terms[s].start > today);
  return nxt ? t('phase_break', { s: t('semN', { n: nxt }) + ' · ' + fmtD(b.terms[nxt].start) }) : t('phase_after');
}
VIEWS.batches = () => {
  const x = X();
  const cards = x.d.batches.map(b => {
    const prog = x.d.programs.find(p => p.id === b.program) || { semesters: 4 };
    const sems = Array.from({ length: Math.max(prog.semesters, ...Object.keys(b.terms).map(Number), 1) }, (_, i) => i + 1);
    const nowSem = sems.find(s => b.terms[s] && isDate(b.terms[s].start) && x.today >= b.terms[s].start && x.today <= b.terms[s].end);
    const rows = sems.map(s => {
      const tm = b.terms[s] || {};
      const offs = x.offs.filter(o => o.key === termKey(b.id, s));
      const st = !offs.length ? '' : offs.some(o => o.status !== 'ok') ? 'warn' : 'ok';
      return `<tr><td><b>${t('sN', { n: s })}</b></td>
        <td><input type="date" class="input sm" dir="ltr" value="${tm.start || ''}" data-chg="term.date" data-b="${b.id}" data-s="${s}" data-f="start" aria-label="${t('start')}"></td>
        <td><input type="date" class="input sm" dir="ltr" value="${tm.end || ''}" data-chg="term.date" data-b="${b.id}" data-s="${s}" data-f="end" aria-label="${t('end')}"></td>
        <td class="n">${isDate(tm.start) && isDate(tm.end) ? weeksBetween(tm.start, tm.end) : '—'}</td>
        <td>${offs.length ? `<span class="led ${st}"></span> <span class="sub">${t('courses_n', { n: offs.length })}</span>` : ''}</td>
        <td><button class="btn sm ghost" data-act="term" data-v="${termKey(b.id, s)}">${t('open_assign')}</button></td></tr>`;
    }).join('');
    return `<section class="panel bcard">
      <div class="panel-h"><h2>${esc(b.name)}</h2>${pillBatch(b.status)}<span class="pill brand">${esc(progName(b.program))}</span><span class="pill mute">${esc(b.location)}</span><div class="grow"></div>
        <button class="btn sm icon ghost" data-act="batch.edit" data-v="${b.id}" title="${t('edit')}" aria-label="${t('edit')}">${IC.edit}</button>
        <button class="btn sm icon ghost danger" data-act="batch.del" data-v="${b.id}" title="${t('del')}" aria-label="${t('del')}">${IC.trash}</button></div>
      <div class="panel-b stack" style="gap:12px">
        <div class="row" style="gap:18px">
          <span>${t('trainees')} <b class="num">${b.trainees}</b></span><span>${t('sections')} <b class="num">${secOf(b, x.st)}</b>${b.sections != null ? ` <span class="sub">(${t('edit')})</span>` : ''}</span>
          <span class="muted">${esc(phase(b, x.today))}</span></div>
        <div class="semtrack">${sems.map(s => `<span class="${s === nowSem ? 'now' : b.terms[s] && b.terms[s].end < x.today ? 'done' : ''}" title="${t('semN', { n: s })}"></span>`).join('')}</div>
        <div class="tbl-wrap"><table class="tbl terms-t"><thead><tr><th>${t('term')}</th><th>${t('start')}</th><th>${t('end')}</th><th class="n">${t('weeks')}</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="row"><button class="btn sm" data-act="batch.regen" data-v="${b.id}">${IC.refresh}${t('regen_dates')}</button></div>
      </div></section>`;
  }).join('');
  return `<div class="stack"><div class="row"><button class="btn primary" data-act="batch.new">${IC.plus}${t('new_batch')}</button><span class="muted">${t('regen_hint', { w: x.st.termWeeks, g: x.st.gapWeeks })}</span></div>
    <div class="batches">${cards}</div></div>`;
};

/* ---------- study plan */
VIEWS.plan = () => {
  const x = X(), d = x.d;
  const prog = d.programs.find(p => p.id === UI.planProg) || d.programs[0];
  if (!prog) return `<div class="panel empty"><button class="btn primary" data-act="prog.new">${t('new_program')}</button></div>`;
  UI.planProg = prog.id;
  const sems = Array.from({ length: Math.max(prog.semesters, ...d.courses.filter(c => c.program === prog.id).map(c => c.sem), 1) }, (_, i) => i + 1);
  const tables = sems.map(s => {
    const cs = d.courses.filter(c => c.program === prog.id && c.sem === s).sort((a, b) => a.code.localeCompare(b.code));
    const tot = k => fmtN(sum(cs.map(c => c[k])));
    return `<section class="panel"><div class="panel-h"><h2>${t('semN', { n: s })}</h2><span class="hint">${t('courses_n', { n: cs.length })} · ${tot('contact')} ${t('hpw')} · ${tot('credit')} ${t('credit')}</span></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('code')}</th><th>${t('course_name')}</th><th class="n">L</th><th class="n">Lab</th><th class="n">WS</th><th class="n">T</th><th class="n">${t('contact')}</th><th class="n">${t('credit')}</th><th>${t('prereq')}</th><th>${t('dept')}</th><th>${t('qualified')}</th><th>${t('pref_rooms')}</th><th></th></tr></thead>
      <tbody>${cs.map(c => `<tr><td class="mono"><b>${esc(c.code)}</b></td><td>${esc(c.name)}</td><td class="n">${fmtN(c.lec)}</td><td class="n">${fmtN(c.lab)}</td><td class="n">${fmtN(c.ws)}</td><td class="n">${fmtN(c.tut)}</td>
        <td class="n"><b>${fmtN(c.contact)}</b></td><td class="n">${fmtN(c.credit)}</td><td class="mono sub">${esc(c.prereq || '—')}</td><td>${deptTag(c.dept)}</td>
        <td><div class="chips">${c.qualified.slice().sort((p1, p2) => (c.preferred || []).includes(p2) - (c.preferred || []).includes(p1)).slice(0, 4).map(id => `<span class="chip ${(c.preferred || []).includes(id) ? 'pref' : ''}" style="font-family:var(--f-body)">${(c.preferred || []).includes(id) ? '★ ' : ''}${esc(tName(id))}</span>`).join('')}${c.qualified.length > 4 ? `<span class="chip">+${c.qualified.length - 4}</span>` : ''}${c.qualified.length ? '' : `<span class="pill bad">0</span>`}</div></td>
        <td><div class="chips">${c.rooms.map(r => `<span class="chip">${esc(r)}</span>`).join('')}</div></td>
        <td><div class="row" style="gap:2px;flex-wrap:nowrap"><button class="btn sm icon ghost" data-act="course.edit" data-v="${esc(c.code)}" aria-label="${t('edit')}">${IC.edit}</button><button class="btn sm icon ghost danger" data-act="course.del" data-v="${esc(c.code)}" aria-label="${t('del')}">${IC.trash}</button></div></td></tr>`).join('')}
        <tr class="group"><td colspan="2">${t('total')}</td><td class="n">${tot('lec')}</td><td class="n">${tot('lab')}</td><td class="n">${tot('ws')}</td><td class="n">${tot('tut')}</td><td class="n">${tot('contact')}</td><td class="n">${tot('credit')}</td><td colspan="5"></td></tr>
      </tbody></table></div></section>`;
  }).join('');
  return `<div class="stack"><div class="row">${seg('plan.prog', prog.id, d.programs.map(p => [p.id, `${p.id} · ${AR() ? p.nameAr : p.name}`]))}
    <button class="btn" data-act="prog.new">${IC.plus}${t('new_program')}</button><div class="grow"></div><button class="btn primary" data-act="course.new">${IC.plus}${t('new_course')}</button></div>${tables}</div>`;
};

/* ---------- rooms */
VIEWS.rooms = () => {
  const x = X(), d = x.d;
  const usedIn = id => x.offs.filter(o => o.inWin && (o.o.rooms.includes(id) || o.o.backup.includes(id))).length;
  const cards = x.roomRows.map(r => {
    const idx = x.winIdx;
    let mx = r.sup.periods;
    idx.forEach(i => { mx = Math.max(mx, r.dem[i]); });
    mx = mx * 1.08 || 1;
    return `<section class="panel"><div class="panel-h"><h2>${t('rtp_' + r.ty)}</h2><span class="pill ${r.util > 1 ? 'bad' : r.util > 0.9 ? 'warn' : 'ok'}">${t('peak_use')} ${pct(r.util)}</span></div>
      <div class="panel-b"><div class="row" style="gap:16px;font-size:12.5px"><span>${t('rooms_n', { n: r.sup.n })}</span><span>${t('seats')} <b class="num">${r.sup.seats}</b></span><span>${t('supply')} <b class="num">${r.sup.periods}</b> ${t('periods')}</span></div>
      <div class="bars" style="height:90px;margin-top:8px">${idx.map(i => `<div class="b ${r.dem[i] > r.sup.periods ? 'over' : ''} ${x.isBreak[i] ? 'out' : ''}" style="height:${(r.dem[i] / mx) * 100}%" data-tip="${esc(`${x.weekLabel(i)} · ${fmtN(r.dem[i])}/${r.sup.periods}`)}"></div>`).join('')}
      <div class="cap" style="bottom:${(r.sup.periods / mx) * 100}%"><span>${r.sup.periods}</span></div></div></div></section>`;
  }).join('');
  const feat = r => `<span class="feat">${['projector', 'pc', 'clock', 'speakers'].map(f => `<i class="${r.features && r.features[f] ? 'y' : ''}" title="${t('f_' + f)}">${IC[f]}</i>`).join('')}</span>`;
  const groups = ['classroom', 'lab', 'workshop', 'meeting'].map(ty => {
    const rs = d.rooms.filter(r => r.type === ty);
    if (!rs.length) return '';
    return `<tr class="group"><td colspan="9">${t('rt_' + ty)} · ${rs.length}</td></tr>` + rs.map(r => `<tr class="${r.active === false ? 'dim' : ''}">
      <td class="mono"><b>${esc(r.id)}</b></td><td>${esc(r.name)}</td><td><span class="pill mute">${esc(r.location)}</span></td><td class="n">${r.capacity}</td><td class="n">${r.ideal}</td><td>${feat(r)}</td><td class="n">${usedIn(r.id)}</td>
      <td><div class="row" style="gap:2px;flex-wrap:nowrap"><button class="btn sm icon ghost" data-act="tt.room" data-v="${esc(r.id)}" title="${t('room_tt')}" aria-label="${t('room_tt')}">${IC.timetable}</button><button class="btn sm icon ghost" data-act="room.edit" data-v="${esc(r.id)}" aria-label="${t('edit')}">${IC.edit}</button><button class="btn sm icon ghost danger" data-act="room.del" data-v="${esc(r.id)}" aria-label="${t('del')}">${IC.trash}</button></div></td></tr>`).join('');
  }).join('');
  const k = x.kpi;
  return `<div class="stack">
    <div class="rt-cards">${cards}</div>
    <div class="banner ${k.rpiPeak > x.st.buildingCapacity ? 'bad' : 'info'}">${IC.info}<div>${t('building')}: <b>${x.st.buildingCapacity}</b> · ${t('kpi_trainees')} (RPI): <b>${k.rpiPeak}</b> · ${fmtD(x.weeks[k.rpiPeakI])}</div></div>
    <section class="panel"><div class="panel-h"><h2>${t('rooms')}</h2><div class="grow"></div><button class="btn primary" data-act="room.new">${IC.plus}${t('new_room')}</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('room_code')}</th><th>${t('name')}</th><th>${t('location')}</th><th class="n">${t('seats')}</th><th class="n">${t('ideal_size')}</th><th>${t('features')}</th><th class="n">${t('used_in')}</th><th></th></tr></thead>
      <tbody>${groups}</tbody></table></div></section></div>`;
};

/* ---------- reports & scenarios */
VIEWS.reports = () => {
  const x = X();
  const rows = Object.values(DB.scenarios).map(s => {
    const dx = s.id === DB.active ? x : derive(s.data, UI.win);
    return `<tr><td><b>${esc(s.name)}</b> ${s.id === DB.active ? `<span class="pill brand">${t('active_plan')}</span>` : ''}</td><td class="sub">${new Date(s.updated).toLocaleString(AR() ? 'ar-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
      <td class="n">${dx.kpi.overN}</td><td class="n">${dx.kpi.missing}</td><td class="n">${dx.kpi.fte}</td><td class="n">${pct(dx.kpi.avgUtil)}</td>
      <td><div class="row" style="gap:4px;flex-wrap:nowrap">${s.id !== DB.active ? `<button class="btn sm" data-act="sc.open" data-v="${s.id}">${t('switch_to')}</button>` : ''}
        <button class="btn sm" data-act="sc.dup" data-v="${s.id}">${t('duplicate')}</button><button class="btn sm ghost" data-act="sc.ren" data-v="${s.id}">${t('rename')}</button>
        <button class="btn sm icon ghost danger" data-act="sc.del" data-v="${s.id}" aria-label="${t('del')}">${IC.trash}</button></div></td></tr>`;
  }).join('');
  const meta = DB.meta || {};
  return `<div class="stack">
  <section class="panel"><div class="panel-h"><h2>${t('scenarios')}</h2><span class="hint">${t('scenarios_d')}</span><div class="grow"></div>
      <button class="btn sm primary" data-act="sc.new" data-v="${esc(DB.active)}" title="${esc(t('new_scenario_d'))}">${IC.plus || ''}${t('new_scenario')}</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('plan_name')}</th><th>${t('updated')}</th><th class="n">${t('overloaded')}</th><th class="n">${t('missing')}</th><th class="n">${t('hire')}</th><th class="n">${t('kpi_util')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>
  <div class="grid g2">
    <section class="panel"><div class="panel-h"><h2>${t('export')}</h2></div><div class="panel-b stack" style="gap:14px">
      ${ARTIFACT && !DL ? `<div class="banner info">${IC.info}<div>${t('link_note')}</div></div>
      <div class="row"><button class="btn primary" data-act="tsv.manpower">${IC.copy}${t('copy_manpower')}</button><button class="btn" data-act="tsv.assign">${IC.copy}${t('copy_assign')}</button><button class="btn" data-act="tsv.weekly">${IC.copy}${t('copy_weekly')}</button></div>
      <div class="row"><button class="btn" data-act="export.json">${IC.copy}${t('copy_backup')}</button><button class="btn" data-act="import.paste">${IC.upload}${t('paste_backup')}</button><button class="btn ghost" data-act="import.json">${IC.upload}${t('restore')}</button><input type="file" id="fileIn" accept=".json,application/json" hidden></div>`
      : `<div class="row"><button class="btn primary" data-act="export.mp">${IC.download}${t('export_mp')}</button><span class="muted" style="font-size:12.5px">${t('export_mp_d')}</span></div>
      <div class="row"><button class="btn" data-act="export.xlsx">${IC.download}${t('export_xlsx')}</button><span class="muted" style="font-size:12.5px">${t('export_xlsx_d')} · ${esc(x.win.name)}</span></div>
      ${ARTIFACT ? `<div class="row"><button class="btn ghost" data-act="tsv.manpower">${IC.copy}${t('copy_manpower')}</button><button class="btn ghost" data-act="tsv.assign">${IC.copy}${t('copy_assign')}</button><button class="btn ghost" data-act="tsv.weekly">${IC.copy}${t('copy_weekly')}</button></div>` : ''}
      <div class="row"><button class="btn" data-act="export.json">${IC.download}${t('backup')}</button><button class="btn" data-act="import.json">${IC.upload}${t('restore')}</button><button class="btn ghost" data-act="import.paste">${t('paste_backup')}</button><input type="file" id="fileIn" accept=".json,application/json" hidden></div>`}
      <div class="muted" style="font-size:12.5px">${t('backup_d')}</div>
      ${ARTIFACT ? '' : `<div class="row"><button class="btn ghost" data-act="tsv.manpower">${IC.copy}${t('copy_manpower')}</button><button class="btn ghost" data-act="print">${IC.print}${t('print')}</button></div>`}
    </div></section>
    <section class="panel"><div class="panel-h"><h2>${t('import_notes')}</h2><span class="badge amber">${(meta.issues || []).length}</span></div><div class="panel-b">
      <div class="muted" style="font-size:12.5px;margin-bottom:8px">${t('import_notes_d', { d: esc(meta.extractedAt || '') })}</div>
      <ul class="note-list" style="max-height:230px;overflow:auto">${(meta.issues || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul></div></section>
  </div>
  <div class="grid g2">
    <section class="panel"><div class="panel-h"><h2>${t('log')}</h2><span class="hint">${esc(SC().name)}</span></div><div class="panel-b log" style="max-height:320px;overflow:auto">
      ${D().log.length ? `<table class="tbl"><tbody>${D().log.slice(0, 120).map(l => `<tr><td class="when">${new Date(l.at).toLocaleString(AR() ? 'ar-u-nu-latn' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(l.msg)}</td></tr>`).join('')}</tbody></table>` : `<div class="muted">${t('log_empty')}</div>`}</div></section>
    <section class="panel"><div class="panel-h"><h2>${t('danger')}</h2></div><div class="panel-b stack" style="gap:10px">
      <div class="muted" style="font-size:12.5px">${t('storage_d')}</div>
      <div class="row"><button class="btn" data-act="sc.seed">${IC.refresh}${t('reset_seed')}</button></div>
      <div class="row"><button class="btn danger" data-act="wipe">${IC.trash}${t('wipe')}</button></div></div></section>
  </div></div>`;
};

/* ---------- preferences */
function smartRulesPanel(st) {
  const sm = Object.assign({}, SMART_DEFAULT, st.smart || {});
  const rng = (k, label) => `<label class="slider"><span>${label}</span><input type="range" min="0" max="10" step="1" value="${sm[k]}" data-chg="smset" data-k="${k}" aria-label="${esc(label)}"><b class="num">${sm[k]}</b></label>`;
  return `<section class="panel"><div class="panel-h"><h2>${t('smart_rules')}</h2><span class="hint">${t('smart_rules_d')}</span></div>
    <div class="panel-b grid g2">
      <div class="stack" style="gap:10px"><div class="eyebrow">${t('requirements')}</div><p class="muted" style="margin:0">${esc(t('req_list', { p: st.overloadTolerance, m: sm.maxPreps }))}</p>
        <label class="field"><span>${t('max_preps')}</span><input class="input" type="number" min="1" max="8" value="${sm.maxPreps}" data-chg="smset" data-k="maxPreps"></label>
        <label class="row" style="gap:6px"><input type="checkbox" data-chg="smset.b" data-k="keepStarted" ${sm.keepStarted ? 'checked' : ''}>${t('keep_started')}</label>
        <label class="row" style="gap:6px"><input type="checkbox" data-chg="smset.b" data-k="useVacancies" ${sm.useVacancies ? 'checked' : ''}>${t('use_vac')}</label>
        <label class="field"><span>${t('def_mode')}</span><select class="input" data-chg="smset.s" data-k="mode">${['fix', 'fill', 'rebuild'].map(m => opt(m, t('mode_' + m), sm.mode)).join('')}</select></label></div>
      <div class="stack" style="gap:10px"><div class="eyebrow">${t('preferences')}</div><div class="sliders">${rng('wBalance', t('w_balance'))}${rng('wContinuity', t('w_cont'))}${rng('wPref', t('w_pref'))}</div>
        <p class="muted" style="margin:0;font-size:12.5px">${t('quals_hint')}</p></div>
    </div></section>`;
}
const PREF_TABS = [['trainers', 'trainers'], ['general', 'sliders'], ['smart', 'bolt'], ['timetable', 'timetable'], ['calendar', 'calendar'], ['depts', 'batches']];
function ttSettingsPanel(st) {
  const ps = ttPeriods(st), r = ttRules(st);
  const nf = (k, label) => `<label class="field"><span>${label}</span><input class="input" type="number" min="1" max="${k === 'lateFrom' ? ps.length + 1 : 12}" value="${r[k]}" data-chg="ttset" data-k="${k}"></label>`;
  return `<div class="grid g2"><section class="panel"><div class="panel-h"><h2>${t('periods_list')}</h2><div class="grow"></div><button class="btn sm" data-act="per.add">${IC.plus}${t('add_row')}</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th class="n">#</th><th>${t('start')}</th><th>${t('end')}</th><th></th></tr></thead><tbody>${ps.map((pp, i) => `<tr><td class="n">${i + 1}</td>
      <td><input class="input sm" type="time" dir="ltr" value="${esc(pp.start)}" data-chg="per.f" data-i="${i}" data-f="start" aria-label="${t('start')} ${i + 1}"></td>
      <td><input class="input sm" type="time" dir="ltr" value="${esc(pp.end)}" data-chg="per.f" data-i="${i}" data-f="end" aria-label="${t('end')} ${i + 1}"></td>
      <td><button class="btn sm icon ghost danger" data-act="per.del" data-i="${i}" aria-label="${t('del')}" ${ps.length < 2 ? 'disabled' : ''}>${IC.trash}</button></td></tr>`).join('')}</tbody></table></div></section>
    <section class="panel"><div class="panel-h"><h2>${t('tt_rules')}</h2></div><div class="panel-b stack" style="gap:12px"><div class="form-grid">
      ${nf('maxPerDay', t('max_per_day'))}${nf('trainerMaxPerDay', t('trainer_max_day'))}${nf('lateFrom', t('late_from'))}</div>
      <p class="muted" style="margin:0;font-size:12.5px">${t('tt_rules_d')}</p></div></section></div>`;
}
function trainerLimitsPanel(x) {
  const d = x.d, st = x.st, sm = Object.assign({}, SMART_DEFAULT, st.smart || {});
  const f = UI.lim || (UI.lim = { q: '', dept: 'all', all: false });
  const q = (f.q || '').toLowerCase().trim();
  const list = d.trainers.filter(tr => (f.all || tr.status === 'active') && (f.dept === 'all' || tr.dept === f.dept) && (!q || (tr.name + ' ' + tr.id + ' ' + (tr.limitNote || '')).toLowerCase().includes(q)))
    .sort((p1, p2) => (p2.maxLoad < st.maxLoad) - (p1.maxLoad < st.maxLoad) || p1.dept.localeCompare(p2.dept) || p1.name.localeCompare(p2.name));
  const reducedN = d.trainers.filter(tr => tr.status === 'active' && tr.maxLoad < st.maxLoad).length;
  const depts = [['all', t('all')], ...d.departments.map(dp => [dp.id, deptName(dp.id)])];
  const rows = list.map(tr => {
    const sx = x.tstats.get(tr.id), red = tr.maxLoad < st.maxLoad, id = esc(tr.id);
    return `<tr class="${tr.status === 'inactive' ? 'dim' : ''}">
      <td><button type="button" class="linkish" data-act="trainer" data-v="${id}"><b>${esc(tr.name)}</b></button><div class="sub">${deptTag(tr.dept)} · ${t('st_' + tr.status)}</div></td>
      <td class="n"><div class="limit-cell ${red ? 'red' : ''}"><input class="input sm num" type="number" inputmode="numeric" min="0" max="60" step="1" value="${tr.maxLoad}" data-chg="tl.f" data-id="${id}" data-f="maxLoad" aria-label="${esc(t('max_load') + ' · ' + tr.name)}"><span>${t('h')}</span></div>${red ? `<div class="sub">${t('reduced')}</div>` : ''}</td>
      <td style="min-width:150px">${ubar(sx.peak, tr.maxLoad)}</td>
      <td class="n"><input class="input sm num" type="number" inputmode="numeric" min="1" max="10" value="${tr.maxPreps ?? ''}" placeholder="${sm.maxPreps}" data-chg="tl.f" data-id="${id}" data-f="maxPreps" aria-label="${esc(t('max_courses') + ' · ' + tr.name)}"></td>
      <td><input class="input sm" type="date" dir="ltr" value="${tr.availFrom || ''}" data-chg="tl.f" data-id="${id}" data-f="availFrom" aria-label="${esc(t('avail_from') + ' · ' + tr.name)}"></td>
      <td><input class="input sm" type="date" dir="ltr" value="${tr.availTo || ''}" data-chg="tl.f" data-id="${id}" data-f="availTo" aria-label="${esc(t('avail_to') + ' · ' + tr.name)}"></td>
      <td class="n"><label class="switch" title="${esc(t('manual_only_d'))}"><input type="checkbox" ${tr.noAuto ? '' : 'checked'} data-chg="tl.auto" data-id="${id}" aria-label="${esc(t('in_smart') + ' · ' + tr.name)}"><span></span></label></td>
      <td><input class="input sm" value="${esc(tr.limitNote || '')}" placeholder="${t('note_ph')}" data-chg="tl.f" data-id="${id}" data-f="limitNote" autocomplete="off" aria-label="${esc(t('limit_note') + ' · ' + tr.name)}"></td></tr>`;
  }).join('');
  return `<section class="panel">
    <div class="panel-h"><div><h2>${t('tl_title')}</h2><div class="hint">${t('tl_desc')}</div></div><div class="grow"></div>${reducedN ? `<span class="pill info">${t('reduced_n', { n: reducedN })}</span>` : ''}</div>
    <div class="panel-h toolbar">
      <div class="search"><span>${IC.search}</span><input id="limQ" class="input" placeholder="${t('search')}…" value="${esc(f.q)}" data-inp="lim.q" aria-label="${t('search')}" autocomplete="off" spellcheck="false"></div>
      ${seg('lim.dept', f.dept, depts)}
      <label class="row" style="gap:6px;font-size:12.5px"><input type="checkbox" data-chg="lim.all" ${f.all ? 'checked' : ''}>${t('show_inactive')}</label>
      <div class="grow"></div>
      <div class="bulk"><span>${t('bulk_limit')}</span><select class="input sm" id="bulkDept" aria-label="${t('dept')}">${depts.map(([v, l]) => opt(v, l, f.dept)).join('')}</select>
        <input class="input sm num" id="bulkVal" type="number" inputmode="numeric" min="0" max="60" value="${st.maxLoad}" aria-label="${t('max_load')}"><span>${t('h')}</span><button type="button" class="btn sm" data-act="lim.bulk">${t('apply')}</button></div>
    </div>
    <div class="tbl-wrap"><table class="tbl limits"><thead><tr><th>${t('name')}</th><th class="n">${t('max_load')}</th><th>${t('current_peak')} · ${esc(x.win.name)}</th><th class="n">${t('max_courses')}</th><th>${t('avail_from')}</th><th>${t('avail_to')}</th><th class="n">${t('in_smart')}</th><th>${t('limit_note')}</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="8" class="empty">—</td></tr>`}</tbody></table></div></section>`;
}
VIEWS.prefs = () => {
  const d = D(), st = d.settings;
  const nf = (k, label, hint, step = 1) => `<label class="field"><span>${label}</span><input class="input" type="number" step="${step}" value="${st[k]}" data-chg="set" data-k="${k}">${hint ? `<small>${hint}</small>` : ''}</label>`;
  const df = (k, label) => `<label class="field"><span>${label}</span><input class="input" type="date" dir="ltr" value="${st[k]}" data-chg="set" data-k="${k}"></label>`;
  const rowsW = d.windows.map((w, i) => `<tr><td><input class="input sm" value="${esc(w.name)}" data-chg="win.f" data-i="${i}" data-f="name" aria-label="${t('name')}" autocomplete="off"></td><td><input class="input sm" type="date" dir="ltr" value="${w.start}" data-chg="win.f" data-i="${i}" data-f="start" aria-label="${t('start')}"></td><td><input class="input sm" type="date" dir="ltr" value="${w.end}" data-chg="win.f" data-i="${i}" data-f="end" aria-label="${t('end')}"></td><td><button class="btn sm icon ghost danger" data-act="win.del" data-i="${i}" aria-label="${t('del')}" ${d.windows.length < 2 ? 'disabled' : ''}>${IC.trash}</button></td></tr>`).join('');
  const rowsB = d.breaks.map((k, i) => `<tr><td><input class="input sm" value="${esc(AR() ? (k.nameAr || k.name) : k.name)}" data-chg="brk.f" data-i="${i}" data-f="${AR() ? 'nameAr' : 'name'}" aria-label="${t('name')}" autocomplete="off"></td><td><input class="input sm" type="date" dir="ltr" value="${k.start}" data-chg="brk.f" data-i="${i}" data-f="start" aria-label="${t('start')}"></td><td><input class="input sm" type="date" dir="ltr" value="${k.end}" data-chg="brk.f" data-i="${i}" data-f="end" aria-label="${t('end')}"></td><td><button class="btn sm icon ghost danger" data-act="brk.del" data-i="${i}" aria-label="${t('del')}">${IC.trash}</button></td></tr>`).join('');
  const rowsD = d.departments.map((dp, i) => `<tr><td class="mono"><b>${esc(dp.id)}</b></td><td><input class="input sm" value="${esc(dp.nameAr)}" data-chg="dep.f" data-i="${i}" data-f="nameAr"></td><td><input class="input sm" value="${esc(dp.name)}" data-chg="dep.f" data-i="${i}" data-f="name"></td></tr>`).join('');
  const method = AR() ? [
    'الشعب لكل دفعة = عدد المتدربين ÷ حجم الشعبة (مقرّب)، ويمكن تعديلها يدويًا لكل دفعة أو لكل مقرر.',
    'ساعات المدرب في المقرر = عدد شعبه × ساعات الاتصال الأسبوعية للمقرر.',
    'الحمل الأسبوعي للمدرب = مجموع ساعات كل المقررات التي يقع فصلها في ذلك الأسبوع، بحسب تاريخ بداية ونهاية فصل كل دفعة. لذلك تظهر الدفعات المتأخرة (مثل دفعة تبدأ أكتوبر) كتداخل حقيقي.',
    'الحمل الأقصى = أعلى أسبوع داخل فترة التخطيط. الاستغلال = الحمل الأقصى ÷ الحد الأسبوعي للمدرب.',
    'طاقة القسم = مجموع الحدود الأسبوعية للمدربين النشطين. العجز = أعلى (الطلب المسند + الشعب بلا مدرب − الطاقة) ويُحوَّل إلى عدد مدربين.',
    'طلب القاعات = الشعب × الساعات، موزعة على أنواع القاعات المذكورة للمقرر: النظري في قاعة إن وُجدت، والمعمل في معمل أو ورشة، والورشة في ورشة. ثم يُقارن بعدد القاعات × الحصص الأسبوعية.',
    'التوزيع التلقائي يبدأ بالمقرر الأقل مدربين مؤهلين، ويختار المؤهل الأقل حملًا في أسابيع ذلك الفصل دون تجاوز حده، ويفضّل من يدرّس المقرر نفسه.',
  ] : [
    'Sections per batch = trainees ÷ section size (rounded); override per batch or per course.',
    'Trainer hours in a course = their sections × the course’s weekly contact hours.',
    'A trainer’s weekly load sums every course whose term covers that week, using each batch’s own term dates — so an off-cycle intake (e.g. October) shows up as a real overlap.',
    'Peak load = the highest week inside the planning period. Utilization = peak ÷ the trainer’s weekly limit.',
    'Department capacity = sum of active trainers’ limits. Shortfall = max(assigned + unassigned demand − capacity), converted to trainers.',
    'Room demand = sections × hours, placed in the room types listed for the course: lectures in a classroom if one is listed, lab hours in a lab or workshop, workshop hours in a workshop. Compared with rooms × weekly periods.',
    'Auto-assign handles the course with the fewest qualified trainers first, picks the least-loaded qualified trainer during that term without passing their limit, and prefers trainers already teaching the course.',
  ];
  const tab = PREF_TABS.some(([k]) => k === UI.prefTab) ? UI.prefTab : 'trainers';
  let body;
  if (tab === 'trainers') body = trainerLimitsPanel(X());
  else if (tab === 'smart') body = smartRulesPanel(st);
  else if (tab === 'timetable') body = ttSettingsPanel(st);
  else if (tab === 'general') body = `<div class="grid g2">
    <section class="panel"><div class="panel-h"><h2>${t('rules')}</h2></div><div class="panel-b"><div class="form-grid">
      ${nf('sectionSize', t('section_size'), t('section_size_d'))}
      <div class="field"><span>${t('def_max')}</span><input class="input" type="number" value="${st.maxLoad}" data-chg="set" data-k="maxLoad"><div class="row between" style="gap:6px;flex-wrap:nowrap"><small>${t('def_max_d')}</small><button class="btn sm" data-act="apply.max">${t('apply_all')}</button></div></div>
      ${nf('overloadTolerance', t('tolerance'), t('tolerance_d'))}
      ${nf('buildingCapacity', t('building'), '')}
      ${nf('ratioMin', t('ratio_min'), '')}${nf('ratioMax', t('ratio_max'), '')}
      ${nf('termWeeks', t('term_weeks'), '')}${nf('gapWeeks', t('gap_weeks'), '')}
      ${nf('periodsPerWeek', t('periods_pw'), '')}${nf('onlineMerge', t('online_merge'), t('online_merge_d'))}
      ${df('horizonStart', t('horizon') + ' · ' + t('start'))}${df('horizonEnd', t('horizon') + ' · ' + t('end'))}
    </div></div></section>
    <section class="panel"><div class="panel-h"><h2>${t('method')}</h2></div><div class="panel-b"><ol class="note-list">${method.map(m => `<li>${esc(m)}</li>`).join('')}</ol></div></section></div>`;
  else if (tab === 'calendar') body = `<div class="grid g2">
    <section class="panel"><div class="panel-h"><h2>${t('windows')}</h2><div class="grow"></div><button class="btn sm" data-act="win.add">${IC.plus}${t('add_row')}</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('name')}</th><th>${t('start')}</th><th>${t('end')}</th><th></th></tr></thead><tbody>${rowsW}</tbody></table></div></section>
    <section class="panel"><div class="panel-h"><h2>${t('breaks')}</h2><div class="grow"></div><button class="btn sm" data-act="brk.add">${IC.plus}${t('add_row')}</button></div>
      <div class="panel-b muted" style="font-size:12.5px;padding-bottom:0">${t('breaks_d')}</div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('name')}</th><th>${t('start')}</th><th>${t('end')}</th><th></th></tr></thead><tbody>${rowsB}</tbody></table></div></section></div>`;
  else body = `<section class="panel"><div class="panel-h"><h2>${t('depts')}</h2></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('code')}</th><th>${t('prog_name_ar')}</th><th>${t('prog_name_en')}</th></tr></thead><tbody>${rowsD}</tbody></table></div></section>`;
  return `<div class="stack"><div class="tabs" role="tablist" aria-label="${t('prefs')}">${PREF_TABS.map(([k, ic]) => `<button type="button" role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-act="pref.tab" data-v="${k}">${IC[ic]}<span>${t('pt_' + k)}</span></button>`).join('')}</div>${body}</div>`;
};


/* ============================================================ 8b. dashboard v2 */
const AC_GROUPS = [
  { k: 'over', kinds: ['over', 'rebal'], title: 'g_over', act: ['smart', 'window', 'smart_assign'] },
  { k: 'avail', kinds: ['unavail'], title: 'g_avail', desc: 'g_avail_d', act: ['smart', 'window', 'smart_assign'] },
  { k: 'hire', kinds: ['hire'], title: 'g_hire', desc: 'g_hire_d', act: ['go', 'trainers', 'trainers'] },
  { k: 'missing', kinds: ['missing', 'extra'], title: 'g_missing', desc: 'g_missing_d', act: ['smart', 'window', 'smart_assign'] },
  { k: 'overlap', kinds: ['overlap', 'dates'], title: 'g_overlap', desc: 'g_overlap_d', act: ['go', 'timeline', 'go_timeline'] },
  { k: 'rooms', kinds: ['room', 'building'], title: 'g_rooms', desc: 'g_rooms_d', act: ['go', 'rooms', 'go_rooms'] },
  { k: 'tt', kinds: ['ttc', 'ttu'], title: 'g_tt', desc: 'g_tt_d', act: ['go', 'timetable', 'open_tt'] },
  { k: 'checks', kinds: ['ratio', 'inactive', 'unq'], title: 'g_checks', desc: 'g_checks_d', act: null },
];
function actionCenter(x, al) {
  const rank = { bad: 0, warn: 1, info: 2 };
  const hasHire = al.some(a => a.kind === 'hire');
  const gs = AC_GROUPS.map((g, gi) => {
    const items = al.filter(a => g.kinds.includes(a.kind));
    const main = items.filter(a => a.kind !== 'rebal');
    const sev = main.reduce((m, a) => (rank[a.sev] < rank[m] ? a.sev : m), 'info');
    return { ...g, gi, items: main, sev };
  }).filter(g => g.items.length).sort((p, q) => rank[p.sev] - rank[q.sev] || p.gi - q.gi);
  if (!gs.length) return `<div class="empty all-clear">${IC.check}<div>${t('all_clear')}</div></div>`;
  return gs.map((g, i) => {
    const desc = g.k === 'over' ? t(hasHire ? 'g_over_d2' : 'g_over_d1') : t(g.desc);
    const btn = g.act ? `<button class="btn sm ${g.act[0] === 'smart' ? 'primary' : ''}" data-act="${g.act[0]}" data-v="${g.act[1]}">${g.act[0] === 'smart' ? IC.bolt : ''}${t(g.act[2])}</button>` : '';
    return `<details class="acg sev-${g.sev}" ${i === 0 ? 'open' : ''}>
      <summary><span class="acg-ic">${sevIcon(g.sev)}</span><span class="acg-t"><b>${t(g.title)}</b><small>${esc(desc)}</small></span>
        <span class="acg-n">${g.items.length}</span>${btn}<span class="acg-chev">${IC.chevron}</span></summary>
      <div class="acg-body">${g.items.slice(0, 40).map(a => `<div class="aci"><div><div class="t">${esc(a.title)}</div><div class="m">${esc(a.msg)}</div></div>
        <div class="acts">${a.acts.map(([k, v, l]) => `<button class="btn sm ghost" data-act="${k}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div></div>`).join('')}</div>
    </details>`;
  }).join('');
}
function topLoads(x) {
  const list = x.d.trainers.filter(tr => tr.status === 'active').map(tr => ({ tr, s: x.tstats.get(tr.id) }))
    .filter(r => r.s.peak > 0).sort((a, b) => b.s.util - a.s.util).slice(0, 10);
  if (!list.length) return `<div class="empty">—</div>`;
  const mx = Math.max(...list.map(r => Math.max(r.s.peak, r.tr.maxLoad))) * 1.06;
  return `<div class="rank">${list.map(r => `<button class="rank-row" data-act="trainer" data-v="${esc(r.tr.id)}" aria-label="${esc(`${r.tr.name}: ${fmtN(r.s.peak)} / ${r.tr.maxLoad}`)}">
    <span class="rank-name"><b>${esc(r.tr.name)}</b><small>${esc(deptName(r.tr.dept))} · ${fmtD(x.weeks[r.s.pi])}</small></span>
    <span class="rank-track"><i class="${r.s.over ? 'bad' : r.s.util >= 0.95 ? 'warn' : ''}" style="width:${(r.s.peak / mx) * 100}%"></i><em style="inset-inline-start:${(r.tr.maxLoad / mx) * 100}%"></em></span>
    <span class="rank-val">${fmtN(r.s.peak)}<small>/${r.tr.maxLoad}</small>${r.s.over ? `<span class="pill bad">${t('over_tag')}</span>` : ''}</span></button>`).join('')}</div>`;
}
const meter = (label, f, txt) => `<div class="meter"><div class="meter-h"><span>${label}</span><b>${pct(f)}</b><small>${txt}</small></div>
  <div class="meter-t" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(f * 100)}" aria-label="${esc(label)}"><i class="${f >= 0.999 ? 'ok' : f >= 0.8 ? 'warn' : 'bad'}" style="width:${Math.max(2, f * 100)}%"></i></div></div>`;
const tile = (label, value, unit, ctx, sev, act) => `<div class="tile sev-${sev}"><div class="tile-h"><span>${label}</span>${sevPill(sev)}</div>
  <div class="tile-v">${value}${unit ? `<small>${unit}</small>` : ''}</div><div class="tile-c">${ctx}</div>
  ${act ? `<button class="tile-a" data-act="${act[0]}" data-v="${act[1]}">${esc(act[2])} <span aria-hidden="true">${AR() ? '←' : '→'}</span></button>` : ''}</div>`;

VIEWS.dashboard = () => {
  const x = X(), k = x.kpi, st = x.st, rd = readiness(x);
  const al = buildAlerts(x);
  const sev = rd.score >= 90 ? 'ok' : rd.score >= 70 ? 'warn' : 'bad';
  const m = planMetrics(x);
  const hireTxt = x.deptRows.filter(r => r.fte).map(r => `${esc(deptName(r.dp.id))} +${r.fte}`).join(' · ');
  const ratioOk = k.ratio >= st.ratioMin && k.ratio <= st.ratioMax;
  const ratioPos = v => Math.max(0, Math.min(100, (v / (st.ratioMax * 1.6)) * 100));
  return `<div class="stack dash">
  ${sheetBanner()}
  <section class="hero">
    <div class="hero-main">
      <div class="eyebrow">${t('readiness')} · ${esc(x.win.name)}</div>
      <div class="hero-row"><div class="hero-fig">${rd.score}<span>%</span></div>${sevPill(sev, t('rd_' + sev))}</div>
      <div class="hero-sub">${fmtR(x.win.start, x.win.end)} · ${t('today')} ${fmtD(x.today, 'long')}</div>
      <div class="meters">${meter(t('m_coverage'), rd.coverage, `${rd.asg}/${rd.req}`)}${meter(t('m_load'), rd.loadOk, `${rd.within}/${rd.actN}`)}${meter(t('m_rooms'), rd.roomsOk, `${rd.roomsWithin}/${rd.roomsN}`)}</div>
    </div>
    <div class="hero-cta">
      <span class="cta-ic">${IC.bolt}</span>
      <h3>${t('cta_title')}</h3><p>${t('cta_desc')}</p>
      <button class="btn primary lg" data-act="smart" data-v="window">${IC.bolt}${t('smart_assign')}</button>
      ${canDownload() ? `<button class="btn ghost sm" data-act="export.xlsx">${IC.download}${t('export_xlsx')}</button>` : `<button class="btn ghost sm" data-act="tsv.manpower">${IC.copy}${t('copy_manpower')}</button>`}
    </div>
  </section>
  <div class="tiles">
    ${tile(t('t_missing'), k.missing, '', t('in_courses', { n: k.missingCourses }), k.missing ? 'warn' : 'ok', k.missing ? ['smart', 'window', t('smart_assign')] : null)}
    ${tile(t('t_over'), k.overN, t('of_n', { n: k.activeN }), m.top && m.top.peak ? esc(t('highest', { n: m.top.tr.name, h: fmtN(m.top.peak), m: m.top.tr.maxLoad })) : '—', k.overN ? 'bad' : 'ok', ['go', 'timeline', t('go_timeline')])}
    ${tile(t('t_hire'), k.fte, t('fte'), hireTxt || t('cap_covers'), k.fte ? 'bad' : 'ok', ['go', 'trainers', t('trainers')])}
    ${tile(t('t_ratio'), fmtN(k.ratio), '', `<div class="gauge" aria-hidden="true"><div class="zone" style="inset-inline-start:${ratioPos(st.ratioMin)}%;width:${ratioPos(st.ratioMax) - ratioPos(st.ratioMin)}%"></div><div class="needle" style="inset-inline-start:${ratioPos(k.ratio)}%"></div></div>${t('target', { a: st.ratioMin, b: st.ratioMax })}`, ratioOk ? 'ok' : 'warn', null)}
  </div>
  <div class="facts">
    <span><small>${t('f_trainees')}</small><b>${k.traineesPeak}</b><em>${t('planned_n', { n: k.plannedTrainees })}</em></span>
    <span><small>${t('f_trainers')}</small><b>${k.activeN}</b><em>${x.deptRows.map(r => `${esc(r.dp.id)} ${r.n}`).join(' · ')}</em></span>
    <span><small>${t('f_util')}</small><b>${pct(k.avgUtil)}</b><em>${t('max_load')} ${st.maxLoad} ${t('h')}</em></span>
    <span class="${k.rpiPeak > st.buildingCapacity ? 'is-bad' : ''}"><small>${t('f_building')}</small><b>${k.rpiPeak} / ${st.buildingCapacity}</b><em>${fmtD(x.weeks[k.rpiPeakI])}</em></span>
  </div>
  <div class="grid g-side">
    <section class="panel"><div class="panel-h"><h2>${t('action_center')}</h2><span class="hint">${t('action_d')}</span></div><div class="panel-b acgs">${actionCenter(x, al)}</div></section>
    <section class="panel"><div class="panel-h"><h2>${t('top_loads')}</h2></div><div class="panel-b"><div class="hint" style="margin-bottom:10px">${t('top_loads_d')}</div>${topLoads(x)}</div></section>
  </div>
  <section class="panel"><div class="panel-h"><h2>${t('demand_cap')}</h2><div class="grow"></div>
    <div class="legend"><span><i class="lg-a"></i>${t('lg_assigned')}</span><span><i class="lg-u"></i>${t('lg_unassigned')}</span><span><i class="lg-o"></i>${t('lg_overcap')}</span><span><i class="lg-c"></i>${t('lg_capline')}</span></div></div>
    <div class="panel-b"><div class="multiples">${x.deptRows.map(r => deptChart(x, r)).join('')}</div></div>
    <div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>${t('dept')}</th><th class="n">${t('kpi_trainers')}</th><th class="n">${t('capacity')}</th><th class="n">${t('peak_demand')}</th><th>${t('util')}</th><th class="n">${t('overloaded')}</th><th class="n">${t('gap')}</th></tr></thead>
    <tbody>${x.deptRows.map(r => `<tr><td>${deptTag(r.dp.id)}</td><td class="n">${r.n}</td><td class="n">${fmtN(r.cap)}</td><td class="n">${fmtN(r.peak)} <span class="sub">${fmtD(x.weeks[r.pi])}</span></td>
      <td>${ubar(r.peak, r.cap)}</td><td class="n">${r.overN}</td><td class="n">${r.fte ? `<span class="pill bad">+${r.fte} ${t('fte')}</span>` : '—'}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="panel"><div class="panel-h"><h2>${t('batches_on_time')}</h2><div class="grow"></div><button class="btn sm" data-act="go" data-v="timeline">${t('go_timeline')}</button></div>
    <div class="tl-wrap" data-keep="dash-tl" data-scroll-today="1" style="max-height:none">${timelineGrid(x, { sections: ['batches'], range: 'all', cw: 18 })}</div></section>
  </div>`;
};

/* ============================================================ 9b. smart assign dialog */
let SM = null;
function smartIds(scope) {
  const x = X();
  return x.offs.filter(o => o.r && (scope === 'term' ? o.key === UI.selTerm : o.inWin)).map(o => o.o.id);
}
function openSmart(scope) {
  const base = Object.assign({}, SMART_DEFAULT, D().settings.smart || {});
  SM = { scope: scope === 'term' && UI.selTerm ? 'term' : 'window', mode: base.mode, prefs: base };
  runSmart();
}
function runSmart() {
  const d2 = clone(D());
  d2.settings.smart = Object.assign({}, SM.prefs, { mode: SM.mode });
  const ids = smartIds(SM.scope);
  SM.ids = new Set(ids);
  SM.res = smartAssign(d2, { ids, mode: SM.mode });
  SM.d2 = d2;
  SM.before = planMetrics(X());
  SM.after = planMetrics(derive(d2, UI.win));
  SM.rows = diffPlans(D(), d2, SM.ids);
  SM.changed = sum(SM.rows.flatMap(r => r.ch.filter(([, v]) => v > 0).map(([, v]) => v)));
  renderSmart();
}
function renderSmart() {
  const x = X(), b = SM.before, a = SM.after, p = SM.prefs;
  const sel = UI.selTerm ? parseKey(UI.selTerm) : null;
  const selB = sel ? x.B.get(sel.b) : null;
  const termLbl = selB ? termLabel(selB, sel.s) : '';
  const cmp = (label, v0, v1, better, fmt = v => v) => `<div class="cmp ${v1 === v0 ? 'same' : better(v1, v0) ? 'up' : 'down'}"><div class="l">${label}</div>
    <div class="v"><span>${fmt(v0)}</span><i aria-hidden="true">${AR() ? '←' : '→'}</i><b>${fmt(v1)}</b></div></div>`;
  const groups = {};
  SM.rows.forEach(r => { (groups[r.key] = groups[r.key] || []).push(r); });
  const changes = Object.entries(groups).map(([k, rows], gi) => {
    const pk = parseKey(k), bb = x.B.get(pk.b);
    return `<details class="chg" ${gi < 3 ? 'open' : ''}><summary><b>${esc(bb ? termLabel(bb, pk.s) : k)}</b><span class="muted">${t('courses_n', { n: rows.length })}</span></summary>
      ${rows.map(r => `<div class="chg-row"><span class="mono"><b>${esc(r.o.course)}</b></span><div class="chips">${r.ch.map(([id, v]) => `<span class="delta ${v > 0 ? 'plus' : 'minus'}">${esc(tName(id))} ${v > 0 ? '+' : '−'}${Math.abs(v)}</span>`).join('')}</div></div>`).join('')}</details>`;
  }).join('');
  const leftN = sum(SM.res.left.map(l => l.n));
  const notes = (leftN ? `<div class="banner">${IC.alert}<div>${esc(t('left_note', { n: leftN, c: SM.res.left.map(l => `${l.code} ${l.batch} (${l.n})`).join('، ') }))}</div></div>` : '') +
    (SM.res.stuck.length ? `<div class="banner bad">${IC.alert}<div><b>${t('stuck_title', { n: SM.res.stuck.length })}</b>
      <ul class="stuck">${SM.res.stuck.map(sI => `<li><b>${esc(tName(sI.id))}</b> ${fmtN(sI.peak)}/${sI.max} ${t('h')} · ${fmtD(sI.from)} – ${fmtD(sI.to)} (${sI.weeks} ${t('weeks')})${sI.inOverlap ? ` · <span class="pill warn">${t('lg_overlap')}</span>` : ''}</li>`).join('')}</ul>
      <div>${esc(SM.res.stuck.some(sI => sI.inOverlap) ? t('stuck_overlap') : t('stuck_note2'))}</div></div></div>` : '');
  const modeCard = mm => `<label class="mcard ${SM.mode === mm ? 'on' : ''}"><input type="radio" name="smMode" value="${mm}" data-chg="sm.mode" ${SM.mode === mm ? 'checked' : ''}><b>${t('mode_' + mm)}</b><span>${t('mode_' + mm + '_d')}</span></label>`;
  const slider = (kk, label) => `<label class="slider"><span>${label}</span><input type="range" min="0" max="10" step="1" value="${p[kk]}" data-chg="sm.pref" data-k="${kk}" aria-label="${esc(label)}"><b class="num">${p[kk]}</b></label>`;
  $('#modalHost').innerHTML = `<div class="scrim" data-act="modal.scrim"><div class="modal wide smart" role="dialog" aria-modal="true" aria-label="${t('smart_assign')}">
    <div class="modal-h"><span class="smart-ic">${IC.bolt}</span><h2>${t('smart_assign')}</h2><button type="button" class="btn sm icon ghost" data-act="modal.close" aria-label="${t('close')}">${IC.x}</button></div>
    <div class="modal-b smart-b">
      <div class="smart-cfg">
        <div class="field"><span>${t('scope')}</span>${seg('sm.scope', SM.scope, [['window', t('scope_win', { p: x.win.name })], ...(termLbl ? [['term', t('scope_term', { t: termLbl })]] : [])])}</div>
        <div class="field"><span>${t('mode')}</span><div class="mcards">${['fix', 'fill', 'rebuild'].map(modeCard).join('')}</div></div>
        <div class="rules"><div class="eyebrow">${t('requirements')}</div><p>${esc(t('req_list', { p: x.st.overloadTolerance, m: p.maxPreps }))}</p>
          <label class="row" style="gap:6px"><input type="checkbox" data-chg="sm.bool" data-k="keepStarted" ${p.keepStarted ? 'checked' : ''}>${t('keep_started')}</label></div>
        <div class="field"><span>${t('preferences')}</span><div class="sliders">${slider('wBalance', t('w_balance'))}${slider('wContinuity', t('w_cont'))}${slider('wPref', t('w_pref'))}</div>
          <div class="row" style="gap:14px;margin-top:8px"><label class="row" style="gap:6px">${t('max_preps')} <input class="input sm num" type="number" min="1" max="8" value="${p.maxPreps}" data-chg="sm.pref" data-k="maxPreps"></label>
          <label class="row" style="gap:6px"><input type="checkbox" data-chg="sm.bool" data-k="useVacancies" ${p.useVacancies ? 'checked' : ''}>${t('use_vac')}</label></div></div>
      </div>
      <div class="smart-res">
        <div class="eyebrow">${t('result')}</div>
        <div class="cmps">${cmp(t('r_missing'), b.missing, a.missing, (n, o) => n < o)}${cmp(t('r_over'), b.overN, a.overN, (n, o) => n < o)}
          ${cmp(t('r_peak'), b.top ? r1(b.top.peak) : 0, a.top ? r1(a.top.peak) : 0, (n, o) => n < o, v => `${fmtN(v)} ${t('h')}`)}${cmp(t('readiness'), b.rd.score, a.rd.score, (n, o) => n > o, v => v + '%')}</div>
        ${notes}
        <div class="eyebrow">${t('what_changes')} · ${SM.changed} ${t('sections_short')}</div>
        <div class="chgs">${changes || `<div class="empty">${t('no_changes')}</div>`}</div>
      </div>
    </div>
    <div class="modal-f"><button type="button" class="btn ghost" data-act="go.prefs">${IC.prefs}${t('edit_prefs')}</button><div class="grow"></div><button type="button" class="btn" data-act="modal.close">${t('cancel')}</button>
      <button type="button" class="btn primary" data-act="sm.apply" ${SM.changed ? '' : 'disabled'}>${IC.check}${t('apply_n', { n: SM.changed })}</button></div>
  </div></div>`;
}
function applySmart() {
  if (!SM || !SM.d2) return;
  const d2 = SM.d2, n = SM.changed, prefs = Object.assign({}, SM.prefs, { mode: SM.mode }), b = SM.before, a = SM.after;
  closeModal();
  SM = null;
  op(t('lg_smart', { n }), d => {
    d.offerings = clone(d2.offerings);
    d.settings.smart = prefs;
    return {
      sev: a.overN || a.missing ? 'warn' : 'ok', title: t('applied_smart'),
      lines: [`${t('r_missing')}: ${b.missing} → ${a.missing}`, `${t('r_over')}: ${b.overN} → ${a.overN}`, `${t('readiness')}: ${b.rd.score}% → ${a.rd.score}%`],
    };
  });
}

/* ============================================================ 9c. quick search (Ctrl+K) */
let PAL = null;
function openSearch() {
  const d = D();
  const items = [
    ...ROUTES.flatMap(([, rs]) => rs).map(r => ({ k: 'page', label: t(r), sub: t('sub_' + r), act: 'go', v: r })),
    ...d.trainers.map(tr => ({ k: 'trainer', label: tr.name, sub: `${deptName(tr.dept)} · ${tr.id}`, act: 'trainer', v: tr.id })),
    ...d.courses.map(c => ({ k: 'course', label: `${c.code} · ${c.name}`, sub: `${c.program} ${t('sN', { n: c.sem })}`, act: 'course', v: c.code })),
    ...d.batches.flatMap(b => Object.keys(b.terms).map(s => ({ k: 'term', label: termLabel(b, s), sub: isDate(b.terms[s].start) ? fmtR(b.terms[s].start, b.terms[s].end) : '', act: 'term', v: termKey(b.id, +s) }))),
  ];
  PAL = { items, sel: 0, list: items.slice(0, 40) };
  $('#modalHost').innerHTML = `<div class="scrim pal-scrim" data-act="modal.scrim"><div class="modal palette" role="dialog" aria-modal="true" aria-label="${t('search')}">
    <div class="pal-in">${IC.search}<input id="palQ" placeholder="${t('search_ph')}" autocomplete="off" aria-label="${t('search')}" aria-controls="palList"><kbd>Esc</kbd></div>
    <div class="pal-list" id="palList" role="listbox"></div></div></div>`;
  renderPal();
  $('#palQ').focus();
}
function renderPal() {
  const el = $('#palList');
  if (!el || !PAL) return;
  el.innerHTML = PAL.list.length ? PAL.list.map((it, i) => `<button class="pal-item ${i === PAL.sel ? 'on' : ''}" role="option" aria-selected="${i === PAL.sel}" data-act="pal.pick" data-i="${i}">
    <span class="pal-k">${t('k_' + it.k)}</span><span class="pal-l">${esc(it.label)}</span><span class="pal-s">${esc(it.sub)}</span></button>`).join('') : `<div class="empty">${t('no_results')}</div>`;
  const on = el.querySelector('.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function filterPal(q) {
  const toks = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  PAL.list = (toks.length ? PAL.items.filter(it => { const h = (it.label + ' ' + it.sub).toLowerCase(); return toks.every(tk => h.includes(tk)); }) : PAL.items).slice(0, 40);
  PAL.sel = 0;
  renderPal();
}
function pickPal(i) {
  const it = PAL && PAL.list[i];
  if (!it) return;
  closeModal();
  PAL = null;
  ACT[it.act]({ dataset: { v: it.v } }, { stopPropagation() {}, preventDefault() {} });
}


/* ============================================================ 8c. timetable: rooms and weekly times
   Every section of every course gets weekly sessions (lecture / lab / workshop / tutorial hours) placed in a
   day, a period and a room. A room, a trainer or a section is never in two places at once, checked only
   between terms whose dates overlap (an October intake and a January intake share rooms only while both run). */
const DEFAULT_PERIODS = [['08:00', '08:50'], ['08:55', '09:45'], ['09:50', '10:40'], ['10:45', '11:35'], ['11:40', '12:30'], ['12:35', '13:25'],
  ['13:30', '14:20'], ['14:25', '15:15'], ['15:20', '16:10'], ['16:15', '17:05'], ['17:10', '18:00']].map(([start, end]) => ({ start, end }));
const TT_DEFAULT = { maxPerDay: 6, trainerMaxPerDay: 7, lateFrom: 9 };
const TT_DAYS = [0, 1, 2, 3, 4]; // Sunday .. Thursday, as offsets from the week's Sunday
const ttPeriods = st => (Array.isArray(st.periods) && st.periods.length ? st.periods : DEFAULT_PERIODS);
const ttRules = st => Object.assign({}, TT_DEFAULT, st.tt || {});
const batchNo = b => { const m = String(b.name || b.id).match(/(\d+)/); return (m ? m[1] : '0').padStart(3, '0'); };
const secCode = (b, k) => `BATCH${batchNo(b)}-${b.program}-S${String(k).padStart(3, '0')}`;
const dayLabel = (ws, i, kind = 'short') => new Intl.DateTimeFormat(AR() ? 'ar-u-ca-gregory-nu-latn' : 'en-GB', kind === 'short' ? { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' } : { weekday: 'long', timeZone: 'UTC' }).format(new Date(P(addDays(ws, i))));
const weekdayName = i => dayLabel('2026-11-15', i, 'long'); // 15 Nov 2026 is a Sunday

// trainer of each section: the splits laid out in order (trainer A with 3 sections → sections 1–3)
function sectionTrainers(o, n) {
  const arr = [];
  o.splits.forEach(s => { for (let i = 0; i < s.sections; i++) arr.push(s.trainer); });
  while (arr.length < n) arr.push(null);
  return arr;
}
// what one section of a course needs every week, by kind of hour, and which room type serves it
function offSessions(x, xo) {
  const c = xo.c, o = xo.o, f = c.contact ? o.contact / c.contact : 1;
  let comps = [['L', num(c.lec) * f], ['LB', num(c.lab) * f], ['W', num(c.ws) * f], ['T', num(c.tut) * f]].map(([k, h]) => [k, Math.round(h)]).filter(([, h]) => h > 0);
  const tot = Math.round(o.contact);
  if (!comps.length) comps = [['L', tot]];
  else { const s = sum(comps.map(v => v[1])); if (s !== tot) comps[0][1] = Math.max(0, comps[0][1] + tot - s); }
  const rtypes = o.rooms.map(id => x.roomType.get(id)).filter(ty => ty && ty !== 'meeting');
  const has = new Set(rtypes), cnt = {};
  rtypes.forEach(ty => { cnt[ty] = (cnt[ty] || 0) + 1; });
  const maj = (Object.entries(cnt).sort((p, q) => q[1] - p[1])[0] || ['classroom'])[0];
  const pick = (pref, dflt) => (has.size ? (pref.find(p => has.has(p)) || maj) : dflt);
  const typeOf = { L: pick(['classroom'], 'classroom'), T: pick(['classroom'], 'classroom'), LB: pick(['lab', 'workshop'], 'lab'), W: pick(['workshop', 'lab'], 'workshop') };
  return comps.filter(([, h]) => h > 0).map(([kind, hours]) => ({ kind, hours, type: typeOf[kind] }));
}
// resolve stored entries against the current plan (sections, trainers, term dates)
function ttModel(x) {
  const offById = new Map(x.offs.map(o => [o.o.id, o]));
  const out = [];
  for (const e of (x.d.timetable || { entries: [] }).entries) {
    const xo = offById.get(e.oid);
    if (!xo || !xo.term || !isDate(xo.term.start) || !isDate(xo.term.end) || e.sec > xo.req) continue;
    out.push({ e, xo, trainer: sectionTrainers(xo.o, xo.req)[e.sec - 1] || null, secKey: xo.b.id + '|' + e.sec, start: xo.term.start, end: xo.term.end });
  }
  return out;
}
// occupancy index: resource|day|period → items, with a term-aware "busy" test
function ttIndex(items, skipId) {
  const occ = new Map();
  const put = (res, it) => { for (let p = it.e.p; p < it.e.p + it.e.len; p++) { const k = res + '|' + it.e.day + '|' + p; (occ.get(k) || occ.set(k, []).get(k)).push(it); } };
  items.forEach(it => { if (it.e.id === skipId) return; put('r:' + it.e.room, it); if (it.trainer) put('t:' + it.trainer, it); put('s:' + it.secKey, it); });
  const clash = (res, day, p, len, term) => {
    for (let q = p; q < p + len; q++) {
      const arr = occ.get(res + '|' + day + '|' + q);
      if (arr) { const hit = arr.find(o => o.start <= term.end && term.start <= o.end); if (hit) return hit; }
    }
    return null;
  };
  return { occ, clash, put };
}
function ttConflicts(items) {
  const bad = new Set(), { occ } = ttIndex(items);
  occ.forEach(arr => {
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      if (arr[i] !== arr[j] && arr[i].start <= arr[j].end && arr[j].start <= arr[i].end) { bad.add(arr[i].e.id); bad.add(arr[j].e.id); }
    }
  });
  return bad;
}
// weekly hours each section still needs vs what the timetable holds
function ttNeeds(x, offs) {
  const have = new Map();
  ((x.d.timetable || {}).entries || []).forEach(e => { const k = e.oid + '|' + e.sec + '|' + e.kind; have.set(k, (have.get(k) || 0) + e.len); });
  const out = [];
  for (const xo of offs) {
    if (!xo.term) continue;
    const ss = offSessions(x, xo);
    for (let s = 1; s <= xo.req; s++) for (const q of ss) out.push({ xo, sec: s, ...q, have: have.get(xo.o.id + '|' + s + '|' + q.kind) || 0 });
  }
  return out;
}
// candidate rooms for a session: the course's suitable rooms of the right type first, then backups, then any room of that type on site
function ttRooms(d, xo, type) {
  const R = new Map(d.rooms.map(r => [r.id, r]));
  const ok = id => { const r = R.get(id); return r && r.active !== false && r.type === type; };
  const pref = xo.o.rooms.filter(ok), back = xo.o.backup.filter(id => ok(id) && !pref.includes(id));
  const loc = xo.b.location, onSite = d.rooms.some(r => r.location === loc && r.type === type && r.active !== false);
  const rest = d.rooms.filter(r => r.active !== false && r.type === type && (!onSite || r.location === loc) && !pref.includes(r.id) && !back.includes(r.id)).map(r => r.id);
  return { list: [...pref, ...back, ...rest], pref, back };
}
// scoring shared by the scheduler and the "suggested times" list: earlier is better, late periods cost,
// the same course twice a day costs, the course's own rooms are preferred, small rooms for big sections cost
function ttScore(ctx, day, p, len, rid, cand) {
  const { rules, size, R, secDayLoad, sameCourseDay } = ctx;
  const r = R.get(rid);
  let sc = p + (p + len > rules.lateFrom - 1 ? 25 : 0) + sameCourseDay(day) * 12 + secDayLoad(day) * 1.5;
  sc += cand.pref.includes(rid) ? cand.pref.indexOf(rid) * 0.5 : cand.back.includes(rid) ? 6 : 10;
  if (r && r.capacity && r.capacity < size) sc += 8;
  return sc;
}
function autoTimetable(d, mode) {
  d.timetable = d.timetable || { entries: [] };
  const x = derive(d, UI.win), st = d.settings, rules = ttRules(st), nP = ttPeriods(st).length;
  const R = new Map(d.rooms.map(r => [r.id, r]));
  const scope = x.offs.filter(o => o.inWin && o.term && isDate(o.term.start));
  const scopeIds = new Set(scope.map(o => o.o.id));
  const reqOf = new Map(x.offs.map(o => [o.o.id, o.req]));
  let removed = 0;
  d.timetable.entries = d.timetable.entries.filter(e => {
    const keep = reqOf.has(e.oid) && e.sec <= reqOf.get(e.oid) && !(mode === 'rebuild' && scopeIds.has(e.oid) && !e.locked);
    if (!keep) removed++;
    return keep;
  });
  const items = ttModel(x);
  const idx = ttIndex(items);
  const loads = new Map(); // key → [{start,end,len}] (term-aware daily counters)
  const addLoad = (k, it) => { (loads.get(k) || loads.set(k, []).get(k)).push({ start: it.start, end: it.end, len: it.e.len }); };
  const loadOn = (k, term) => sum((loads.get(k) || []).filter(v => v.start <= term.end && term.start <= v.end).map(v => v.len));
  const track = it => { addLoad('s|' + it.secKey + '|' + it.e.day, it); if (it.trainer) addLoad('t|' + it.trainer + '|' + it.e.day, it); addLoad('c|' + it.secKey + '|' + it.e.day + '|' + it.xo.c.code, it); };
  items.forEach(track);
  const blocks = [];
  ttNeeds(x, scope).forEach(n => { let h = n.hours - n.have; while (h > 0) { const len = Math.min(2, h); blocks.push({ ...n, len, cand: ttRooms(d, n.xo, n.type) }); h -= len; } });
  blocks.sort((a, b) => (a.cand.list.length - b.cand.list.length) || (b.len - a.len) || (a.xo.term.start.localeCompare(b.xo.term.start)) || a.xo.o.id.localeCompare(b.xo.o.id) || a.sec - b.sec);
  let placed = 0;
  const failed = [];
  for (const b of blocks) {
    const tr = sectionTrainers(b.xo.o, b.xo.req)[b.sec - 1] || null;
    const secKey = b.xo.b.id + '|' + b.sec, term = { start: b.xo.term.start, end: b.xo.term.end };
    const ctx = { rules, R, size: Math.ceil(b.xo.b.trainees / Math.max(1, b.xo.req)), secDayLoad: dd => loadOn('s|' + secKey + '|' + dd, term), sameCourseDay: dd => (loadOn('c|' + secKey + '|' + dd + '|' + b.xo.c.code, term) ? 1 : 0) };
    let best = null, bs = Infinity;
    for (const day of TT_DAYS) {
      if (ctx.secDayLoad(day) + b.len > rules.maxPerDay) continue;
      if (tr && loadOn('t|' + tr + '|' + day, term) + b.len > rules.trainerMaxPerDay) continue;
      for (let p = 0; p + b.len <= nP; p++) {
        if (idx.clash('s:' + secKey, day, p, b.len, term)) continue;
        if (tr && idx.clash('t:' + tr, day, p, b.len, term)) continue;
        for (const rid of b.cand.list) {
          if (idx.clash('r:' + rid, day, p, b.len, term)) continue;
          let sc = ttScore(ctx, day, p, b.len, rid, b.cand);
          if (ctx.secDayLoad(day) && (idx.clash('s:' + secKey, day, p - 1, 1, term) || idx.clash('s:' + secKey, day, p + b.len, 1, term))) sc -= 2;
          if (sc < bs) { bs = sc; best = { day, p, rid }; }
        }
      }
    }
    if (!best) { failed.push(b); continue; }
    const e = { id: uid('t'), oid: b.xo.o.id, sec: b.sec, kind: b.kind, len: b.len, day: best.day, p: best.p, room: best.rid, locked: false };
    d.timetable.entries.push(e);
    const it = { e, xo: b.xo, trainer: tr, secKey, start: term.start, end: term.end };
    ['r:' + e.room, tr ? 't:' + tr : null, 's:' + secKey].forEach(res => { if (res) idx.put(res, it); });
    track(it);
    placed++;
  }
  return { placed, failed, removed, total: blocks.length };
}
// free (day, period, room) options for one session, best first
function ttSuggest(x, e, limit = 8) {
  const items = ttModel(x), it = items.find(i => i.e.id === e.id);
  if (!it) return [];
  const idx = ttIndex(items, e.id), rules = ttRules(x.st), nP = ttPeriods(x.st).length;
  const kindType = (offSessions(x, it.xo).find(s => s.kind === e.kind) || { type: x.roomType.get(e.room) || 'classroom' }).type;
  const cand = ttRooms(x.d, it.xo, kindType), term = { start: it.start, end: it.end };
  const R = new Map(x.d.rooms.map(r => [r.id, r]));
  const others = items.filter(o => o.e.id !== e.id);
  const ctx = { rules, R, size: Math.ceil(it.xo.b.trainees / Math.max(1, it.xo.req)),
    secDayLoad: dd => sum(others.filter(o => o.secKey === it.secKey && o.e.day === dd && o.start <= term.end && term.start <= o.end).map(o => o.e.len)),
    sameCourseDay: dd => (others.some(o => o.secKey === it.secKey && o.e.day === dd && o.xo.c.code === it.xo.c.code && o.start <= term.end && term.start <= o.end) ? 1 : 0) };
  const out = [];
  for (const day of TT_DAYS) for (let p = 0; p + e.len <= nP; p++) {
    if (idx.clash('s:' + it.secKey, day, p, e.len, term) || (it.trainer && idx.clash('t:' + it.trainer, day, p, e.len, term))) continue;
    for (const rid of cand.list) if (!(day === e.day && p === e.p && rid === e.room) && !idx.clash('r:' + rid, day, p, e.len, term)) { out.push({ day, p, rid, sc: ttScore(ctx, day, p, e.len, rid, cand) }); break; }
  }
  return out.sort((a, b) => a.sc - b.sc).slice(0, limit);
}
const ttTime = (st, p, len) => { const ps = ttPeriods(st); const a = ps[p], z = ps[Math.min(ps.length - 1, p + len - 1)]; return a && z ? `${a.start}–${z.end}` : ''; };
function ttStats(x) {
  const offsWin = x.offs.filter(o => o.inWin && o.term);
  const needs = ttNeeds(x, offsWin);
  const need = sum(needs.map(n => n.hours)), have = sum(needs.map(n => Math.min(n.hours, n.have)));
  const items = ttModel(x);
  return { need, have, items, bad: ttConflicts(items), any: ((x.d.timetable || {}).entries || []).length > 0 };
}

VIEWS.timetable = () => {
  const x = X(), d = x.d, st = x.st, periods = ttPeriods(st);
  const f = UI.tt || (UI.tt = { week: null, by: 'section', sel: null });
  let ws = isDate(f.week) ? sundayOf(f.week) : sundayOf(x.today);
  // stay inside the selected semester: a week outside it (e.g. today, before S2 starts) opens the semester's first week
  const wsI = x.wIndex(ws);
  if (!(wsI >= x.winIdx[0] && wsI <= x.winIdx[x.winIdx.length - 1])) ws = x.weeks[x.winIdx[0]];
  f.week = ws;
  const we = addDays(ws, 4);
  const S = ttStats(x);
  // stage 2 starts only when someone builds the timetable (or chooses to start empty) for this semester
  const started = S.items.some(it => it.xo.inWin) || !!(((d.timetable || {}).started || {})[x.win.id]);
  if (!started) return ttStagePanel(x);
  const week = S.items.filter(it => it.start <= we && it.end >= ws);
  const activeOffs = x.offs.filter(o => o.term && isDate(o.term.start) && o.term.start <= we && o.term.end >= ws);
  const batchesNow = [...new Map(activeOffs.map(o => [o.b.id, o.b])).values()].sort((a, b) => a.id.localeCompare(b.id));
  const secOpts = [];
  batchesNow.forEach(b => { for (let k = 1; k <= secOf(b, st); k++) secOpts.push([b.id + '|' + k, secCode(b, k)]); });
  const opts = f.by === 'room' ? d.rooms.filter(r => r.type !== 'meeting').map(r => [r.id, `${r.id} · ${r.name || t('rt_' + r.type)}`])
    : f.by === 'trainer' ? d.trainers.filter(tr => tr.status === 'active').sort((a, b) => a.name.localeCompare(b.name)).map(tr => [tr.id, tr.name])
      : f.by === 'batch' ? batchesNow.map(b => [b.id, b.name]) : secOpts;
  if (f.by !== 'rooms' && f.sel !== 'all' && !opts.some(([v]) => v === f.sel)) f.sel = (opts[0] || [''])[0];
  const pass = it => f.sel === 'all' || (f.by === 'section' ? it.secKey === f.sel : f.by === 'room' ? it.e.room === f.sel : f.by === 'trainer' ? it.trainer === f.sel : it.xo.b.id === f.sel);
  const shown = week.filter(pass);
  const breakWeek = x.isBreak[x.wIndex(ws)];
  const conflictsNow = week.filter(it => S.bad.has(it.e.id)).length;
  const head = `<section class="panel"><div class="panel-h tt-bar">
      <div class="row" style="gap:6px"><button class="btn sm" data-act="tt.week" data-v="-1">${AR() ? '›' : '‹'} ${t('prev_week')}</button><button class="btn sm ${ws === sundayOf(x.today) ? 'primary' : ''}" data-act="tt.week" data-v="0">${t('this_week')}</button><button class="btn sm" data-act="tt.week" data-v="1">${t('next_week')} ${AR() ? '‹' : '›'}</button>
        <span class="muted num" style="font-size:12.5px">${fmtD(ws, 'long')} → ${fmtD(we, 'long')}</span></div>
      <div class="grow"></div>
      ${seg('tt.by', f.by, [['section', t('view_section')], ['room', t('view_room')], ['trainer', t('view_trainer')], ['batch', t('view_batch')], ['rooms', t('view_rooms')]])}
      ${f.by !== 'rooms' ? `<select class="input sm" data-chg="tt.sel" aria-label="${t('view_' + f.by)}">${opt('all', t('all'), f.sel)}${opts.map(([v, l]) => opt(v, l, f.sel)).join('')}</select>` : ''}
    </div>
    <div class="panel-h tt-stats">
      <span>${t('scheduled')} <b class="num">${S.have}/${S.need}</b> ${t('hpw')}</span>
      <span class="${S.bad.size ? 'is-bad' : ''}">${t('conflicts')} <b class="num">${S.bad.size}</b></span>
      <span class="muted">${esc(x.win.name)}</span><div class="grow"></div>
      <button class="btn sm primary" data-act="tt.auto">${IC.bolt}${t('auto_schedule')}</button>
      <button class="btn sm ghost danger" data-act="tt.clear" ${S.any ? '' : 'disabled'}>${t('clear_tt')}</button>
    </div>
    <div class="panel-h tt-hint">${IC.info}<span>${t('tt_drag_hint')}</span></div>
    ${breakWeek ? `<div class="panel-b"><div class="banner">${IC.calendar}<div>${t('break_week')}</div></div></div>` : ''}
    ${conflictsNow ? `<div class="panel-b"><div class="banner bad">${IC.alert}<div>${t('al_ttc_t', { n: conflictsNow })} · ${t('al_ttc_m')}</div></div></div>` : ''}`;
  const tray = ttTray(x, f, ws, we);
  if (f.by === 'rooms') return `<div class="stack">${head}<div class="tbl-wrap" data-keep="ttrooms">${roomsBoard(x, week, S.bad, ws, periods)}</div></section>${tray}</div>`;
  const cell = (dd, p) => {
    const here = shown.filter(it => it.e.day === dd && p >= it.e.p && p < it.e.p + it.e.len);
    return here.map(it => {
      const b = it.xo.b, room = d.rooms.find(r => r.id === it.e.room);
      return `<button type="button" class="tt-item ${S.bad.has(it.e.id) ? 'bad' : ''} ${it.e.locked ? 'locked' : ''}" data-act="tt.edit" data-v="${it.e.id}" data-tt="${it.e.id}" data-off="${p - it.e.p}"
        data-tip="${esc(`${it.xo.c.code} ${it.xo.c.name} · ${t('k_' + it.e.kind)} · ${secCode(b, it.e.sec)} · ${it.e.room} · ${it.trainer ? tName(it.trainer) : t('no_trainer')} · ${ttTime(st, it.e.p, it.e.len)}`)}">
        <b>${esc(it.xo.c.code)}</b><span class="tt-sec">${esc(secCode(b, it.e.sec))}</span>
        <small>${esc(it.e.room)}${room && room.capacity && room.capacity < Math.ceil(b.trainees / Math.max(1, it.xo.req)) ? ' ⚠' : ''} · ${t('k_' + it.e.kind)}</small>
        ${f.by !== 'trainer' ? `<small class="tt-tr">${esc(it.trainer ? tName(it.trainer) : t('no_trainer'))}</small>` : ''}</button>`;
    }).join('');
  };
  const grid = `<div class="tbl-wrap"><table class="ttg"><thead><tr><th>${t('time')}</th>${TT_DAYS.map(dd => `<th>${esc(dayLabel(ws, dd))}</th>`).join('')}</tr></thead>
    <tbody>${periods.map((pp, p) => `<tr><th><b>${t('period_n', { n: p + 1 })}</b><span>${esc(pp.start)} – ${esc(pp.end)}</span></th>${TT_DAYS.map(dd => { const c = cell(dd, p); return `<td class="${c ? 'has' : ''} ${p + 1 >= ttRules(st).lateFrom ? 'late' : ''}" data-day="${dd}" data-p="${p}">${c}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  return `<div class="stack">${head}${shown.length || !S.any ? grid : `<div class="panel-b"><div class="empty">${t('tt_empty')}</div></div>${grid}`}</section>${tray}</div>`;
};
// before stage 2: where the hours stand for this semester, and the two ways to start the timetable
function ttStagePanel(x) {
  const rd = readiness(x), gap = Math.max(0, rd.req - rd.asg), over = x.kpi.overN;
  const line = (cls, icon, txt) => `<div class="tt-stage-l ${cls}">${icon}<span>${txt}</span></div>`;
  return `<div class="stack"><section class="panel tt-stage"><div class="panel-b stack" style="gap:16px">
    <div class="row" style="gap:12px"><span class="tt-stage-n">2</span><div><h2>${t('tt_stage_t')}</h2>
      <div class="muted" style="font-size:13px;max-width:72ch">${esc(t('tt_stage_m', { p: x.win.name, s: SC().name }))}</div></div></div>
    <div class="stack" style="gap:6px">
      ${gap ? line('warn', IC.alert, esc(t('tt_hours_gap', { n: gap, r: rd.req }))) : line('ok', IC.check || IC.info, esc(t('tt_hours_ok', { r: rd.req })))}
      ${over ? line('warn', IC.alert, esc(t('tt_hours_over', { n: over }))) : ''}</div>
    <div class="row" style="gap:10px">
      <button class="btn lg primary" data-act="tt.build">${IC.bolt}${t('tt_build')}</button>
      <button class="btn lg" data-act="tt.start">${t('tt_start_empty')}</button>
      ${gap || over ? `<button class="btn lg ghost" data-act="go" data-v="assign">${t('tt_go_hours')}</button>` : ''}</div>
    <div class="muted" style="font-size:12.5px">${t('tt_build_d')}</div>
  </div></section></div>`;
}
// sessions the timetable still lacks for this week and selection, as draggable blocks (at most 2 periods each)
function ttTray(x, f, ws, we) {
  const offs = x.offs.filter(o => o.inWin && o.term && isDate(o.term.start) && o.term.start <= we && o.term.end >= ws);
  const trOf = n => sectionTrainers(n.xo.o, n.xo.req)[n.sec - 1] || null;
  const pass = n => f.sel === 'all' || f.by === 'rooms' ? true
    : f.by === 'section' ? n.xo.b.id + '|' + n.sec === f.sel : f.by === 'trainer' ? trOf(n) === f.sel
      : f.by === 'batch' ? n.xo.b.id === f.sel : f.by === 'room' ? n.xo.o.rooms.includes(f.sel) : true;
  const blocks = [];
  ttNeeds(x, offs).filter(n => n.hours > n.have && pass(n)).forEach(n => { let h = n.hours - n.have; while (h > 0) { const len = Math.min(2, h); blocks.push({ n, len }); h -= len; } });
  const hrs = sum(blocks.map(b => b.len)), MAX = 60;
  const chips = blocks.slice(0, MAX).map(({ n, len }) => {
    const tr = trOf(n);
    return `<button type="button" class="tt-chip" data-act="tt.place" data-v="${esc(`${n.xo.o.id}|${n.sec}|${n.kind}|${len}`)}" data-need="${esc(`${n.xo.o.id}|${n.sec}|${n.kind}|${len}`)}" data-off="0"
      data-tip="${esc(`${n.xo.c.code} ${n.xo.c.name} · ${secCode(n.xo.b, n.sec)} · ${t('k_' + n.kind)} · ${len} ${t('periods')} · ${tr ? tName(tr) : t('no_trainer')}`)}">
      <b>${esc(n.xo.c.code)}</b><span>${esc(secCode(n.xo.b, n.sec))}</span><small>${t('k_' + n.kind)} · ${len}h</small></button>`;
  }).join('');
  return `<section class="panel tt-tray" data-drop="tray"><div class="panel-h"><h2>${t('tray_t')}</h2><span class="pill ${hrs ? 'warn' : 'ok'} num">${hrs} ${t('hpw')}</span><span class="hint">${blocks.length ? t('tray_d') : t('tray_empty')}</span></div>
    <div class="panel-b"><div class="tt-chips">${chips}${blocks.length > MAX ? `<span class="muted" style="font-size:12.5px">${esc(t('tray_more', { n: blocks.length - MAX }))}</span>` : ''}</div>
    <div class="tt-tray-drop">${t('tray_drop')}</div></div></section>`;
}
function roomsBoard(x, week, bad, ws, periods) {
  const d = x.d, nP = periods.length;
  const rooms = d.rooms.filter(r => r.type !== 'meeting' && r.active !== false).sort((a, b) => (a.location !== 'RPI') - (b.location !== 'RPI') || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
  const at = new Map();
  week.forEach(it => { for (let p = it.e.p; p < it.e.p + it.e.len; p++) { const k = it.e.room + '|' + it.e.day + '|' + p; (at.get(k) || at.set(k, []).get(k)).push(it); } });
  const head = `<tr><th rowspan="2" class="rb-room">${t('room')}</th>${TT_DAYS.map(dd => `<th colspan="${nP}" class="rb-day">${esc(dayLabel(ws, dd))}</th>`).join('')}<th rowspan="2">${t('usage')}</th></tr>
    <tr>${TT_DAYS.map(() => periods.map((_, p) => `<th class="rb-p">${p + 1}</th>`).join('')).join('')}</tr>`;
  let group = '';
  const rows = rooms.map(r => {
    let used = 0;
    const cells = TT_DAYS.map(dd => periods.map((_, p) => {
      const arr = at.get(r.id + '|' + dd + '|' + p) || [];
      const at3 = `data-room="${esc(r.id)}" data-day="${dd}" data-p="${p}"`;
      if (!arr.length) return `<td class="rb-c${p === 0 ? ' d0' : ''} ${p + 1 >= ttRules(x.st).lateFrom ? 'late' : ''}" ${at3} data-tip="${esc(`${r.id} · ${weekdayName(dd)} · ${t('period_n', { n: p + 1 })} ${periods[p].start} · ${t('free')}`)}"></td>`;
      used++;
      const isBad = arr.length > 1 || arr.some(it => bad.has(it.e.id));
      return `<td class="rb-c busy${p === 0 ? ' d0' : ''} ${isBad ? 'bad' : ''}" ${at3} data-act="tt.edit" data-v="${arr[0].e.id}" data-tt="${arr[0].e.id}" data-off="${p - arr[0].e.p}" data-tip="${esc(arr.map(it => `${it.xo.c.code} · ${secCode(it.xo.b, it.e.sec)} · ${it.trainer ? tName(it.trainer) : t('no_trainer')}`).join(' / ') + ` · ${weekdayName(dd)} ${periods[p].start}`)}"></td>`;
    }).join('')).join('');
    const g = r.location + ' · ' + t('rtp_' + r.type);
    const gh = g !== group ? `<tr class="group"><td colspan="${2 + nP * TT_DAYS.length}">${esc(g)}</td></tr>` : '';
    group = g;
    const cap = nP * TT_DAYS.length;
    return gh + `<tr><td class="rb-room"><button type="button" class="linkish" data-act="tt.room" data-v="${esc(r.id)}"><b>${esc(r.id)}</b></button><div class="sub">${esc(r.name || '')} · ${r.capacity}</div></td>${cells}<td class="n">${ubar(used, cap)}</td></tr>`;
  }).join('');
  return `<table class="rboard"><thead>${head}</thead><tbody>${rows}</tbody></table>
    <div class="legend" style="padding:10px 16px"><span><i class="rb-l busy"></i>${t('busy')}</span><span><i class="rb-l"></i>${t('free')}</span><span><i class="rb-l bad"></i>${t('conflicts')}</span><span><i class="rb-l late"></i>${t('late_periods')}</span></div>`;
}
function ttEditForm(eid) {
  const x = X(), d = x.d, st = x.st, periods = ttPeriods(st);
  const e = d.timetable.entries.find(z => z.id === eid);
  const it = ttModel(x).find(i => i.e.id === eid);
  if (!e || !it) return;
  const b = it.xo.b, sugg = ttSuggest(x, e);
  const kindType = (offSessions(x, it.xo).find(s => s.kind === e.kind) || {}).type;
  const cand = ttRooms(d, it.xo, kindType || x.roomType.get(e.room));
  const roomOpts = [[t('ideal_rooms'), cand.list], [t('og_other'), d.rooms.filter(r => r.type !== 'meeting' && !cand.list.includes(r.id)).map(r => r.id)]];
  openModal({
    title: `${t('move_session')} · ${it.xo.c.code}`,
    body: `<div class="stack" style="gap:12px">
      <div class="tt-info"><b>${esc(it.xo.c.code)} · ${esc(it.xo.c.name)}</b><span>${esc(secCode(b, e.sec))} · ${t('k_' + e.kind)} · ${e.len} ${t('periods')}</span><span>${esc(it.trainer ? tName(it.trainer) : t('no_trainer'))} · ${fmtR(it.start, it.end)}</span></div>
      <div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <label class="field"><span>${t('day')}</span><select class="input" name="day">${TT_DAYS.map(dd => opt(dd, weekdayName(dd), e.day)).join('')}</select></label>
        <label class="field"><span>${t('start_period')}</span><select class="input" name="p">${periods.map((pp, p) => p + e.len <= periods.length ? opt(p, `${p + 1} · ${pp.start}`, e.p) : '').join('')}</select></label>
        <label class="field"><span>${t('room')}</span><select class="input" name="room">${roomOpts.map(([g, ids]) => ids.length ? `<optgroup label="${esc(g)}">${ids.map(id => opt(id, `${id} · ${(d.rooms.find(r => r.id === id) || {}).capacity || ''}`, e.room)).join('')}</optgroup>` : '').join('')}</select></label>
      </div>
      <div id="ttClash" class="tt-clash"></div>
      ${sugg.length ? `<div><div class="eyebrow" style="margin-bottom:6px">${t('suggestions')}</div><div class="chips">${sugg.map(s => `<button type="button" class="chip sugg" data-sugg="${s.day}|${s.p}|${esc(s.rid)}">${esc(weekdayName(s.day))} · ${ttTime(st, s.p, e.len)} · ${esc(s.rid)}</button>`).join('')}</div></div>` : ''}
      <label class="row" style="gap:8px"><input type="checkbox" name="locked" ${e.locked ? 'checked' : ''}>${t('lock_session')}</label>
      <div><button type="button" class="btn sm ghost danger" data-act="tt.del" data-v="${e.id}">${IC.trash}${t('unschedule')}</button></div></div>`,
    onOpen: f => {
      const check = () => {
        const day = +f.day.value, p = +f.p.value, room = f.room.value;
        const idx = ttIndex(ttModel(x), e.id), term = { start: it.start, end: it.end }, out = [];
        const desc = o => `${o.xo.c.code} ${secCode(o.xo.b, o.e.sec)} ${ttTime(st, o.e.p, o.e.len)}`;
        const r = idx.clash('r:' + room, day, p, e.len, term); if (r) out.push(t('clash_room', { r: room, w: desc(r) }));
        const tr = it.trainer && idx.clash('t:' + it.trainer, day, p, e.len, term); if (tr) out.push(t('clash_trainer', { w: desc(tr) }));
        const sc = idx.clash('s:' + it.secKey, day, p, e.len, term); if (sc) out.push(t('clash_section', { w: desc(sc) }));
        const el = f.querySelector('#ttClash');
        el.className = 'tt-clash ' + (out.length ? 'bad' : 'ok');
        el.innerHTML = out.length ? out.map(m => `<div>⚠ ${esc(m)}</div>`).join('') : `<div>✓ ${t('no_conflict')} · ${ttTime(st, p, e.len)}</div>`;
      };
      ['day', 'p', 'room'].forEach(n => f[n].addEventListener('change', check));
      f.querySelectorAll('[data-sugg]').forEach(btn => btn.addEventListener('click', () => { const [dd, p, rid] = btn.dataset.sugg.split('|'); f.day.value = dd; f.p.value = p; f.room.value = rid; check(); }));
      check();
    },
    onOk: f => {
      const day = +f.day.value, p = +f.p.value, room = f.room.value, locked = !!f.locked.checked;
      op(t('lg_edit', { x: `${it.xo.c.code} ${secCode(b, e.sec)}` }), dd => {
        const q = dd.timetable.entries.find(z => z.id === eid);
        Object.assign(q, { day, p, room, locked });
        return { sev: 'ok', title: t('session_moved', { c: it.xo.c.code, s: secCode(b, e.sec) }), lines: [`${weekdayName(day)} · ${ttTime(st, p, e.len)} · ${room}`] };
      });
    },
  });
}
function ttAutoForm() {
  const x = X();
  openModal({
    title: t('auto_schedule'), narrow: true, ok: t('auto_schedule'),
    body: `<div class="mcards">
      <label class="mcard on"><input type="radio" name="mode" value="fill" checked><b>${t('tt_mode_fill')}</b><span>${t('tt_mode_fill_d')}</span></label>
      <label class="mcard"><input type="radio" name="mode" value="rebuild"><b>${t('tt_mode_rebuild')}</b><span>${t('tt_mode_rebuild_d')}</span></label></div>
      <p class="muted" style="font-size:12.5px;margin:10px 0 0">${t('tt_rules_note', { p: esc(x.win.name), m: ttRules(x.st).maxPerDay, l: ttRules(x.st).lateFrom })}</p>`,
    onOpen: f => f.querySelectorAll('.mcard').forEach(c => c.addEventListener('click', () => { f.querySelectorAll('.mcard').forEach(z => z.classList.toggle('on', z === c)); })),
    onOk: f => { ttRunAuto(new FormData(f).get('mode') || 'fill'); },
  });
}
function ttRunAuto(mode) {
  op(t('auto_schedule'), dd => {
    const r = autoTimetable(dd, mode);
    dd.timetable.started = Object.assign({}, dd.timetable.started, { [UI.win]: true });
    const groups = {};
    r.failed.forEach(bk => { const k = `${bk.xo.b.name} ${bk.xo.c.code}`; groups[k] = (groups[k] || 0) + bk.len; });
    const lines = [t('tt_done', { a: r.placed })];
    if (r.failed.length) lines.push(t('tt_failed', { n: sum(r.failed.map(bk => bk.len)), c: Object.entries(groups).slice(0, 8).map(([k, v]) => `${k} (${v})`).join('، ') }));
    return { sev: r.failed.length ? 'warn' : 'ok', title: t('tt_title_done'), lines };
  });
}

/* ---------- drag and drop: move a session to another day, period or room; clashes show while dragging */
// what is dragged: a session already in the timetable, or a block from the "not scheduled yet" tray
function ttSubject(x, src) {
  const items = ttModel(x);
  const typeOf = (xo, kind, room) => (offSessions(x, xo).find(s => s.kind === kind) || { type: x.roomType.get(room) || 'classroom' }).type;
  if (src.dataset.tt) {
    const it = items.find(i => i.e.id === src.dataset.tt);
    if (!it) return null;
    return { id: it.e.id, xo: it.xo, sec: it.e.sec, kind: it.e.kind, len: it.e.len, day: it.e.day, p: it.e.p, room: it.e.room, trainer: it.trainer,
      secKey: it.secKey, term: { start: it.start, end: it.end }, type: typeOf(it.xo, it.e.kind, it.e.room), idx: ttIndex(items, it.e.id), items };
  }
  const [oid, sec, kind, len] = String(src.dataset.need || '').split('|');
  const xo = x.offs.find(o => o.o.id === oid);
  if (!xo || !xo.term) return null;
  return { id: null, xo, sec: +sec, kind, len: +len, day: null, p: null, room: null, trainer: sectionTrainers(xo.o, xo.req)[+sec - 1] || null,
    secKey: xo.b.id + '|' + sec, term: { start: xo.term.start, end: xo.term.end }, type: typeOf(xo, kind, null), idx: ttIndex(items), items };
}
// can the subject start at (day, p)? In a given room (rooms board), or keeping its room / taking the first free suitable one (grid)
function ttFit(x, sub, day, p, fixedRoom) {
  if (p < 0 || p + sub.len > ttPeriods(x.st).length) return null;
  const desc = o => `${o.xo.c.code} ${secCode(o.xo.b, o.e.sec)} ${ttTime(x.st, o.e.p, o.e.len)}`;
  const busy = rid => sub.idx.clash('r:' + rid, day, p, sub.len, sub.term);
  const why = [];
  const sc = sub.idx.clash('s:' + sub.secKey, day, p, sub.len, sub.term);
  if (sc) why.push(t('clash_section', { w: desc(sc) }));
  const tc = sub.trainer && sub.idx.clash('t:' + sub.trainer, day, p, sub.len, sub.term);
  if (tc) why.push(t('clash_trainer', { w: desc(tc) }));
  let room = fixedRoom || sub.room;
  if (fixedRoom) { const r = busy(fixedRoom); if (r) why.push(t('clash_room', { r: fixedRoom, w: desc(r) })); }
  else if (!room || busy(room)) {
    const cand = ttRooms(x.d, sub.xo, sub.type).list, free = cand.find(rid => !busy(rid));
    if (free) room = free;
    else { const r = room && busy(room); why.push(r ? t('clash_room', { r: room, w: desc(r) }) : t('no_free_room')); room = room || cand[0] || ''; }
  }
  // changed = the room was switched automatically because the session's own room is taken (not a room the user chose)
  return { ok: !why.length, room, changed: !fixedRoom && !!sub.room && room !== sub.room, why };
}
function ttApplyMove(sub, day, p, f) {
  const st = X().st, code = sub.xo.c.code, s = secCode(sub.xo.b, sub.sec);
  if (sub.id && day === sub.day && p === sub.p && f.room === sub.room) return;
  const lines = [`${weekdayName(day)} · ${ttTime(st, p, sub.len)} · ${f.room}`];
  if (f.changed) lines.push(t('moved_room_changed', { a: sub.room, b: f.room }));
  f.why.forEach(w => lines.push('⚠ ' + w));
  const title = !sub.id ? t('session_added', { c: code, s }) : f.ok ? t('session_moved', { c: code, s }) : t('session_clash_t', { c: code });
  op(t('lg_edit', { x: `${code} ${s}` }), dd => {
    dd.timetable = dd.timetable || { entries: [] };
    if (sub.id) {
      const q = dd.timetable.entries.find(z => z.id === sub.id);
      if (!q) return false;
      Object.assign(q, { day, p, room: f.room });
    } else dd.timetable.entries.push({ id: uid('t'), oid: sub.xo.o.id, sec: sub.sec, kind: sub.kind, len: sub.len, day, p, room: f.room, locked: false });
    return { sev: f.ok ? 'ok' : 'warn', title, lines };
  });
}
// a tray block clicked instead of dragged: put it at the best clash-free time and room
function ttPlaceBest(v) {
  const x = X(), sub = ttSubject(x, { dataset: { need: v } });
  if (!sub) return;
  const cand = ttRooms(x.d, sub.xo, sub.type), nP = ttPeriods(x.st).length;
  const same = o => o.secKey === sub.secKey && o.start <= sub.term.end && sub.term.start <= o.end;
  const ctx = { rules: ttRules(x.st), R: new Map(x.d.rooms.map(r => [r.id, r])), size: Math.ceil(sub.xo.b.trainees / Math.max(1, sub.xo.req)),
    secDayLoad: dd => sum(sub.items.filter(o => same(o) && o.e.day === dd).map(o => o.e.len)),
    sameCourseDay: dd => (sub.items.some(o => same(o) && o.e.day === dd && o.xo.c.code === sub.xo.c.code) ? 1 : 0) };
  let best = null, bs = Infinity;
  for (const day of TT_DAYS) for (let p = 0; p + sub.len <= nP; p++) {
    if (sub.idx.clash('s:' + sub.secKey, day, p, sub.len, sub.term) || (sub.trainer && sub.idx.clash('t:' + sub.trainer, day, p, sub.len, sub.term))) continue;
    for (const rid of cand.list) {
      if (sub.idx.clash('r:' + rid, day, p, sub.len, sub.term)) continue;
      const sc = ttScore(ctx, day, p, sub.len, rid, cand);
      if (sc < bs) { bs = sc; best = { day, p, rid }; }
    }
  }
  if (!best) return toast(t('no_free_slot'));
  ttApplyMove(sub, best.day, best.p, { ok: true, room: best.rid, changed: false, why: [] });
}
let TTD = null, TTD_NOCLICK = 0;
function ttDragBegin() {
  const x = X(), sub = ttSubject(x, TTD.src);
  if (!sub) return false;
  Object.assign(TTD, { sub, started: true, fits: new Map(), over: null, span: [] });
  $$('#view td[data-day]').forEach(td => {
    const f = ttFit(x, sub, +td.dataset.day, +td.dataset.p - TTD.off, td.dataset.room || null);
    TTD.fits.set(td, f);
    td.classList.add(!f ? 'dz-no' : !f.ok ? 'dz-bad' : f.changed ? 'dz-alt' : 'dz-ok');
  });
  TTD.src.classList.add('tt-src');
  try { TTD.src.setPointerCapture(TTD.pid); } catch (e) { /* the pointer may already be gone */ }
  document.body.classList.add('tt-dragging');
  const g = document.createElement('div');
  g.className = 'tt-ghost';
  g.innerHTML = `<b>${esc(sub.xo.c.code)} · ${esc(secCode(sub.xo.b, sub.sec))}</b><span>${t('k_' + sub.kind)} · ${sub.len} ${t('periods')} · ${esc(sub.trainer ? tName(sub.trainer) : t('no_trainer'))}</span><div class="st"></div>`;
  document.body.appendChild(g);
  TTD.ghost = g;
  return true;
}
function ttDragMove(ev) {
  const g = TTD.ghost, tip = $('#tip');
  if (tip) tip.hidden = true;
  g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px';
  const under = document.elementFromPoint(ev.clientX, ev.clientY);
  const td = under ? under.closest('#view td[data-day]') : null;
  const tray = !td && under && TTD.sub.id ? under.closest('[data-drop="tray"]') : null;
  if (td !== TTD.over) {
    TTD.span.forEach(c => c.classList.remove('dz-hover'));
    TTD.span = [];
    TTD.over = td;
    const f = td && TTD.fits.get(td);
    if (f) {
      const day = td.dataset.day, p0 = +td.dataset.p - TTD.off, room = td.dataset.room;
      for (let q = p0; q < p0 + TTD.sub.len; q++) {
        const c = $(room ? `#view td[data-room="${CSS.escape(room)}"][data-day="${day}"][data-p="${q}"]` : `#view td[data-day="${day}"][data-p="${q}"]:not([data-room])`);
        if (c) { c.classList.add('dz-hover'); TTD.span.push(c); }
      }
    }
  }
  $$('.tt-tray.dz-hover').forEach(el => { if (el !== tray) el.classList.remove('dz-hover'); });
  if (tray) tray.classList.add('dz-hover');
  const f = td && TTD.fits.get(td), stEl = g.querySelector('.st');
  if (f) {
    const day = +td.dataset.day, p0 = +td.dataset.p - TTD.off;
    stEl.className = 'st ' + (f.ok ? 'ok' : 'bad');
    stEl.textContent = f.ok ? `${f.room !== TTD.sub.room ? t('dz_room', { r: f.room }) : t('dz_free')} · ${weekdayName(day)} ${ttTime(X().st, p0, TTD.sub.len)}` : `${t('dz_clash')}: ${f.why[0]}`;
  } else { stEl.className = 'st'; stEl.textContent = tray ? t('tray_drop') : ''; }
  // keep the target in view
  const edge = 56;
  if (ev.clientY < edge) window.scrollBy(0, -16); else if (ev.clientY > innerHeight - edge) window.scrollBy(0, 16);
  const wrap = under ? under.closest('.tbl-wrap') : null;
  if (wrap) { const r = wrap.getBoundingClientRect(); if (ev.clientX < r.left + edge) wrap.scrollLeft -= 16; else if (ev.clientX > r.right - edge) wrap.scrollLeft += 16; }
}
function ttDragEnd() {
  if (!TTD) return;
  if (TTD.started) {
    $$('#view td[data-day]').forEach(td => td.classList.remove('dz-ok', 'dz-alt', 'dz-bad', 'dz-no', 'dz-hover'));
    $$('.tt-tray.dz-hover').forEach(el => el.classList.remove('dz-hover'));
    if (TTD.src) TTD.src.classList.remove('tt-src');
    if (TTD.ghost) TTD.ghost.remove();
    document.body.classList.remove('tt-dragging');
  }
  TTD = null;
}
document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || UI.route !== 'timetable' || TTD) return;
  const src = e.target.closest('#view [data-tt], #view [data-need]');
  if (src) TTD = { src, x0: e.clientX, y0: e.clientY, pid: e.pointerId, off: +(src.dataset.off || 0), started: false };
});
document.addEventListener('pointermove', e => {
  if (!TTD || e.pointerId !== TTD.pid) return;
  if (!TTD.started) {
    if (Math.hypot(e.clientX - TTD.x0, e.clientY - TTD.y0) < 8) return;
    if (!ttDragBegin()) { TTD = null; return; }
  }
  e.preventDefault();
  ttDragMove(e);
}, { passive: false });
document.addEventListener('pointerup', e => {
  if (!TTD || e.pointerId !== TTD.pid) return;
  if (!TTD.started) { TTD = null; return; }
  TTD_NOCLICK = Date.now() + 400;
  const { sub, over, fits, off } = TTD;
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const onTray = !over && sub.id && under && under.closest('[data-drop="tray"]');
  ttDragEnd();
  const f = over && fits.get(over);
  if (f) ttApplyMove(sub, +over.dataset.day, +over.dataset.p - off, f);
  else if (onTray) commit(t('unschedule'), d => { d.timetable.entries = d.timetable.entries.filter(z => z.id !== sub.id); });
});
document.addEventListener('pointercancel', () => ttDragEnd());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && TTD && TTD.started) { TTD_NOCLICK = Date.now() + 400; ttDragEnd(); } });
document.addEventListener('click', e => { if (Date.now() < TTD_NOCLICK) { e.stopPropagation(); e.preventDefault(); } }, true);

/* ============================================================ 9. overlays: modal, confirm, toast, tooltip */
let MODAL_OPENER = null;
function openModal({ title, body, wide, narrow, ok = t('save'), danger, onOk, onOpen, sticky, focus }) {
  const host = $('#modalHost');
  if (!host.innerHTML) MODAL_OPENER = document.activeElement;
  host.innerHTML = `<div class="scrim" ${sticky ? '' : 'data-act="modal.scrim"'}><form class="modal ${wide ? 'wide' : ''} ${narrow ? 'narrow' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${sticky ? 'data-sticky="1"' : ''} novalidate>
    <div class="modal-h"><h2>${esc(title)}</h2>${sticky ? '' : `<button type="button" class="btn sm icon ghost" data-act="modal.close" aria-label="${t('close')}">${IC.x}</button>`}</div>
    <div class="modal-b">${body}</div><div class="modal-err" role="alert" style="color:var(--bad);padding:0 18px 8px;font-size:12.5px"></div>
    <div class="modal-f">${sticky ? '' : `<button type="button" class="btn" data-act="modal.close">${t('cancel')}</button>`}<button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(ok)}</button></div></form></div>`;
  $$('.shell, .skip').forEach(n => n.setAttribute('inert', ''));
  const form = $('form', host);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const err = onOk ? onOk(form) : null;
    if (typeof err === 'string') { $('.modal-err', host).textContent = err; return; }
    closeModal();
  });
  if (onOpen) onOpen(form);
  const first = (focus && $(focus, form)) || (danger ? $('[data-act="modal.close"]', form) : $('input:not([type=hidden]):not([type=checkbox]),select,textarea', form));
  (first || $('button[type=submit]', form)).focus();
}
function closeModal() {
  $('#modalHost').innerHTML = '';
  $$('[inert]').forEach(n => n.removeAttribute('inert'));
  const o = MODAL_OPENER;
  MODAL_OPENER = null;
  if (!o || o === document.body) return;
  if (document.contains(o)) { o.focus(); return; }
  // the page was redrawn: find the same control again
  const act = o.dataset && o.dataset.act, v = o.dataset && o.dataset.v;
  const again = act && $(`[data-act="${CSS.escape(act)}"]${v ? `[data-v="${CSS.escape(v)}"]` : ''}`);
  if (again) again.focus(); else { const view = $('#view'); if (view) view.focus(); }
}
function confirmBox(msg, onYes, { ok = t('yes_del'), danger = true } = {}) {
  openModal({ title: t('confirm'), narrow: true, body: `<p style="margin:0">${esc(msg)}</p>`, ok, danger, onOk: () => { onYes(); } });
}
function toast(msg, ms = 3200) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function notify(r) {
  if (!r || r === true) return;
  const el = document.createElement('div');
  const sev = r.sev || 'ok';
  el.className = `toast rich ${sev}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="toast-ic">${sevIcon(sev)}</div><div class="toast-body"><b>${esc(r.title)}</b>${(r.lines || []).filter(Boolean).map(l => `<div>${esc(l)}</div>`).join('')}</div>
    <div class="toast-acts">${r.action ? `<button type="button" class="tact" data-act="${r.action[0]}" data-v="${esc(r.action[1])}">${esc(r.action[2])}</button>` : ''}${r.noUndo ? '' : `<button type="button" data-act="undo">${t('undo')}</button>`}<button type="button" class="tx" aria-label="${t('close')}">×</button></div>`;
  el.querySelector('.tx').addEventListener('click', () => el.remove());
  const host = $('#toasts');
  host.appendChild(el);
  while (host.children.length > 3) host.firstChild.remove();
  // stays while the pointer is on it; longer when it offers an action
  let timer;
  const arm = ms => { clearTimeout(timer); timer = setTimeout(() => el.remove(), ms); };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => arm(4000));
  el.addEventListener('focusin', () => clearTimeout(timer));
  arm(r.action ? 16000 : 10000);
}
function op(label, fn) {
  const r = commit(label, fn);
  if (r && r !== true) {
    notify(r);
    const lg = D().log[0];
    if (lg) { lg.msg = r.title || lg.msg; lg.detail = (r.lines || []).join(' · '); save(); }
  }
  return r;
}
function addTrainerForm(oid) {
  const x = X(), off = x.offs.find(z => z.o.id === oid);
  if (!off) return;
  const a = off.r ? off.r.a : 0, z = off.r ? off.r.z : -1;
  const used = new Set(off.o.splits.map(s => s.trainer));
  const others = off.o.splits.filter(s => !s.locked).length;
  const sug = off.missing > 0 ? off.missing : Math.max(1, Math.floor(off.req / (others + 1)));
  openModal({
    title: t('add_trainer_t', { c: `${off.c.code} · ${off.b.name} ${t('sN', { n: off.o.sem })}` }), narrow: true, ok: t('add'),
    body: `<div class="stack" style="gap:12px">
      <label class="field"><span>${t('trainers')}</span><select class="input" name="tid">${trainerOptions(x, off, null, a, z, used)}</select></label>
      ${fieldNum('k', t('give_sections') + ` (${off.asg}/${off.req})`, sug, `min="1" max="${Math.max(1, off.req)}"`)}
      <p class="muted" style="font-size:12.5px;margin:0">${t('add_hint')}</p></div>`,
    onOk: f => {
      const fd = new FormData(f), tid = fd.get('tid');
      if (!tid) return t('required');
      op(t('lg_split', { c: off.c.code, b: off.b.id }), d => opAddTrainer(d, oid, tid, Math.max(1, Math.round(num(fd.get('k'), sug)))));
    },
  });
}
function tipHTML(el) {
  const x = X();
  if (el.dataset.hm) {
    const [id, si] = el.dataset.hm.split('|'); const i = +si;
    const tr = x.T.get(id);
    if (!tr) return '';
    if (x.isBreak[i]) return `<b>${esc(tr.name)}</b><br>${esc(x.weekLabel(i))}<br>${t('tip_break')}`;
    const its = x.items.get(id).filter(it => it.x.r && i >= it.x.r.a && i <= it.x.r.z);
    const tot = x.load.get(id)[i];
    return `<b>${esc(tr.name)}</b> · ${esc(t('tip_week', { d: fmtD(x.weeks[i], 'long') }))}<br>` +
      its.map(it => `<div class="r"><span>${esc(it.x.b.name)} · ${esc(it.x.c.code)} × ${it.s.sections}</span><span>${fmtN(it.hrs)}</span></div>`).join('') +
      `<div class="r" style="border-top:1px solid #2c4a45;margin-top:4px;padding-top:4px"><span>${t('tip_total')} / ${t('tip_max')}</span><span>${fmtN(tot)} / ${tr.maxLoad}</span></div>`;
  }
  if (el.dataset.dp) {
    const [dp, si] = el.dataset.dp.split('|'); const i = +si;
    return `<b>${esc(deptName(dp))}</b> · ${esc(x.weekLabel(i))}<div class="r"><span>${t('tip_dept')}</span><span>${fmtN(x.deptDemand[dp][i])}</span></div><div class="r"><span>${t('tip_unf')}</span><span>${fmtN(x.deptUnf[dp][i])}</span></div><div class="r"><span>${t('tip_cap')}</span><span>${fmtN(x.deptCap[dp])}</span></div>`;
  }
  return esc(el.dataset.tip).replace(/\n/g, '<br>');
}

/* ============================================================ 10. forms */
const fieldText = (name, label, val = '', extra = '') => `<label class="field"><span>${label}</span><input class="input" name="${name}" value="${esc(val)}" ${extra}></label>`;
const fieldNum = (name, label, val = '', extra = '') => `<label class="field"><span>${label}</span><input class="input" type="number" step="any" name="${name}" value="${esc(val)}" ${extra}></label>`;
const fieldSel = (name, label, opts, val, extra = '') => `<label class="field"><span>${label}</span><select class="input" name="${name}" ${extra}>${opts.map(([v, l]) => opt(v, l, val)).join('')}</select></label>`;
function checklist(name, groups, selected, filterId) {
  return `<input class="input sm" placeholder="${t('filter_list')}" data-filter="${filterId}" style="margin-bottom:6px;width:100%">
    <div class="checklist" id="${filterId}">${groups.map(([g, items]) => items.length ? `<div class="grp">${esc(g)}</div>` + items.map(([v, l]) => `<label data-txt="${esc((v + ' ' + l).toLowerCase())}"><input type="checkbox" name="${name}" value="${esc(v)}" ${selected.includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('') : '').join('')}</div>`;
}
const trainerGroups = d => d.departments.map(dp => [deptName(dp.id), d.trainers.filter(x => x.dept === dp.id && x.status !== 'inactive').map(x => [x.id, x.name])])
  .concat([[t('st_inactive'), d.trainers.filter(x => x.status === 'inactive').map(x => [x.id, x.name])]]);
const roomGroups = d => ['classroom', 'lab', 'workshop'].map(ty => [t('rtp_' + ty), d.rooms.filter(r => r.type === ty).map(r => [r.id, `${r.id} · ${r.name || ''}`])]);

function trainerForm(id) {
  const d = D(), tr = d.trainers.find(x => x.id === id);
  const isNew = !tr;
  const v = tr || { id: '', name: '', dept: 'TT', email: '', major: '', tasks: '', maxLoad: d.settings.maxLoad, status: 'active', notes: '' };
  openModal({
    title: isNew ? t('new_trainer') : t('edit_trainer'),
    body: `<div class="form-grid">
      ${fieldText('name', t('name'), v.name, 'required')}${fieldText('id', t('trainer_id'), v.id, isNew ? 'required dir="ltr"' : 'readonly dir="ltr"')}
      ${fieldSel('dept', t('dept'), d.departments.map(dp => [dp.id, deptName(dp.id)]), v.dept)}
      ${fieldSel('status', t('status'), ['active', 'vacancy', 'inactive'].map(s => [s, t('st_' + s)]), v.status)}
      ${fieldNum('maxLoad', t('max_load') + ' (' + t('hpw') + ')', v.maxLoad, 'min="0"')}${fieldText('email', t('email'), v.email, 'dir="ltr"')}
      ${fieldText('major', t('major'), v.major)}${fieldText('tasks', t('tasks'), v.tasks)}
      <label class="field full"><span>${t('notes')}</span><textarea class="input" name="notes" rows="2">${esc(v.notes || '')}</textarea></label></div>
      <details class="adv" ${v.maxPreps || v.availFrom || v.availTo || v.noAuto || v.limitNote ? 'open' : ''}><summary>${t('advanced')}</summary><div class="form-grid">
        ${fieldNum('maxPreps', t('max_courses'), v.maxPreps ?? '', `min="1" max="10" placeholder="${(d.settings.smart || {}).maxPreps || 4}"`)}
        ${fieldText('limitNote', t('limit_note'), v.limitNote || '', `placeholder="${t('note_ph')}" autocomplete="off"`)}
        <label class="field"><span>${t('avail_from')}</span><input class="input" type="date" dir="ltr" name="availFrom" value="${v.availFrom || ''}"></label>
        <label class="field"><span>${t('avail_to')}</span><input class="input" type="date" dir="ltr" name="availTo" value="${v.availTo || ''}"></label>
        <label class="field full"><span class="row" style="gap:8px"><input type="checkbox" name="noAuto" ${v.noAuto ? 'checked' : ''}>${t('manual_only')}</span><small>${t('manual_only_d')}</small></label>
      </div></details>
      ${isNew ? '' : `<div class="row" style="margin-top:14px"><button type="button" class="btn danger" data-act="trainer.del" data-v="${esc(v.id)}">${IC.trash}${t('del')}</button></div>`}`,
    onOk: f => {
      const fd = new FormData(f);
      const name = String(fd.get('name')).trim(), nid = String(fd.get('id') || '').trim() || name.replace(/\s+/g, '.');
      if (!name) return t('required');
      if (isNew && d.trainers.some(x => x.id.toLowerCase() === nid.toLowerCase())) return t('id_exists');
      commit(t(isNew ? 'lg_add' : 'lg_edit', { x: name }), dd => {
        const rec = isNew ? { id: nid } : dd.trainers.find(x => x.id === id);
        const mp = String(fd.get('maxPreps') || '').trim(), af = fd.get('availFrom'), at = fd.get('availTo');
        Object.assign(rec, {
          name, dept: fd.get('dept'), status: fd.get('status'), maxLoad: num(fd.get('maxLoad'), dd.settings.maxLoad), email: String(fd.get('email')).trim(), major: fd.get('major'), tasks: fd.get('tasks'), notes: fd.get('notes'),
          maxPreps: mp ? Math.max(1, Math.round(num(mp, 4))) : null, availFrom: isDate(af) ? af : '', availTo: isDate(at) ? at : '', noAuto: !!fd.get('noAuto'), limitNote: String(fd.get('limitNote') || '').trim(),
        });
        if (isNew) dd.trainers.push(rec);
      });
    },
  });
}
function qualsForm(id) {
  const d = D(), tr = d.trainers.find(x => x.id === id);
  const rows = d.programs.map(pg => `<div class="grp">${esc(pg.id)}</div>` + d.courses.filter(c => c.program === pg.id).map(c => `<div class="qrow" data-txt="${esc((c.code + ' ' + c.name).toLowerCase())}">
      <span class="mono"><b>${esc(c.code)}</b></span><span>${esc(c.name)}</span>
      <label><input type="checkbox" name="q" value="${esc(c.code)}" ${c.qualified.includes(id) ? 'checked' : ''}>${t('qualified')}</label>
      <label><input type="checkbox" name="p" value="${esc(c.code)}" ${(c.preferred || []).includes(id) ? 'checked' : ''}>★ ${t('preferred')}</label></div>`).join('')).join('');
  openModal({
    title: `${t('edit_quals')} · ${tr.name}`, wide: true,
    body: `<p class="muted" style="margin:0 0 8px;font-size:12.5px">${t('quals_hint')}</p><input class="input sm" placeholder="${t('filter_list')}" data-filter="qList" style="margin-bottom:6px;width:100%"><div class="qtable" id="qList">${rows}</div>`,
    onOk: f => {
      const fd = new FormData(f), q = fd.getAll('q'), pf = fd.getAll('p');
      commit(t('lg_edit', { x: tr.name + ' · ' + t('qualifications') }), dd => {
        dd.courses.forEach(c => {
          const wantQ = q.includes(c.code) || pf.includes(c.code), wantP = pf.includes(c.code);
          c.qualified = c.qualified.filter(z => z !== id); if (wantQ) c.qualified.push(id);
          c.preferred = (c.preferred || []).filter(z => z !== id); if (wantP) c.preferred.push(id);
        });
      });
    },
  });
}
function courseForm(code) {
  const d = D(), c = d.courses.find(x => x.code === code);
  const isNew = !c;
  const v = c || { code: '', name: '', program: UI.planProg || d.programs[0].id, sem: 1, lec: 0, lab: 0, ws: 0, tut: 0, contact: 0, credit: 0, prereq: '', dept: 'TT', kind: 'Required', qualified: [], rooms: [] };
  openModal({
    title: isNew ? t('new_course') : `${t('edit_course')} · ${v.code}`, wide: true,
    body: `<div class="form-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      ${fieldText('code', t('code'), v.code, (isNew ? 'required' : 'readonly') + ' dir="ltr"')}<div class="full" style="grid-column:span 3">${fieldText('name', t('course_name'), v.name, 'required')}</div>
      ${fieldSel('program', t('program'), d.programs.map(p => [p.id, p.id]), v.program)}${fieldNum('sem', t('sem'), v.sem, 'min="1"')}
      ${fieldSel('dept', t('dept'), d.departments.map(dp => [dp.id, deptName(dp.id)]), v.dept)}${fieldText('prereq', t('prereq'), v.prereq, 'dir="ltr"')}
      ${fieldNum('lec', t('k_L'), v.lec, 'min="0" data-sumh')}${fieldNum('lab', t('k_LB'), v.lab, 'min="0" data-sumh')}${fieldNum('ws', t('k_W'), v.ws, 'min="0" data-sumh')}${fieldNum('tut', t('k_T'), v.tut, 'min="0" data-sumh')}
      <label class="field"><span>${t('contact')}</span><input class="input" name="contact" type="number" step="any" value="${v.contact}" readonly><small>${t('contact_auto')}</small></label>${fieldNum('credit', t('credit'), v.credit, 'min="0"')}
    </div>
    <div class="grid g2" style="margin-top:14px"><div><div class="eyebrow" style="margin-bottom:6px">${t('qualified')}</div>${checklist('q', trainerGroups(d), v.qualified, 'cqList')}
        <div class="eyebrow" style="margin:12px 0 6px">★ ${t('preferred_tr')}</div>${checklist('p', trainerGroups(d), v.preferred || [], 'cpList')}</div>
      <div><div class="eyebrow" style="margin-bottom:6px">${t('pref_rooms')}</div>${checklist('r', roomGroups(d), v.rooms, 'crList')}</div></div>`,
    onOpen: f => {
      const upd = () => { f.contact.value = ['lec', 'lab', 'ws', 'tut'].reduce((s, k) => s + num(f[k].value), 0); };
      $$('[data-sumh]', f).forEach(i => i.addEventListener('input', upd));
    },
    onOk: f => {
      const fd = new FormData(f);
      const cd = String(fd.get('code')).trim().toUpperCase().replace(/\s+/g, '');
      if (!cd || !String(fd.get('name')).trim()) return t('required');
      if (isNew && d.courses.some(x => x.code === cd)) return t('id_exists');
      commit(t(isNew ? 'lg_add' : 'lg_edit', { x: cd }), dd => {
        const rec = isNew ? { code: cd } : dd.courses.find(x => x.code === code);
        const h = k => num(fd.get(k));
        Object.assign(rec, {
          name: String(fd.get('name')).trim(), program: fd.get('program'), sem: Math.max(1, Math.round(h('sem'))), dept: fd.get('dept'), prereq: String(fd.get('prereq')).toUpperCase(),
          lec: h('lec'), lab: h('lab'), ws: h('ws'), tut: h('tut'), credit: h('credit'), kind: rec.kind || 'Required',
          qualified: [...new Set([...fd.getAll('q'), ...fd.getAll('p')])], preferred: fd.getAll('p'), rooms: fd.getAll('r'),
        });
        rec.contact = rec.lec + rec.lab + rec.ws + rec.tut || h('contact');
        if (isNew) dd.courses.push(rec);
      });
    },
  });
}
function batchForm(id) {
  const d = D(), b = d.batches.find(x => x.id === id);
  const isNew = !b;
  const v = b || { id: '', name: '', program: d.programs[0].id, trainees: 200, location: 'RPI', status: 'planned', sections: null, terms: {} };
  const first = (v.terms[1] || {}).start || nextSunday(todayISO());
  openModal({
    title: isNew ? t('new_batch') : `${t('edit_batch')} · ${v.name}`,
    body: `<div class="form-grid">
      ${fieldText('name', t('name'), v.name, 'required placeholder="ELM 39" dir="ltr"')}
      ${fieldSel('program', t('program'), d.programs.map(p => [p.id, `${p.id} · ${AR() ? p.nameAr : p.name}`]), v.program, isNew ? '' : 'disabled')}
      ${fieldNum('trainees', t('trainees'), v.trainees, 'min="0" required')}
      ${fieldNum('sections', t('sections_auto', { n: d.settings.sectionSize }), v.sections ?? '', `min="1" placeholder="${t('required_auto')}"`)}
      ${fieldSel('location', t('location'), [['RPI', 'RPI'], ['SEP', 'SEP'], ['TBD', 'TBD']].concat(['RPI', 'SEP', 'TBD'].includes(v.location) ? [] : [[v.location, v.location]]), v.location)}
      ${fieldSel('status', t('status'), ['active', 'planned', 'graduated'].map(s => [s, t('bs_' + s)]), v.status)}
      ${isNew ? `<label class="field"><span>${t('first_start')}</span><input class="input" type="date" dir="ltr" name="start" value="${first}" required><small>${t('regen_hint', { w: d.settings.termWeeks, g: d.settings.gapWeeks })}</small></label>
      <label class="field" style="align-self:center"><span><input type="checkbox" name="gen" checked> ${t('gen_first')}</span></label>` : ''}
    </div>`,
    onOk: f => {
      const fd = new FormData(f);
      const name = String(fd.get('name')).trim();
      if (!name) return t('required');
      const nid = isNew ? name.replace(/\s+/g, '').toUpperCase() : id;
      if (isNew && d.batches.some(x => x.id === nid)) return t('id_exists');
      if (isNew && !isDate(fd.get('start'))) return t('bad_date');
      op(t(isNew ? 'lg_add' : 'lg_edit', { x: name }), dd => {
        const rec = isNew ? { id: nid, program: fd.get('program'), terms: {} } : dd.batches.find(x => x.id === id);
        const oldSecs = isNew ? 0 : secOf(rec, dd.settings);
        const secs = String(fd.get('sections')).trim();
        Object.assign(rec, { name, trainees: Math.max(0, Math.round(num(fd.get('trainees')))), sections: secs ? Math.max(1, Math.round(num(secs))) : null, location: fd.get('location'), status: fd.get('status') });
        if (isNew) {
          const prog = dd.programs.find(p => p.id === rec.program) || { semesters: 4 };
          rec.terms = cascadeTerms(fd.get('start'), prog.semesters, dd.settings);
          dd.batches.push(rec);
          if (fd.get('gen')) genFromPlan(dd, rec.id, 1);
          UI.selTerm = termKey(rec.id, 1);
          return true;
        }
        const newSecs = secOf(rec, dd.settings);
        const lines = reconcileBatch(dd, rec.id);
        if (newSecs === oldSecs && !lines.length) return true;
        return { sev: lines.length ? 'warn' : 'ok', title: t('batch_resized', { b: name, a: oldSecs, c: newSecs }), lines };
      });
    },
  });
}
function regenForm(id) {
  const d = D(), b = d.batches.find(x => x.id === id);
  const prog = d.programs.find(p => p.id === b.program) || { semesters: 4 };
  openModal({
    title: `${t('regen_dates')} · ${b.name}`, narrow: true,
    body: `<label class="field"><span>${t('first_start')}</span><input class="input" type="date" dir="ltr" name="start" value="${(b.terms[1] || {}).start || nextSunday(todayISO())}" required><small>${t('regen_hint', { w: d.settings.termWeeks, g: d.settings.gapWeeks })}</small></label>`,
    onOk: f => {
      const s = new FormData(f).get('start');
      if (!isDate(s)) return t('bad_date');
      commit(t('lg_dates', { x: b.name }), dd => { dd.batches.find(x => x.id === id).terms = cascadeTerms(s, Math.max(prog.semesters, Object.keys(b.terms).length), dd.settings); });
    },
  });
}
function roomForm(id) {
  const d = D(), r = d.rooms.find(x => x.id === id);
  const isNew = !r;
  const v = r || { id: '', name: '', type: 'classroom', capacity: 25, ideal: 25, location: 'RPI', active: true, features: {} };
  openModal({
    title: isNew ? t('new_room') : `${t('edit_room')} · ${v.id}`,
    body: `<div class="form-grid">
      ${fieldText('id', t('room_code'), v.id, (isNew ? 'required' : 'readonly') + ' dir="ltr"')}${fieldText('name', t('name'), v.name)}
      ${fieldSel('type', t('type'), ['classroom', 'lab', 'workshop', 'meeting'].map(ty => [ty, t('rt_' + ty)]), v.type)}${fieldText('location', t('location'), v.location, 'dir="ltr"')}
      ${fieldNum('capacity', t('seats'), v.capacity, 'min="0"')}${fieldNum('ideal', t('ideal_size'), v.ideal, 'min="0"')}
      <div class="field full"><span>${t('features')}</span><div class="row">${['projector', 'pc', 'clock', 'speakers'].map(f => `<label class="row" style="gap:5px"><input type="checkbox" name="f_${f}" ${v.features && v.features[f] ? 'checked' : ''}>${t('f_' + f)}</label>`).join('')}
        <label class="row" style="gap:5px"><input type="checkbox" name="active" ${v.active !== false ? 'checked' : ''}>${t('st_active')}</label></div></div></div>`,
    onOk: f => {
      const fd = new FormData(f);
      const rid = String(fd.get('id')).trim().toUpperCase();
      if (!rid) return t('required');
      if (isNew && d.rooms.some(x => x.id === rid)) return t('id_exists');
      commit(t(isNew ? 'lg_add' : 'lg_edit', { x: rid }), dd => {
        const rec = isNew ? { id: rid } : dd.rooms.find(x => x.id === id);
        Object.assign(rec, {
          name: fd.get('name'), type: fd.get('type'), location: String(fd.get('location')).trim() || 'RPI', capacity: num(fd.get('capacity')), ideal: num(fd.get('ideal')), active: !!fd.get('active'),
          features: { projector: !!fd.get('f_projector'), pc: !!fd.get('f_pc'), clock: !!fd.get('f_clock'), speakers: !!fd.get('f_speakers') },
        });
        if (isNew) dd.rooms.push(rec);
      });
    },
  });
}
function offerRoomsForm(oid) {
  const d = D(), o = d.offerings.find(x => x.id === oid);
  openModal({
    title: `${t('edit_rooms')} · ${o.course}`, wide: true,
    body: `<div class="grid g2"><div><div class="eyebrow" style="margin-bottom:6px">${t('ideal_rooms')}</div>${checklist('r', roomGroups(d), o.rooms, 'orA')}</div>
      <div><div class="eyebrow" style="margin-bottom:6px">${t('backup_rooms')}</div>${checklist('b', roomGroups(d), o.backup, 'orB')}</div></div>`,
    onOk: f => {
      const fd = new FormData(f);
      commit(t('lg_split', { c: o.course, b: o.batch }), dd => { const q = dd.offerings.find(x => x.id === oid); q.rooms = fd.getAll('r'); q.backup = fd.getAll('b'); });
    },
  });
}
function addOfferingForm() {
  const d = D(), { b: bid, s: sem } = parseKey(UI.selTerm);
  const b = d.batches.find(x => x.id === bid);
  const have = new Set(d.offerings.filter(o => o.batch === bid && o.sem === sem).map(o => o.course));
  const list = d.courses.filter(c => !have.has(c.code)).sort((a, c) => (a.program !== b.program) - (c.program !== b.program) || a.sem - c.sem || a.code.localeCompare(c.code));
  openModal({
    title: `${t('add_course')} · ${termLabel(b, sem)}`, narrow: true,
    body: fieldSel('course', t('pick_course'), list.map(c => [c.code, `${c.code} · ${c.name} (${c.program} ${t('sN', { n: c.sem })})`]), list[0] && list[0].code),
    onOk: f => {
      const code = new FormData(f).get('course');
      const c = d.courses.find(x => x.code === code);
      if (!c) return t('required');
      commit(t('lg_add', { x: `${code} · ${b.name}` }), dd => { dd.offerings.push({ id: uid('o'), batch: bid, sem, course: code, contact: c.contact, required: null, splits: [], rooms: [...c.rooms], backup: [], online: 0, note: '' }); });
    },
  });
}
function copyFromForm() {
  const d = D(), { b: bid, s: sem } = parseKey(UI.selTerm);
  const b = d.batches.find(x => x.id === bid);
  const srcs = [];
  d.batches.forEach(bb => Object.keys(bb.terms).forEach(s => {
    if (bb.program === b.program && +s === sem && bb.id !== bid && d.offerings.some(o => o.batch === bb.id && o.sem === +s)) srcs.push([termKey(bb.id, +s), termLabel(bb, s)]);
  }));
  openModal({
    title: t('copy_from_t', { t: termLabel(b, sem) }), narrow: true,
    body: `${fieldSel('src', t('copy_src'), srcs, srcs[0] && srcs[0][0])}<p class="muted" style="font-size:12.5px">${t('copy_hint')}</p>`,
    onOk: f => {
      const src = parseKey(new FormData(f).get('src'));
      let n = 0;
      commit(t('lg_copy', { x: src.b }), dd => {
        const target = dd.batches.find(x => x.id === bid);
        const req = secOf(target, dd.settings);
        dd.offerings.filter(o => o.batch === src.b && o.sem === src.s).forEach(so => {
          let to = dd.offerings.find(o => o.batch === bid && o.sem === sem && o.course === so.course);
          if (!to) { to = { id: uid('o'), batch: bid, sem, course: so.course, required: null, note: '' }; dd.offerings.push(to); }
          Object.assign(to, { contact: so.contact, rooms: [...so.rooms], backup: [...so.backup], online: so.online, splits: clone(so.splits) });
          let total = sum(to.splits.map(s => s.sections));
          const need = to.required ?? req;
          while (total > need && to.splits.length) { const last = to.splits[to.splits.length - 1]; last.sections--; total--; if (last.sections <= 0) to.splits.pop(); }
          n++;
        });
      });
      toast(t('copy_done', { n }));
    },
  });
}
function scenarioNameForm(title, val, onOk) {
  openModal({ title, narrow: true, body: fieldText('name', t('plan_name'), String(val).slice(0, 200), 'required maxlength="200"'), onOk: f => { const n = String(new FormData(f).get('name')).trim().slice(0, 200); if (!n) return t('required'); onOk(n); } });
}

/* ============================================================ 11. export */
const CRC = (() => { const tb = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tb[n] = c >>> 0; } return tb; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const dosT = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosD = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [name, str] of files) {
    const data = enc.encode(str), nm = enc.encode(name), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, dosT, true); lh.setUint16(12, dosD, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), nm, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, dosT, true); ch.setUint16(14, dosD, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, nm.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), nm);
    offset += 30 + nm.length + data.length;
  }
  const cdSize = sum(central.map(c => c.length));
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function buildXlsx(sheets) {
  const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const col = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const files = [];
  sheets.forEach((sh, si) => {
    let w = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + (sh.layout ? '<sheetViews><sheetView workbookViewId="0"/></sheetViews>' : '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" xSplit="' + (sh.freezeCols || 0) + '" topLeftCell="' + col(sh.freezeCols || 0) + '2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>');
    const ncol = Math.max(1, ...sh.rows.map(r => r.length));
    const widths = Array.from({ length: ncol }, (_, ci) => Math.min(sh.layout ? 34 : 48, Math.max(6, ...sh.rows.slice(0, 400).map(r => String(r[ci] ?? '').length + 2))));
    w += '<cols>' + widths.map((wd, i) => `<col min="${i + 1}" max="${i + 1}" width="${wd}" customWidth="1"/>`).join('') + '</cols><sheetData>';
    sh.rows.forEach((row, ri) => {
      w += `<row r="${ri + 1}">`;
      row.forEach((v, ci) => {
        if (v === null || v === undefined || v === '') return;
        const ref = col(ci) + (ri + 1);
        const stl = ri === 0 && !sh.layout ? 1 : (sh.style && sh.style(ri, ci, v)) || 0;
        const s = stl ? ` s="${stl}"` : '';
        if (typeof v === 'number' && Number.isFinite(v)) w += `<c r="${ref}"${s}><v>${v}</v></c>`;
        else w += `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      });
      w += '</row>';
    });
    w += sh.layout ? '</sheetData></worksheet>' : `</sheetData><autoFilter ref="A1:${col(sh.rows[0].length - 1)}${sh.rows.length}"/></worksheet>`;
    files.push([`xl/worksheets/sheet${si + 1}.xml`, w]);
  });
  const names = sheets.map(s => s.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));
  files.unshift(
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.some(sh => !sh.layout) ? `<definedNames>${sheets.map((sh, i) => sh.layout ? '' : `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${x(names[i]).replace(/'/g, "''")}'!$A$1:$${col(sh.rows[0].length - 1)}$${sh.rows.length}</definedName>`).join('')}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0D5A54"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFBE1DE"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF3D1"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCF2E6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="5" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
  );
  return zipStore(files);
}
// Same layout as the Manpower Google Sheet tabs ("2026-2027 S2+ B38"): batches and totals, trainers with
// planned/actual hours and utilization, rooms, then one block per batch term with Instructor 1..n groups.
function manpowerSheet(d, win) {
  const x = derive(d, win.id), st = x.st, rows = [], kind = [];
  const push = (r, k = 0) => { rows.push(r); kind.push(k); };
  const cap1 = v => String(v || '').charAt(0).toUpperCase() + String(v || '').slice(1);
  const termIn = tm => isDate(tm.start) && isDate(tm.end) && tm.start <= win.end && tm.end >= win.start;
  const bs = d.batches.filter(b => b.status !== 'graduated' && Object.values(b.terms).some(termIn));
  const act = d.trainers.filter(tr => tr.status === 'active'), vac = d.trainers.filter(tr => tr.status === 'vacancy');
  const byDept = (list, dp) => list.filter(tr => tr.dept === dp).length;
  const activeT = sum(bs.filter(b => b.status === 'active').map(b => b.trainees)), plannedT = sum(bs.filter(b => b.status === 'planned').map(b => b.trainees));
  push([`Manpower ${win.name}`, '', `${win.start} → ${win.end}`], 5);
  push([]);
  const details = [['No# trainees', activeT, activeT + plannedT], ['No# trainers', act.length, act.length + vac.length], ['Technical trainers', byDept(act, 'TT'), byDept(act, 'TT') + byDept(vac, 'TT')],
    ['Common courses trainers', byDept(act, 'CC'), byDept(act, 'CC') + byDept(vac, 'CC')], ['EFL/ESL trainers', byDept(act, 'ESL'), byDept(act, 'ESL') + byDept(vac, 'ESL')],
    ['Trainer ratio to trainees', act.length ? r1(activeT / act.length) : 0, `${st.ratioMin}-${st.ratioMax}`]];
  push(['Batch', '# trainees', 'Section/s', 'Location', 'Status', '', 'Details', 'Actual', 'Planned'], 1);
  for (let i = 0; i < Math.max(bs.length, details.length); i++) {
    const b = bs[i], dt = details[i] || [];
    push([b ? b.name : '', b ? b.trainees : '', b ? secOf(b, st) : '', b ? b.location : '', b ? cap1(b.status) : '', '', dt[0] || '', dt[1] ?? '', dt[2] ?? '']);
  }
  push([]);
  const RR = d.rooms.filter(r => r.active !== false && r.type !== 'meeting');
  push(['Training premises', 'Active trainees #', 'Planned trainees #', 'Total expected trainees #', '', '', 'Building capacity', st.buildingCapacity], 1);
  const locs = [...new Set(bs.map(b => b.location))];
  const venues = [['# Training venues', RR.length], ['Labs', RR.filter(r => r.type === 'lab').length], ['Classrooms', RR.filter(r => r.type === 'classroom').length], ['Workshops', RR.filter(r => r.type === 'workshop').length]];
  for (let i = 0; i < Math.max(locs.length + 1, venues.length); i++) {
    const l = locs[i], a = l ? sum(bs.filter(b => b.location === l && b.status === 'active').map(b => b.trainees)) : '', pl = l ? sum(bs.filter(b => b.location === l && b.status === 'planned').map(b => b.trainees)) : '';
    const row = i < locs.length ? [l, a, pl, (a || 0) + (pl || 0)] : i === locs.length ? ['Total', activeT, plannedT, activeT + plannedT] : ['', '', '', ''];
    push([...row, '', '', ...(venues[i] || [])], i === locs.length ? 5 : 0);
  }
  push([]);
  // trainers (peak week inside the period = the hours they really carry) beside rooms
  const order = { CC: 0, ESL: 1, TT: 2 };
  const trs = act.slice().sort((a, b) => (order[a.dept] ?? 9) - (order[b.dept] ?? 9) || a.name.localeCompare(b.name));
  const items = ttModel(x), nSlots = ttPeriods(st).length * TT_DAYS.length;
  const listed = id => x.offs.filter(o => o.inWin && (o.o.rooms.includes(id) || o.o.backup.includes(id))).length;
  let busiest = null;
  x.winIdx.forEach(i => { const ws = x.weeks[i], we = addDays(ws, 4); const n = items.filter(it => it.start <= we && it.end >= ws).length; if (!busiest || n > busiest.n) busiest = { ws, we, n }; });
  const roomUse = id => (busiest ? sum(items.filter(it => it.e.room === id && it.start <= busiest.we && it.end >= busiest.ws).map(it => it.e.len)) : 0);
  push(['#', 'Instructors', 'Dept', 'Planned hours', 'Actual hours (peak week)', 'Actual hours after merged online', 'Instructor utilization', 'Online hours to be deducted', 'No# courses', '', 'Room', 'Name', 'Courses listing it', 'Timetable use (busiest week)', 'Capacity', 'Ideal'], 1);
  for (let i = 0; i < Math.max(trs.length, RR.length); i++) {
    const tr = trs[i], r = RR[i];
    let left = ['', '', '', '', '', '', '', '', ''];
    if (tr) {
      const sx = x.tstats.get(tr.id), pi = sx.pi; // peak week counted after online merge
      const full = pi >= 0 ? x.gross.get(tr.id)[pi] : 0;
      left = [i + 1, tr.name, tr.dept, tr.maxLoad, r1(full), r1(sx.peak), r1(sx.util), r1(full - sx.peak), sx.courses];
    }
    const right = r ? [r.id, r.name || '', listed(r.id), items.length ? `${roomUse(r.id)}/${nSlots}` : '', r.capacity, r.ideal] : [];
    push([...left, '', ...right]);
  }
  const fullAt = tr => { const pi = x.tstats.get(tr.id).pi; return pi >= 0 ? x.gross.get(tr.id)[pi] : 0; };
  push(['Total', '', '', sum(trs.map(tr => tr.maxLoad)), r1(sum(trs.map(fullAt))), r1(sum(trs.map(tr => x.tstats.get(tr.id).peak))), act.length ? r1(sum(trs.map(tr => x.tstats.get(tr.id).util)) / act.length) : 0], 5);
  push([]);
  // one block per batch term running in the period, like the sheet
  const terms = [];
  d.batches.forEach(b => { if (b.status === 'graduated') return; Object.entries(b.terms).forEach(([sm, tm]) => { if (termIn(tm)) terms.push({ b, sem: +sm, tm }); }); });
  terms.sort((p1, p2) => p1.b.program.localeCompare(p2.b.program) || p2.sem - p1.sem || p1.b.id.localeCompare(p2.b.id));
  for (const tm of terms) {
    const offs = x.offs.filter(o => o.b.id === tm.b.id && o.o.sem === tm.sem).sort((p1, p2) => p1.c.code.localeCompare(p2.c.code));
    if (!offs.length) continue;
    const secs = secOf(tm.b, st), good = offs.every(o => o.asg === o.req);
    const groups = Math.max(5, ...offs.map(o => o.o.splits.length + (o.missing ? 1 : 0)));
    push([tm.b.name, `Semester ${tm.sem}`, `${tm.tm.start} → ${tm.tm.end}`, 'Section No#', secs, good ? 'Good' : 'Missing'], 5);
    push(['Course Code', 'Course Name', ...Array.from({ length: groups }, (_, g) => ['Section/s', 'Contact Hours', 'Total Contact H.', `Instructor ${g + 1}`]).flat(), 'Ideal training venue', 'Emergency training venue', 'Online classes', 'Hour distribution'], 1);
    for (const o of offs) {
      const c = o.c, h = v => fmtN(num(v)); // as the sheet: the study plan's split (its VLOOKUP), not rescaled
      const dist = `${h(c.lec)}L-${h(c.lab)}LB-${h(c.ws)}W${h(c.tut)}T`;
      const gs = o.o.splits.map(sp => [sp.sections, o.o.contact, sp.sections * o.o.contact, tName(sp.trainer)]);
      if (o.missing) gs.push([o.missing, o.o.contact, o.missing * o.o.contact, '(no trainer)']);
      while (gs.length < groups) gs.push(['', '', '', '']);
      push([c.code, c.name, ...gs.flat(), o.o.rooms.join(', '), o.o.backup.join(', '), o.o.online ? `${o.o.online}O-${dist}` : dist, dist]);
    }
    push(['', 'Total contact hours', '', sum(offs.map(o => o.o.contact))], 5);
    push([]);
  }
  return { name: win.name, rows, layout: true, style: (ri, ci, v) => (kind[ri] === 1 ? 1 : v === 'Missing' || v === '(no trainer)' ? 3 : v === 'Good' ? 4 : kind[ri] === 5 ? 5 : 0) };
}
async function download(blob, name) {
  if (ARTIFACT) {
    if (!DL) { toast(t('dl_unavailable')); return false; }
    try { await DL.save({ filename: name, data: blob }); toast(t('exported')); return true; } catch (e) {
      const c = e && e.code;
      if (c !== 'declined') toast(c === 'rate_limited' ? t('dl_busy') : t('dl_unavailable'));
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(t('exported'));
  return true;
}
function reportSheets() {
  const x = X(), d = x.d;
  const al = buildAlerts(x);
  const sumRows = [['Item', 'Value'],
    ['Plan', SC().name], ['Planning period', x.win.name], ['From', x.win.start], ['To', x.win.end], ['Generated', new Date().toISOString().slice(0, 16).replace('T', ' ')],
    ['Trainees at peak', x.kpi.traineesPeak], ['RPI trainees at peak', x.kpi.rpiPeak], ['Building capacity', x.st.buildingCapacity],
    ['Active trainers', x.kpi.activeN], ['Trainees per trainer', r1(x.kpi.ratio)], [`Target ratio`, `${x.st.ratioMin}-${x.st.ratioMax}`],
    ['Average utilization', r1(x.kpi.avgUtil * 100) + '%'], ['Trainers over capacity', x.kpi.overN], ['Sections without trainer', x.kpi.missing], ['Hiring need (trainers)', x.kpi.fte],
    ...x.deptRows.map(r => [`Dept ${r.dp.id}: trainers / capacity / peak demand / shortfall`, `${r.n} / ${r.cap} h / ${r1(r.peak)} h / +${r.fte}`]),
    ...x.roomRows.map(r => [`RPI ${r.ty}: rooms / weekly periods / peak demand`, `${r.sup.n} / ${r.sup.periods} / ${r1(r.peak)} (${Math.round(r.util * 100)}%)`]),
  ];
  const mp = [['#', 'Trainer', 'ID', 'Dept', 'Status', 'Weekly limit', 'Peak load (after online merge)', 'Peak week', 'Average', 'Utilization %', 'Courses', 'Sections', 'Extra tasks', 'Email']];
  d.trainers.forEach((tr, i) => { const s = x.tstats.get(tr.id); mp.push([i + 1, tr.name, tr.id, tr.dept, tr.status, tr.maxLoad, r1(s.peak), s.pi >= 0 && s.peak ? x.weeks[s.pi] : '', r1(s.avg), Math.round(s.util * 100), s.courses, s.sections, tr.tasks || '', tr.email || '']); });
  const maxSp = Math.max(1, ...x.offs.map(o => o.o.splits.length));
  const asg = [['Batch', 'Program', 'Semester', 'Term start', 'Term end', 'Course code', 'Course name', 'Dept', 'Contact h', 'Required sections', 'Assigned sections', 'Status',
    ...Array.from({ length: maxSp }, (_, i) => [`Instructor ${i + 1}`, `Sections ${i + 1}`, `Hours ${i + 1}`]).flat(), 'Ideal rooms', 'Backup rooms', 'Online h', 'In period']];
  x.offs.slice().sort((a, b) => a.b.id.localeCompare(b.b.id) || a.o.sem - b.o.sem || a.c.code.localeCompare(b.c.code)).forEach(o => {
    const sp = Array.from({ length: maxSp }, (_, i) => { const s = o.o.splits[i]; return s ? [tName(s.trainer), s.sections, s.sections * o.o.contact] : ['', '', '']; }).flat();
    asg.push([o.b.name, o.b.program, o.o.sem, o.term ? o.term.start : '', o.term ? o.term.end : '', o.c.code, o.c.name, o.c.dept, o.o.contact, o.req, o.asg, o.status === 'ok' ? 'Good' : o.status === 'missing' ? 'Missing' : 'Over', ...sp, o.o.rooms.join(', '), o.o.backup.join(', '), o.o.online, o.inWin ? 'Yes' : 'No']);
  });
  const wl = [['Trainer', 'Dept', 'Limit', ...x.winIdx.map(i => x.weeks[i] + (x.isBreak[i] ? ' (break)' : ''))]];
  d.trainers.filter(tr => tr.status === 'active' || x.winIdx.some(i => x.load.get(tr.id)[i])).forEach(tr => wl.push([tr.name, tr.dept, tr.maxLoad, ...x.winIdx.map(i => r1(x.load.get(tr.id)[i]))]));
  d.departments.forEach(dp => wl.push([`[${dp.id}] demand incl. unassigned`, dp.id, x.deptCap[dp.id], ...x.winIdx.map(i => r1(x.deptDemand[dp.id][i] + x.deptUnf[dp.id][i]))]));
  const maxS = Math.max(...d.batches.map(b => Object.keys(b.terms).length), 1);
  const bt = [['Batch', 'Program', 'Status', 'Location', 'Trainees', 'Sections', ...Array.from({ length: maxS }, (_, i) => [`S${i + 1} start`, `S${i + 1} end`]).flat()]];
  d.batches.forEach(b => bt.push([b.name, b.program, b.status, b.location, b.trainees, secOf(b, x.st), ...Array.from({ length: maxS }, (_, i) => { const tm = b.terms[i + 1] || {}; return [tm.start || '', tm.end || '']; }).flat()]));
  const pl = [['Program', 'Semester', 'Code', 'Course', 'Lecture', 'Lab', 'Workshop', 'Tutorial', 'Contact h', 'Credits', 'Prerequisite', 'Dept', 'Qualified trainers', 'Preferred rooms']];
  d.courses.slice().sort((a, b) => a.program.localeCompare(b.program) || a.sem - b.sem || a.code.localeCompare(b.code)).forEach(c => pl.push([c.program, c.sem, c.code, c.name, c.lec, c.lab, c.ws, c.tut, c.contact, c.credit, c.prereq || '', c.dept, c.qualified.map(tName).join(', '), c.rooms.join(', ')]));
  const rm = [['Room', 'Name', 'Type', 'Location', 'Seats', 'Ideal section', 'Projector', 'Instructor PC', 'Wall clock', 'Speakers', 'Active']];
  d.rooms.forEach(r => rm.push([r.id, r.name, r.type, r.location, r.capacity, r.ideal, ...['projector', 'pc', 'clock', 'speakers'].map(f => (r.features && r.features[f] ? 'Yes' : 'No')), r.active === false ? 'No' : 'Yes']));
  const alr = [['Severity', 'Title', 'Detail'], ...al.map(a => [a.sev === 'bad' ? 'Critical' : a.sev === 'warn' ? 'Warning' : 'Info', a.title, a.msg])];
  const utilStyle = (ri, ci, v) => (ci === 9 && typeof v === 'number' ? (v > 100 + num(x.st.overloadTolerance) ? 2 : v >= 95 ? 3 : 0) : 0);
  const loadStyle = (ri, ci, v) => { if (ci < 3 || typeof v !== 'number') return 0; const lim = wl[ri][2]; return lim && v > lim * x.tol ? 2 : 0; };
  const stStyle = (ri, ci, v) => (ci === 11 ? (v === 'Good' ? 4 : v === 'Missing' ? 3 : v === 'Over' ? 2 : 0) : 0);
  return [
    { name: 'Summary', rows: sumRows },
    { name: 'Manpower', rows: mp, style: utilStyle, freezeCols: 2 },
    { name: 'Assignments', rows: asg, style: stStyle, freezeCols: 6 },
    { name: 'Weekly load', rows: wl, style: loadStyle, freezeCols: 3 },
    { name: 'Batches & terms', rows: bt },
    { name: 'Study plan', rows: pl },
    { name: 'Rooms', rows: rm },
    { name: 'Alerts', rows: alr },
    { name: 'Timetable', rows: [['Batch', 'Section', 'Course', 'Kind', 'Day', 'Periods', 'Time', 'Room', 'Trainer', 'Term start', 'Term end', 'Locked'],
      ...ttModel(x).sort((a, b) => a.xo.b.id.localeCompare(b.xo.b.id) || a.e.sec - b.e.sec || a.e.day - b.e.day || a.e.p - b.e.p)
        .map(it => [it.xo.b.name, secCode(it.xo.b, it.e.sec), it.xo.c.code, it.e.kind, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'][it.e.day], `${it.e.p + 1}-${it.e.p + it.e.len}`, ttTime(x.st, it.e.p, it.e.len), it.e.room, it.trainer ? tName(it.trainer) : '', it.start, it.end, it.e.locked ? 'Yes' : ''])] },
  ];
}
async function copyText(txt, okMsg) {
  try { await navigator.clipboard.writeText(txt); toast(okMsg); } catch (e) {
    const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(okMsg); } catch (e2) { toast(t('copy_fail')); }
    ta.remove();
  }
}
// Restore a backup. On the shared website the backup's plans are added as new plans; nothing is replaced or deleted.
function restoreBackup(nd) {
  Object.values(nd.scenarios).forEach(sc => migrate(sc.data));
  if (window.__CLOUD__) {
    let n = 0;
    Object.values(nd.scenarios).forEach(sc => {
      const id = uid('r');
      DB.scenarios[id] = Object.assign({}, sc, { id, name: `${String(sc.name || '').slice(0, 170)} · ${t('restored_tag')}` });
      n++;
    });
    bump(); save(); render(); toast(t('restored_added', { n }), 6000);
    return;
  }
  DB = nd; UNDO.length = 0; REDO.length = 0; bump(); save(); render(); toast(t('restored'));
}
function pasteRestoreForm() {
  openModal({
    title: t('paste_backup'), ok: t('restore'),
    body: `<p class="muted" style="margin:0 0 8px;font-size:12.5px">${t('paste_hint')}</p><textarea class="input" name="json" rows="10" style="width:100%;font-family:var(--f-mono);font-size:12px" spellcheck="false" autocomplete="off" aria-label="${t('paste_backup')}"></textarea>`,
    onOk: f => {
      try {
        const nd = JSON.parse(String(new FormData(f).get('json') || ''));
        if (!nd || nd.v !== 1 || !nd.scenarios || !nd.scenarios[nd.active]) return t('bad_file');
        restoreBackup(nd);
      } catch (e) { return t('bad_file'); }
    },
  });
}
async function copyTSV(rows) {
  const txt = rows.map(r => r.map(v => String(v ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
  try { await navigator.clipboard.writeText(txt); toast(t('copied')); } catch (e) {
    const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(t('copied')); } catch (e2) { toast(t('copy_fail')); }
    ta.remove();
  }
}

/* ============================================================ 12. events */
const go = r => { location.hash = r; };
/* ============================================================ pull from the Manpower Google Sheet */
const SHEET_FILE = '1U0vKx37Y8VV2KFC2kR7uS7M4K-ULSbUnjSFyeUhEYts';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let MCP = null, PULLING = false;
function b64bytes(s) { const bin = atob(s.replace(/\s+/g, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
// The connector returns the file as base64 somewhere in its result (a resource block, a data field...): find the zip.
function findXlsx(v, depth = 0) {
  if (v == null || depth > 8) return null;
  if (typeof v === 'string') {
    const s = v.startsWith('data:') ? v.slice(v.indexOf(',') + 1) : v;
    return s.length > 200 && s.startsWith('UEsDB') ? b64bytes(s) : null;
  }
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (typeof v === 'object') for (const k of Object.keys(v)) { const r = findXlsx(v[k], depth + 1); if (r) return r; }
  return null;
}
function pickXlsx(msg) {
  openModal({ title: t('sheet_pull'), narrow: true, body: `${msg ? `<p style="margin:0 0 10px">${esc(msg)}</p>` : ''}<p class="muted" style="margin:0">${esc(t('pull_pick_q'))}</p>`,
    ok: t('pull_pick'), danger: false, onOk: () => { $('#xlsxIn').click(); } });
}
async function pullSheet() {
  if (PULLING) return;
  if (!MCP) return pickXlsx('');
  PULLING = true; renderTop();
  try {
    let modified = '';
    try {
      const m = await MCP.callTool('Google Drive', 'get_file_metadata', { fileId: SHEET_FILE, excludeContentSnippets: true }, { cache: false });
      modified = ((m && m.payload) || {}).modifiedTime || '';
    } catch (e) { if (!['tool_error', 'upstream_error', 'server_unavailable'].includes(e && e.code)) throw e; }
    const r = await MCP.callTool('Google Drive', 'download_file_content', { fileId: SHEET_FILE, exportMimeType: XLSX_MIME }, { cache: false });
    const bytes = findXlsx(r);
    if (!bytes) throw Object.assign(new Error('no .xlsx in the Drive answer'), { code: 'no_file' });
    await ingestXlsx(bytes, modified || new Date().toISOString());
  } catch (e) {
    pullFailed(e);
  } finally { PULLING = false; renderTop(); }
}
function pullFailed(e) {
  const c = e && e.code;
  const msg = c === 'needs_reauth' ? t('pull_e_auth')
    : ['server_not_connected', 'selection_required', 'server_not_found'].includes(c) ? t('pull_e_conn')
    : ['not_in_manifest', 'not_granted', 'approval_required', 'blocked_by_policy', 'consent_required', 'capability_disabled', 'capability_removed'].includes(c) ? t('pull_e_denied')
    : ['server_unavailable', 'rate_limited'].includes(c) ? t('pull_e_busy')
    : c === 'tool_error' ? t('pull_e_tool', { m: String(e.message || '').slice(0, 160) })
    : t('pull_e_file', { m: String((e && e.message) || e).slice(0, 160) });
  pickXlsx(msg); // whatever went wrong with Drive, a downloaded .xlsx still works
}
async function ingestXlsx(buf, modified) {
  const wb = await window.RPIExtract.readXlsx(buf);
  const { seed, plans } = window.RPIExtract.extractAll(wb, modified || '');
  const before = (SEED.meta || {}).version;
  SEED = seed;
  DB.liveSeed = seed;
  const base = sheetSync();
  const pl = addPlans(plans.map(p => ({ id: p.id, rev: p.rev, name: p.name, data: p.data })), '', { readd: true });
  keepSheetPlansOnly();
  bump(); save(); render();
  const d = fmtD(sheetDate(), 'long');
  const lines = [];
  if (base && base.updated) lines.push(t('pull_base'));
  if (base && base.kept) lines.push(t('pull_base_kept'));
  if (pl.added.length) lines.push(t('pull_added', { n: pl.added.join('، ') }));
  if (pl.updated.length) lines.push(t('pull_updated', { n: pl.updated.join('، ') }));
  const same = before === seed.meta.version && !pl.added.length && !pl.updated.length;
  const el = document.createElement('div');
  el.className = 'toast rich ok'; el.setAttribute('role', 'status');
  el.innerHTML = `<div class="toast-ic">${sevIcon('ok')}</div><div class="toast-body"><b>${esc(same ? t('pull_same', { d }) : t('pull_done', { d }))}</b>${lines.map(l => `<div>${esc(l)}</div>`).join('')}</div>
    <div class="toast-acts">${plans.length ? `<button type="button" class="tact" data-act="go" data-v="reports">${esc(t('scenarios'))}</button>` : ''}<button type="button" class="tx" aria-label="${t('close')}">×</button></div>`;
  $('#toasts').appendChild(el);
  el.querySelector('.tx').onclick = () => el.remove();
  setTimeout(() => el.remove(), 12000);
  return { base, plans: pl };
}

const findOff = id => D().offerings.find(o => o.id === id);
const offLabel = o => `${o.course} · ${o.batch} ${t('sN', { n: o.sem })}`;
const ACT = {
  go: el => go(el.dataset.v),
  undo, redo,
  lang: () => { UI.lang = AR() ? 'en' : 'ar'; saveUI(); render(); },
  theme: () => { UI.theme = UI.theme === 'auto' ? 'light' : UI.theme === 'light' ? 'dark' : 'auto'; saveUI(); render(); },
  term: el => { UI.selTerm = el.dataset.v; UI.drawer = null; saveUI(); if (UI.route !== 'assign') go('assign'); else render(); window.scrollTo({ top: 0 }); },
  trainer: el => { UI.drawer = { id: el.dataset.v }; renderDrawer(); },
  course: el => { const c = D().courses.find(x => x.code === el.dataset.v); if (c) { UI.planProg = c.program; saveUI(); } go('plan'); setTimeout(() => courseForm(el.dataset.v), 50); },
  'drawer.close': () => { UI.drawer = null; renderDrawer(); },
  'modal.close': () => { closeModal(); SM = null; PAL = null; },
  smart: el => openSmart(el.dataset.v || 'window'),
  'sm.scope': el => { SM.scope = el.dataset.v; runSmart(); },
  'sm.apply': () => applySmart(),
  'go.prefs': () => { closeModal(); SM = null; UI.prefTab = 'smart'; saveUI(); go('prefs'); },
  search: () => openSearch(),
  'pal.pick': el => pickPal(+el.dataset.i),
  skip: () => { const v = $('#view'); v.focus(); },
  'sheet.apply': () => confirmBox(t('sheet_apply_q'), () => {
    Object.values(DB.scenarios).filter(isSheetPlan).forEach(sc => { sc.data = seedData(); sc.fromSheet = true; sc.updated = new Date().toISOString(); });
    DB.basePending = false; UNDO.length = 0; REDO.length = 0; bump(); save(); render(); toast(t('sheet_applied'));
  }, { ok: t('sheet_apply'), danger: false }),
  'sheet.keep': () => { DB.basePending = false; save(); render(); },
  'sheet.pull': () => pullSheet(),
  'tt.week': el => { const v = +el.dataset.v, x = X(); UI.tt = UI.tt || {}; UI.tt.week = v === 0 ? sundayOf(x.today) : addDays(UI.tt.week || sundayOf(x.today), 7 * v); saveUI(); render(); },
  'tt.by': el => { UI.tt = UI.tt || {}; UI.tt.by = el.dataset.v; UI.tt.sel = null; saveUI(); render(); },
  'tt.edit': el => ttEditForm(el.dataset.v),
  'tt.del': el => { closeModal(); commit(t('unschedule'), d => { d.timetable.entries = d.timetable.entries.filter(z => z.id !== el.dataset.v); }); },
  'tt.auto': () => ttAutoForm(),
  'tt.build': () => ttRunAuto('fill'),
  'tt.start': () => commit(t('tt_start_empty'), d => { d.timetable = d.timetable || { entries: [] }; d.timetable.started = Object.assign({}, d.timetable.started, { [UI.win]: true }); }),
  'tt.place': el => ttPlaceBest(el.dataset.v),
  'tt.clear': () => {
    const x = X(), ids = new Set(x.offs.filter(o => o.inWin).map(o => o.o.id));
    confirmBox(t('tt_clear_q', { p: x.win.name }), () => commit(t('clear_tt'), d => {
      d.timetable.entries = d.timetable.entries.filter(e => !ids.has(e.oid) || e.locked);
      d.timetable.started = Object.assign({}, d.timetable.started, { [UI.win]: false }); // back to the stage-2 start screen
    }));
  },
  'tt.room': el => { UI.tt = UI.tt || {}; UI.tt.by = 'room'; UI.tt.sel = el.dataset.v; saveUI(); if (UI.route !== 'timetable') go('timetable'); else render(); },
  'tt.trainer': el => { UI.tt = UI.tt || {}; UI.tt.by = 'trainer'; UI.tt.sel = el.dataset.v; UI.drawer = null; renderDrawer(); saveUI(); if (UI.route !== 'timetable') go('timetable'); else render(); },
  'per.add': () => commit(t('lg_settings'), d => {
    const ps = ttPeriods(d.settings).map(q => ({ ...q })), last = ps[ps.length - 1];
    const mins = s2 => { const [h, mm] = s2.split(':').map(Number); return h * 60 + mm; }, hhmm = v => `${String(Math.floor(v / 60) % 24).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
    const st0 = mins(last.end) + 5; ps.push({ start: hhmm(st0), end: hhmm(st0 + 50) }); d.settings.periods = ps;
  }),
  'per.del': el => commit(t('lg_settings'), d => { const ps = ttPeriods(d.settings).map(q => ({ ...q })); ps.splice(+el.dataset.i, 1); d.settings.periods = ps; }),
  'pref.tab': el => { UI.prefTab = el.dataset.v; saveUI(); render(); },
  'lim.dept': el => { UI.lim = UI.lim || {}; UI.lim.dept = el.dataset.v; saveUI(); render(); },
  'lim.bulk': () => {
    const dep = $('#bulkDept').value, v = Math.max(0, Math.round(num($('#bulkVal').value, 25)));
    const ids = D().trainers.filter(tr => tr.status === 'active' && (dep === 'all' || tr.dept === dep)).map(tr => tr.id);
    confirmBox(t('bulk_q', { n: ids.length, v }), () => op(t('lg_settings'), d => {
      d.trainers.forEach(tr => { if (ids.includes(tr.id)) tr.maxLoad = v; });
      return { sev: 'ok', title: t('bulk_done', { n: ids.length, v }), lines: [] };
    }), { ok: t('apply'), danger: false });
  },
  'modal.scrim': (el, e) => { if (e.target === el) { closeModal(); SM = null; PAL = null; } },
  'tl.dept': el => { UI.tl.dept = el.dataset.v; saveUI(); render(); },
  'tl.range': el => { UI.tl.range = el.dataset.v; saveUI(); render(); },
  'tl.zoom': el => { UI.tl.zoom = +el.dataset.v; saveUI(); render(); },
  'tl.sort': el => { UI.tl.sort = el.dataset.v; saveUI(); render(); },
  'tr.dept': el => { UI.tr.dept = el.dataset.v; saveUI(); render(); },
  'plan.prog': el => { UI.planProg = el.dataset.v; saveUI(); render(); },
  // splits
  'sp.step': el => {
    const o = findOff(el.dataset.id); if (!o) return;
    const i = +el.dataset.i, cur = o.splits[i] ? o.splits[i].sections : 0;
    op(t('lg_split', { c: o.course, b: o.batch }), d => opSetSections(d, o.id, i, cur + (+el.dataset.v)));
  },
  'sp.del': el => { const o = findOff(el.dataset.id); op(t('lg_split', { c: o.course, b: o.batch }), d => opRemoveTrainer(d, o.id, +el.dataset.i)); },
  'sp.add': el => addTrainerForm(el.dataset.id),
  'sp.lock': el => {
    const o = findOff(el.dataset.id), i = +el.dataset.i;
    commit(t('lg_split', { c: o.course, b: o.batch }), d => { const sp = d.offerings.find(z => z.id === o.id).splits[i]; sp.locked = !sp.locked; });
  },
  'o.del': el => { const o = findOff(el.dataset.id); confirmBox(`${t('del')} ${offLabel(o)}?`, () => commit(t('lg_del', { x: offLabel(o) }), d => { d.offerings = d.offerings.filter(q => q.id !== o.id); })); },
  'o.add': () => addOfferingForm(),
  'room.rm': el => { const o = findOff(el.dataset.id); commit(t('lg_split', { c: o.course, b: o.batch }), d => { const q = d.offerings.find(z => z.id === o.id); q[el.dataset.f] = q[el.dataset.f].filter(r => r !== el.dataset.v); }); },
  'rooms.edit': el => offerRoomsForm(el.dataset.id),
  'auto.one': el => { const r = commit(t('lg_auto', { n: '' }), d => autoFill(d, [el.dataset.id])); if (r) toast(r.filled || r.left ? t('auto_done', { a: r.filled }) + (r.left ? ' ' + t('auto_left', { b: r.left }) : '') : t('auto_none'), 5000); },
  'auto.term': () => {
    const ids = D().offerings.filter(o => termKey(o.batch, o.sem) === UI.selTerm).map(o => o.id);
    const r = commit(t('lg_auto', { n: '' }), d => autoFill(d, ids));
    if (r) toast(t('auto_done', { a: r.filled }) + (r.left ? ' ' + t('auto_left', { b: r.left }) : ''), 6000);
  },
  'gen.plan': () => { const { b, s } = parseKey(UI.selTerm); commit(t('lg_gen', { x: `${b} ${t('sN', { n: s })}` }), d => { genFromPlan(d, b, s); }); },
  'copy.from': () => copyFromForm(),
  'tsv.term': () => {
    const x = X(); const rows = [['Course', 'Name', 'Contact h', 'Required', 'Assigned', 'Trainer', 'Sections', 'Hours', 'Rooms']];
    x.offs.filter(o => o.key === UI.selTerm).forEach(o => { if (!o.o.splits.length) rows.push([o.c.code, o.c.name, o.o.contact, o.req, o.asg, '', '', '', o.o.rooms.join(', ')]); o.o.splits.forEach((s, i) => rows.push([i ? '' : o.c.code, i ? '' : o.c.name, i ? '' : o.o.contact, i ? '' : o.req, i ? '' : o.asg, tName(s.trainer), s.sections, s.sections * o.o.contact, i ? '' : o.o.rooms.join(', ')])); });
    copyTSV(rows);
  },
  'tsv.manpower': () => copyTSV(reportSheets()[1].rows),
  'tsv.assign': () => copyTSV(reportSheets()[2].rows),
  'tsv.weekly': () => copyTSV(reportSheets()[3].rows),
  'import.paste': () => pasteRestoreForm(),
  // trainers
  'trainer.new': () => trainerForm(null),
  'trainer.edit': (el, e) => { e.stopPropagation(); trainerForm(el.dataset.v); },
  'trainer.del': el => {
    const id = el.dataset.v, tr = D().trainers.find(x => x.id === id);
    const k = sum(D().offerings.flatMap(o => o.splits.filter(s => s.trainer === id).map(s => s.sections)));
    closeModal();
    confirmBox(t('del_trainer_q', { n: tr.name, k }), () => commit(t('lg_del', { x: tr.name }), d => {
      d.trainers = d.trainers.filter(x => x.id !== id);
      d.offerings.forEach(o => { o.splits = o.splits.filter(s => s.trainer !== id); });
      d.courses.forEach(c => { c.qualified = c.qualified.filter(q => q !== id); });
      UI.drawer = null;
    }));
  },
  'quals.edit': el => qualsForm(el.dataset.v),
  // batches
  'batch.new': () => batchForm(null),
  'batch.edit': el => batchForm(el.dataset.v),
  'batch.regen': el => regenForm(el.dataset.v),
  'batch.del': el => {
    const b = D().batches.find(x => x.id === el.dataset.v);
    const k = D().offerings.filter(o => o.batch === b.id).length;
    confirmBox(t('del_batch_q', { n: b.name, k }), () => commit(t('lg_del', { x: b.name }), d => { d.batches = d.batches.filter(x => x.id !== b.id); d.offerings = d.offerings.filter(o => o.batch !== b.id); }));
  },
  // plan
  'course.new': () => courseForm(null),
  'course.edit': el => courseForm(el.dataset.v),
  'course.del': el => {
    const code = el.dataset.v, k = D().offerings.filter(o => o.course === code).length;
    confirmBox(t('del_course_q', { c: code, k }), () => commit(t('lg_del', { x: code }), d => { d.courses = d.courses.filter(c => c.code !== code); d.offerings = d.offerings.filter(o => o.course !== code); }));
  },
  'prog.new': () => openModal({
    title: t('new_program'), narrow: true,
    body: `<div class="form-grid">${fieldText('id', t('prog_id'), '', 'required dir="ltr"')}${fieldNum('semesters', t('n_sems'), 4, 'min="1" max="12"')}${fieldText('nameAr', t('prog_name_ar'), '')}${fieldText('name', t('prog_name_en'), '', 'dir="ltr"')}</div>`,
    onOk: f => {
      const fd = new FormData(f), id = String(fd.get('id')).trim().toUpperCase();
      if (!id) return t('required');
      if (D().programs.some(p => p.id === id)) return t('id_exists');
      commit(t('lg_add', { x: id }), d => { d.programs.push({ id, name: fd.get('name') || id, nameAr: fd.get('nameAr') || id, semesters: Math.max(1, Math.round(num(fd.get('semesters'), 4))), location: 'RPI' }); });
      UI.planProg = id;
    },
  }),
  // rooms
  'room.new': () => roomForm(null),
  'room.edit': el => roomForm(el.dataset.v),
  'room.del': el => { const id = el.dataset.v; confirmBox(t('del_room_q', { n: id }), () => commit(t('lg_del', { x: id }), d => { d.rooms = d.rooms.filter(r => r.id !== id); d.offerings.forEach(o => { o.rooms = o.rooms.filter(r => r !== id); o.backup = o.backup.filter(r => r !== id); }); d.courses.forEach(c => { c.rooms = c.rooms.filter(r => r !== id); }); })); },
  // reports
  'export.xlsx': () => { if (!canDownload()) return copyTSV(reportSheets()[1].rows); download(buildXlsx(reportSheets()), `RPI-Manpower-${X().win.name.replace(/\s+/g, '_')}-${todayISO()}.xlsx`); },
  'export.mp': () => {
    const d = D();
    if (!canDownload()) return copyTSV(manpowerSheet(d, X().win).rows);
    download(buildXlsx(d.windows.map(w => manpowerSheet(d, w))), `RPI-Manpower-sheet-format-${todayISO()}.xlsx`);
  },
  'export.json': () => { if (!canDownload()) return copyText(JSON.stringify(DB), t('backup_copied')); download(new Blob([JSON.stringify(DB, null, 1)], { type: 'application/json' }), `RPI-Manpower-backup-${todayISO()}.json`); },
  'import.json': () => $('#fileIn').click(),
  print: () => window.print(),
  'sc.open': el => { DB.active = el.dataset.v; bump(); save(); render(); },
  'sc.new': el => {
    const src = DB.scenarios[el.dataset.v];
    scenarioNameForm(t('new_scenario'), t('copy_of', { n: src.name }), n => { const s = newScenario(n, clone(src.data)); DB.scenarios[s.id] = s; DB.active = s.id; bump(); save(); render(); });
  },
  'sc.dup': el => {
    const src = DB.scenarios[el.dataset.v];
    scenarioNameForm(t('duplicate'), t('copy_of', { n: src.name }), n => { const s = newScenario(n, clone(src.data)); DB.scenarios[s.id] = s; DB.active = s.id; bump(); save(); render(); });
  },
  'sc.ren': el => { const s = DB.scenarios[el.dataset.v]; scenarioNameForm(t('rename'), s.name, n => { s.name = n; save(); render(); }); },
  'sc.del': el => {
    if (Object.keys(DB.scenarios).length < 2) return toast(t('cant_del_last'));
    const s = DB.scenarios[el.dataset.v];
    confirmBox(t('del_plan_q', { n: s.name }), () => { delete DB.scenarios[s.id]; if (DB.active === s.id) DB.active = Object.keys(DB.scenarios)[0]; bump(); save(); render(); });
  },
  'sc.seed': () => { const s = newScenario(t('base_plan') + ' · ' + todayISO(), seedData()); s.fromSheet = true; DB.scenarios[s.id] = s; DB.active = s.id; bump(); save(); render(); toast(t('done')); },
  wipe: () => confirmBox(t('wipe_q'), () => { try { STORE.del(KEY); } catch (e) { /* ignore */ } DB = freshDB(); UNDO.length = 0; REDO.length = 0; bump(); save(); render(); }),
  // prefs
  'apply.max': () => { const m = num(D().settings.maxLoad, 25); if (commit(t('lg_settings'), d => { d.trainers.forEach(tr => { tr.maxLoad = m; }); }) !== false) toast(t('applied', { n: D().trainers.length })); },
  'win.add': () => commit(t('lg_settings'), d => { const last = d.windows[d.windows.length - 1] || { end: todayISO() }; const s = nextSunday(last.end); d.windows.push({ id: uid('w'), name: 'New period', start: s, end: addDays(s, 140) }); }),
  'win.del': el => commit(t('lg_settings'), d => { d.windows.splice(+el.dataset.i, 1); }),
  'brk.add': () => commit(t('lg_settings'), d => { const s = nextSunday(todayISO()); d.breaks.push({ id: uid('k'), name: 'Break', nameAr: 'إجازة', start: s, end: addDays(s, 6) }); }),
  'brk.del': el => commit(t('lg_settings'), d => { d.breaks.splice(+el.dataset.i, 1); }),
};
const CHG = {
  win: el => { UI.win = el.value; saveUI(); bump(); render(); },
  scenario: el => { DB.active = el.value; bump(); save(); render(); },
  allTerms: el => { UI.allTerms = el.checked; saveUI(); render(); },
  'sm.mode': el => { SM.mode = el.value; runSmart(); },
  'tt.sel': el => { UI.tt = UI.tt || {}; UI.tt.sel = el.value; saveUI(); render(); },
  'per.f': el => { if (!/^\d{2}:\d{2}$/.test(el.value)) return; commit(t('lg_settings'), d => { const ps = ttPeriods(d.settings).map(q => ({ ...q })); ps[+el.dataset.i][el.dataset.f] = el.value; d.settings.periods = ps; }); },
  ttset: el => commit(t('lg_settings'), d => { d.settings.tt = Object.assign({}, TT_DEFAULT, d.settings.tt || {}); d.settings.tt[el.dataset.k] = Math.max(1, Math.round(num(el.value, 6))); }),
  'lim.all': el => { UI.lim = UI.lim || {}; UI.lim.all = el.checked; saveUI(); render(); },
  'tl.auto': el => { const tr = D().trainers.find(z => z.id === el.dataset.id); commit(t('lg_edit', { x: tr.name }), d => { d.trainers.find(z => z.id === tr.id).noAuto = !el.checked; }); },
  'tl.f': el => {
    const id = el.dataset.id, f = el.dataset.f, tr = D().trainers.find(z => z.id === id);
    if (!tr) return;
    if (f === 'maxLoad') {
      const v = Math.max(0, Math.round(num(el.value, tr.maxLoad)));
      const old = tr.maxLoad;
      if (v === old) return;
      const sx = X().tstats.get(id), over = sx.peak - v;
      op(t('lg_edit', { x: tr.name }), d => {
        d.trainers.find(z => z.id === id).maxLoad = v;
        return { sev: over > 0 ? 'warn' : 'ok', title: t('limit_changed', { n: tr.name, a: old, b: v }), lines: [over > 0 ? t('limit_over', { p: fmtN(sx.peak), o: fmtN(over) }) : t('limit_ok', { p: fmtN(sx.peak) })], action: over > 0 ? ['smart', 'window', t('smart_assign')] : null };
      });
      return;
    }
    let v = el.value;
    if (f === 'maxPreps') v = el.value.trim() === '' ? null : Math.max(1, Math.round(num(el.value, 4)));
    if ((f === 'availFrom' || f === 'availTo') && v && !isDate(v)) return;
    commit(t('lg_edit', { x: tr.name }), d => { d.trainers.find(z => z.id === id)[f] = v; });
  },
  'sm.pref': el => { SM.prefs[el.dataset.k] = Math.max(0, num(el.value)); runSmart(); },
  'sm.bool': el => { SM.prefs[el.dataset.k] = el.checked; runSmart(); },
  smset: el => commit(t('lg_settings'), d => { d.settings.smart[el.dataset.k] = Math.max(0, num(el.value)); }),
  'smset.b': el => commit(t('lg_settings'), d => { d.settings.smart[el.dataset.k] = el.checked; }),
  'smset.s': el => commit(t('lg_settings'), d => { d.settings.smart[el.dataset.k] = el.value; }),
  'tl.active': el => { UI.tl.activeOnly = el.checked; saveUI(); render(); },
  'tr.status': el => { UI.tr.status = el.value; saveUI(); render(); },
  'tr.sort': el => { UI.tr.sort = el.value; saveUI(); render(); },
  'sp.trainer': el => { const o = findOff(el.dataset.id); op(t('lg_split', { c: o.course, b: o.batch }), d => opSwapTrainer(d, o.id, +el.dataset.i, el.value)); },
  'sp.sections': el => { const o = findOff(el.dataset.id); op(t('lg_split', { c: o.course, b: o.batch }), d => opSetSections(d, o.id, +el.dataset.i, num(el.value, 0))); },
  'o.contact': el => { const o = findOff(el.dataset.id); op(t('lg_split', { c: o.course, b: o.batch }), d => opContact(d, o.id, Math.max(0, num(el.value, o.contact)))); },
  'o.required': el => { const o = findOff(el.dataset.id); const v = el.value.trim(); op(t('lg_split', { c: o.course, b: o.batch }), d => opRequired(d, o.id, v === '' ? null : Math.max(0, Math.round(num(v))))); },
  'o.online': el => { const o = findOff(el.dataset.id); commit(t('lg_split', { c: o.course, b: o.batch }), d => { d.offerings.find(z => z.id === o.id).online = Math.max(0, Math.round(num(el.value))); }); },
  'term.date': el => {
    const { b, s, f } = el.dataset;
    if (!isDate(el.value)) return;
    commit(t('lg_dates', { x: `${b} ${t('sN', { n: s })}` }), d => { const bb = d.batches.find(x => x.id === b); bb.terms[s] = bb.terms[s] || { start: el.value, end: el.value }; bb.terms[s][f] = el.value; });
  },
  set: el => { const k = el.dataset.k; const v = el.type === 'date' ? el.value : num(el.value, D().settings[k]); if (el.type === 'date' && !isDate(v)) return; commit(t('lg_settings'), d => { d.settings[k] = v; }); },
  'win.f': el => { if (el.type === 'date' && !isDate(el.value)) return; commit(t('lg_settings'), d => { d.windows[+el.dataset.i][el.dataset.f] = el.value; }); },
  'brk.f': el => { if (el.type === 'date' && !isDate(el.value)) return; commit(t('lg_settings'), d => { d.breaks[+el.dataset.i][el.dataset.f] = el.value; }); },
  'dep.f': el => commit(t('lg_settings'), d => { d.departments[+el.dataset.i][el.dataset.f] = el.value; }),
};

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  const fn = ACT[a.dataset.act];
  if (fn) { if (a.tagName === 'A' || (a.tagName === 'BUTTON' && a.closest('summary'))) e.preventDefault(); fn(a, e); }
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-chg]');
  if (el && CHG[el.dataset.chg]) CHG[el.dataset.chg](el, e);
  if (e.target.id === 'xlsxIn' && e.target.files[0]) {
    const f = e.target.files[0];
    e.target.value = '';
    f.arrayBuffer().then(buf => ingestXlsx(buf, new Date(f.lastModified).toISOString())).catch(err => toast(t('pull_e_file', { m: String(err && err.message || err) }), 7000));
    return;
  }
  if (e.target.id === 'fileIn' && e.target.files[0]) {
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const nd = JSON.parse(fr.result);
        if (!nd || nd.v !== 1 || !nd.scenarios || !nd.scenarios[nd.active]) throw new Error('bad');
        restoreBackup(nd);
      } catch (err) { toast(t('bad_file')); }
    };
    fr.readAsText(e.target.files[0]);
    e.target.value = '';
  }
});
let qTimer;
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'palQ' && PAL) filterPal(el.value);
  if (el.dataset.inp === 'lim.q') {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { UI.lim = UI.lim || {}; UI.lim.q = el.value; saveUI(); render(); const n = $('#limQ'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 180);
  }
  if (el.type === 'range' && el.nextElementSibling) el.nextElementSibling.textContent = el.value;
  if (el.dataset.inp === 'tr.q') {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { UI.tr.q = el.value; saveUI(); render(); const n = $('#trQ'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 180);
  }
  if (el.dataset.filter) {
    const q = el.value.toLowerCase().trim();
    $$(`#${el.dataset.filter} [data-txt]`).forEach(l => { l.hidden = q && !l.dataset.txt.includes(q); });
  }
});
document.addEventListener('keydown', e => {
  if (PAL && $('#palQ')) {
    if (e.key === 'ArrowDown') { e.preventDefault(); PAL.sel = Math.min(PAL.list.length - 1, PAL.sel + 1); renderPal(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); PAL.sel = Math.max(0, PAL.sel - 1); renderPal(); return; }
    if (e.key === 'Enter') { e.preventDefault(); pickPal(PAL.sel); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
  if (e.key === 'Escape') { if ($('#modalHost').innerHTML) { if (!$('#modalHost [data-sticky]')) { closeModal(); SM = null; PAL = null; } } else if (UI.drawer) { UI.drawer = null; renderDrawer(); } }
  const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inField) { e.preventDefault(); redo(); }
});
const tip = () => $('#tip');
document.addEventListener('mouseover', e => {
  const el = e.target.closest('[data-tip],[data-hm],[data-dp]');
  if (!el) { tip().hidden = true; return; }
  const h = tipHTML(el);
  if (!h) { tip().hidden = true; return; }
  tip().innerHTML = h; tip().hidden = false;
});
document.addEventListener('mousemove', e => {
  const tp = tip();
  if (tp.hidden) return;
  const w = tp.offsetWidth, h = tp.offsetHeight;
  let x = e.clientX + 14, y = e.clientY + 16;
  if (x + w > innerWidth - 8) x = e.clientX - w - 14;
  if (y + h > innerHeight - 8) y = e.clientY - h - 12;
  tp.style.left = Math.max(8, x) + 'px'; tp.style.top = Math.max(8, y) + 'px';
});
document.addEventListener('mouseleave', () => { tip().hidden = true; });
window.addEventListener('hashchange', () => {
  const r = location.hash.slice(1);
  if (VIEWS[r]) { UI.route = r; UI.drawer = null; saveUI(); render(); window.scrollTo({ top: 0 }); }
});

/* ============================================================ 13. boot */
UI = loadUI();
DB = loadDB();
// Data pulled from the sheet in this browser wins over the data built into the page when the sheet was saved later.
const SEED_LIVE = !!(DB.liveSeed && ((DB.liveSeed.meta || {}).sheetModified || '') > ((SEED.meta || {}).sheetModified || ''));
if (SEED_LIVE) SEED = DB.liveSeed; else delete DB.liveSeed;
const SHEET_SYNC = sheetSync();
// A ready-made plan nobody has edited: its log holds only the entries it shipped with.
const shippedLog = e => !!e.auto || /^S2 (built from S1|rebuilt from scratch)/.test(e.msg || '');
function addBundledPlans() {
  const BN = window.__BUNDLE__;
  if (!BN || !Array.isArray(BN.plans)) return { added: [], updated: [] };
  // Plans A/B/C pulled in this browser are newer than the copies built into the page: keep them.
  return addPlans(SEED_LIVE ? BN.plans.filter(p => !/^plan[A-Z]$/.test(p.id)) : BN.plans, BN.rev);
}
// Ready-made plans (built into the page, or Plans A/B/C pulled from the sheet) -> the Plan list.
// New: added. Changed and untouched: refreshed in place. Changed but edited: a fresh copy beside the user's one.
function addPlans(list, rev0, { readd = false } = {}) {
  const out = { added: [], updated: [] };
  DB.bundled = DB.bundled || [];
  DB.bundledRev = DB.bundledRev || {};
  list.forEach(pl => {
    const rev = pl.rev || rev0 || '';
    if (readd && DB.bundled.includes(pl.id) && !DB.scenarios[pl.id]) DB.bundled = DB.bundled.filter(x => x !== pl.id);
    if (!DB.bundled.includes(pl.id)) {
      DB.bundled.push(pl.id);
      DB.bundledRev[pl.id] = rev;
      if (DB.scenarios[pl.id]) return; // already restored from a backup
      const sc = newScenario(pl.name, migrate(clone(pl.data)));
      sc.id = pl.id;
      DB.scenarios[pl.id] = sc;
      out.added.push(pl.name);
      return;
    }
    if (!rev || DB.bundledRev[pl.id] === rev) return;
    DB.bundledRev[pl.id] = rev;
    const sc = DB.scenarios[pl.id];
    if (!sc) return; // the user deleted it: leave it gone
    if ((sc.data.log || []).every(shippedLog)) { // untouched: refresh the data in place (a name someone gave it stays)
      sc.data = migrate(clone(pl.data)); sc.updated = new Date().toISOString();
      out.updated.push(pl.name);
    } else { // edited: keep the user's copy and add the refreshed one beside it
      const id = pl.id + '-' + rev;
      if (DB.scenarios[id]) return;
      const nsc = newScenario(`${pl.name} · ${fmtD(sheetDate())}`, migrate(clone(pl.data)));
      nsc.id = id;
      DB.scenarios[id] = nsc;
      out.added.push(nsc.name);
    }
  });
  bump(); save();
  return out;
}
const BUNDLED = addBundledPlans();
// The Plan list holds Plans A/B/C from the sheet, plus any plan someone made themselves.
// The base plan and the older ready-made S2 plans go; one that was edited is set aside in storage, not lost.
function keepSheetPlansOnly() {
  const sheetIds = Object.keys(DB.scenarios).filter(id => /^plan[A-Z]$/.test(id));
  if (!sheetIds.length) return;
  const shipped = sc => isSheetPlan(sc) || /^(s2like|s2new|s2ops)(-|$)/.test(sc.id);
  const setAside = [];
  Object.values(DB.scenarios).forEach(sc => {
    if (!shipped(sc)) return;
    if (window.__CLOUD_IDS__ && window.__CLOUD_IDS__.has(sc.id)) return; // shared plans are only removed by a person
    if (!(sc.data.log || []).every(shippedLog)) setAside.push(sc);
    delete DB.scenarios[sc.id];
  });
  if (setAside.length) {
    try { const k = KEY + '/set-aside'; STORE.set(k, JSON.stringify(JSON.parse(STORE.get(k) || '[]').concat(setAside))); } catch (e) { /* storage full: nothing more to do */ }
  }
  if (!DB.scenarios[DB.active]) DB.active = DB.scenarios.planC ? 'planC' : sheetIds.sort()[0];
  DB.basePending = false;
  bump(); save();
}
keepSheetPlansOnly();
if (!UI.win || !D().windows.some(w => w.id === UI.win)) UI.win = D().settings.window || (D().windows[0] || {}).id;
const r0 = location.hash.slice(1);
if (VIEWS[r0]) UI.route = r0; else if (!VIEWS[UI.route]) UI.route = 'dashboard';
UI.drawer = null;
render();
save();
if (SHEET_SYNC && SHEET_SYNC.updated && Object.values(DB.scenarios).some(isSheetPlan)) toast(t('sheet_synced', { d: fmtD(sheetDate(), 'long') }), 6000);
if (BUNDLED.added.length) toast(t('bundled_added', { n: BUNDLED.added.join('، ') }), 8000);
if (BUNDLED.updated.length) toast(t('bundled_updated', { n: BUNDLED.updated.join('، ') }), 8000);
if (ARTIFACT && window.claude && typeof window.claude.use === 'function') {
  window.claude.use('mcp').then(ns => { MCP = ns || null; }).catch(() => { MCP = null; });
  window.claude.use('downloads').then(ns => { DL = ns || null; if (DL && (UI.route === 'reports' || UI.route === 'dashboard')) render(); }).catch(() => { DL = null; });
}
