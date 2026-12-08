"""Inline CSS, JS and seed data into one self-contained HTML file.

Usage: python -I src/build.py   (run from the project folder)
"""
import json, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'src'
html = (src / 'app.html').read_text(encoding='utf-8')
css = (src / 'app.css').read_text(encoding='utf-8')
js = (src / 'extract.js').read_text(encoding='utf-8') + '\n' + (src / 'app.js').read_text(encoding='utf-8')  # sheet reader first: the Pull button uses it
seed = json.loads((root / 'data' / 'seed.json').read_text(encoding='utf-8'))
seed_js = json.dumps(seed, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
bundle_p = root / 'data' / 'bundled-plans.json'  # ready-made plans every browser receives once
bundle = json.loads(bundle_p.read_text(encoding='utf-8')) if bundle_p.exists() else {'plans': []}
sheet_plans_p = root / 'data' / 'sheet-plans.json'  # Plans A/B/C read from the sheet by src/extract.js
if sheet_plans_p.exists():
    sheet_plans = json.loads(sheet_plans_p.read_text(encoding='utf-8'))['plans']
    # Only the sheet's plans ship (training department, 29 Nov 2026): the older S2 plans are no longer offered.
    bundle['plans'] = [{k: p[k] for k in ('id', 'rev', 'name', 'data')} for p in sheet_plans]
bundle_js = json.dumps(bundle, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
seed_js = seed_js + ';window.__BUNDLE__=' + bundle_js
# private name map for the sheet reader (kept out of the public code; the offline file and the private link carry it)
conf_p = root / 'data' / 'extract-config.json'
if conf_p.exists():
    conf_js = json.dumps(json.loads(conf_p.read_text(encoding='utf-8')), ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    seed_js = seed_js + ';window.__EXTRACT_CONFIG__=' + conf_js

out = html.replace('/*__CSS__*/', css).replace('/*__SEED__*/null', seed_js).replace('/*__JS__*/', js)
target = root / 'RPI-Manpower-Planner.html'
target.write_text(out, encoding='utf-8')
print(f'wrote {target.name}: {len(out) // 1024} KB')

# ---- link version (claude.ai artifact): page content only, no html/head/body wrapper
body = html.split('<body>', 1)[1].rsplit('</body>', 1)[0]
body = body.replace('/*__CSS__*/', css).replace('/*__SEED__*/null', seed_js).replace('/*__JS__*/', js)
body = body.replace('<script>window.__SEED__ =', '<script>window.__ARTIFACT__ = true; window.__SEED__ =', 1)
fonts = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Readex+Pro:wght@500;600;700&display=swap">'
link = '\n'.join(['<title>RPI Manpower Planner</title>', fonts, '<style>', css, '</style>', body.strip(), ''])
pub = root / 'publish'
pub.mkdir(exist_ok=True)
(pub / 'rpi-manpower-planner.html').write_text(link, encoding='utf-8')
print(f'wrote publish/rpi-manpower-planner.html: {len(link) // 1024} KB')

# ---- website (docs/ for GitHub Pages): code only, no data. It signs people in and loads the data from the database.
import hashlib, re
site_conf = json.loads((root / 'site.config.json').read_text(encoding='utf-8'))
docs, assets = root / 'docs', root / 'docs' / 'assets'
assets.mkdir(parents=True, exist_ok=True)
stamp = lambda s: hashlib.sha1(s.encode('utf-8')).hexdigest()[:10]
files = {
    'app.css': css + '\n' + (src / 'cloud.css').read_text(encoding='utf-8'),
    'extract.js': (src / 'extract.js').read_text(encoding='utf-8'),
    'cloud.js': (src / 'cloud.js').read_text(encoding='utf-8'),
    'app.js': (src / 'app.js').read_text(encoding='utf-8'),
}
for old in assets.glob('*'):
    old.unlink()
for name, text in files.items():
    (assets / name).write_text(text, encoding='utf-8')
v = {name: stamp(text) for name, text in files.items()}
config = {'url': site_conf['supabaseUrl'], 'key': site_conf['publishableKey'], 'app': f"assets/app.js?v={v['app.js']}"}
config_js = '/* public settings: the project address and its publishable key (safe to share; the data is protected by sign-in rules) */\n' \
            'window.__CLOUD__ = ' + json.dumps(config) + ';\n'
(assets / 'config.js').write_text(config_js, encoding='utf-8')
v['config.js'] = stamp(config_js)
shell = html.split('<body>', 1)[1].rsplit('</body>', 1)[0]
shell = re.sub(r'<script>.*?</script>\s*', '', shell, flags=re.S).strip()  # the planner's scripts are loaded after sign-in
host = site_conf['supabaseUrl'].split('//', 1)[1]
lib = site_conf['supabaseJs']
csp = (f"default-src 'self'; script-src 'self' {lib['url']}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
       f"font-src https://fonts.gstatic.com; connect-src https://{host} wss://{host}; img-src 'self' data: blob:; "
       "object-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; base-uri 'self'; form-action 'self'")
page = f'''<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="{csp}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#0f2623">
<title>RPI Manpower Planner</title>
<meta name="description" content="Training Department planner: trainers, courses, sections, rooms and timetables. Sign in to use it.">
<link rel="preconnect" href="https://{host}" crossorigin>
<link rel="prefetch" href="assets/app.js?v={v['app.js']}" as="script">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Readex+Pro:wght@500;600;700&display=swap">
<link rel="stylesheet" href="assets/app.css?v={v['app.css']}">
</head>
<body>
<div class="gate" id="gate"><div class="gate-card"><div class="gate-load" role="status"><span class="gate-spin" aria-hidden="true"></span><span>Loading… · جارٍ التحميل…</span></div></div></div>
{shell}
<noscript><p style="padding:24px">This planner needs JavaScript.</p></noscript>
<script src="{lib['url']}" integrity="{lib['integrity']}" crossorigin="anonymous"></script>
<script src="assets/config.js?v={v['config.js']}"></script>
<script src="assets/extract.js?v={v['extract.js']}"></script>
<script src="assets/cloud.js?v={v['cloud.js']}"></script>
</body>
</html>
'''
(docs / 'index.html').write_text(page, encoding='utf-8')
(docs / '.nojekyll').write_text('', encoding='utf-8')
print(f'wrote docs/ (website): index.html + {len(files) + 1} assets')
