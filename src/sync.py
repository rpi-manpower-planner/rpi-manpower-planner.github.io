"""Refresh the planner from a fresh export of the Manpower Google Sheet.

Usage: python -I -X utf8 src/sync.py <downloaded.xlsx> <drive modifiedTime>

Copies the export to data/manpower-source.xlsx, re-reads it with src/extract.js (Node) into data/seed.json
and data/sheet-plans.json (Plans A/B/C), rebuilds both pages
and prints one line: CHANGED or UNCHANGED, followed by a short summary of what moved.
UNCHANGED means the sheet was saved but nothing the planner reads changed, so there is nothing to publish.
"""
import os, sys, json, shutil, subprocess, pathlib, datetime as dt


def long_path(p):
    """Windows refuses paths over 260 characters unless they carry the \\\\?\\ prefix
    (Claude's download folder for this project is deeper than that)."""
    p = os.path.abspath(p)
    if os.name == 'nt' and len(p) >= 240 and not p.startswith('\\\\?\\'):
        return '\\\\?\\' + p
    return p


root = pathlib.Path(__file__).resolve().parent.parent
xlsx, modified = long_path(sys.argv[1]), sys.argv[2]
data = root / 'data'
seed_p, state_p = data / 'seed.json', data / 'sync-state.json'
state = json.loads(state_p.read_text(encoding='utf-8')) if state_p.exists() else {}
old = json.loads(seed_p.read_text(encoding='utf-8')) if seed_p.exists() else None

shutil.copyfile(xlsx, data / 'manpower-source.xlsx')
run = lambda *a: subprocess.run([sys.executable, '-I', '-X', 'utf8', *map(str, a)], check=True, capture_output=True, text=True, encoding='utf-8')
node = shutil.which('node')
if not node:
    sys.exit('ERROR: Node.js (node) is not on PATH; it reads the sheet (src/extract.js).')
plans_p = data / 'sheet-plans.json'
old_plans = json.loads(plans_p.read_text(encoding='utf-8'))['plans'] if plans_p.exists() else []
subprocess.run([node, str(root / 'src' / 'extract.js'), str(data / 'manpower-source.xlsx'), str(seed_p), str(plans_p), modified],
               check=True, capture_output=True, text=True, encoding='utf-8')
new = json.loads(seed_p.read_text(encoding='utf-8'))
new_plans = json.loads(plans_p.read_text(encoding='utf-8'))['plans']
body = lambda d: {k: v for k, v in d.items() if k != 'meta'}
if old and body(old) == body(new):  # same base data under a new version label: pages must not treat it as a change
    new['meta']['sameAs'] = [v for v in [old['meta'].get('version')] + old['meta'].get('sameAs', []) if v and v != new['meta']['version']][:5]
    seed_p.write_text(json.dumps(new, ensure_ascii=False, indent=1), encoding='utf-8')
run(root / 'src' / 'build.py')

orev = {p['id']: p['rev'] for p in old_plans}
plan_notes = [f"{p['name'].split(' (')[0]} {'added' if p['id'] not in orev else 'changed'}" for p in new_plans if orev.get(p['id']) != p['rev']]
changed = not old or old['meta'].get('version') != new['meta']['version']
notes = []
if old and changed:
    ob = {b['id']: b for b in old['batches']}
    for b in new['batches']:
        if b['id'] not in ob:
            notes.append(f"new batch {b['name']} ({b['trainees']})")
        elif ob[b['id']]['trainees'] != b['trainees']:
            notes.append(f"{b['name']} trainees {ob[b['id']]['trainees']} -> {b['trainees']}")
    ot, nt = {t['id'] for t in old['trainers']}, {t['id'] for t in new['trainers']}
    if nt - ot: notes.append('new trainers: ' + ', '.join(sorted(nt - ot)))
    if ot - nt: notes.append('removed trainers: ' + ', '.join(sorted(ot - nt)))
    key = lambda o: (o['batch'], o['sem'], o['course'])
    oo = {key(o): sorted((s['trainer'], s['sections']) for s in o['splits']) for o in old['offerings']}
    no = {key(o): sorted((s['trainer'], s['sections']) for s in o['splits']) for o in new['offerings']}
    moved = [f'{k[0]} S{k[1]} {k[2]}' for k in no if oo.get(k) != no[k]]
    if moved: notes.append(f'{len(moved)} course assignments changed: ' + ', '.join(moved[:8]) + (' ...' if len(moved) > 8 else ''))
    oc, nc = {c['code'] for c in old['courses']}, {c['code'] for c in new['courses']}
    if nc - oc: notes.append('new courses: ' + ', '.join(sorted(nc - oc)))

notes += plan_notes
state.update({'sheetModified': modified, 'version': new['meta']['version'], 'syncedAt': dt.datetime.now().isoformat(timespec='seconds')})
state_p.write_text(json.dumps(state, indent=1), encoding='utf-8')
print(('CHANGED' if changed else 'UNCHANGED') + f" version {new['meta']['version']}" + ((' | ' + ' | '.join(notes)) if notes else ''))
