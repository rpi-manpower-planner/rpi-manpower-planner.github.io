"""Send the sheet data to the website's database, with a one-time token (no long-lived key anywhere).

  1. python -I -X utf8 src/push_data.py --new-token
       makes a random token, keeps it in data/.import-token, and prints one SQL line that registers its hash
       for 15 minutes. Run that line in the Supabase project (the Supabase connector's execute_sql).
  2. python -I -X utf8 src/push_data.py --push [--with-config]
       sends data/seed.json and data/sheet-plans.json (and data/extract-config.json with --with-config)
       to the admin-users function, which checks the token, deletes it, and stores the data.
The data goes from this computer to the server directly.
"""
import json, sys, secrets, hashlib, pathlib, urllib.request, urllib.error

root = pathlib.Path(__file__).resolve().parent.parent
data = root / 'data'
token_file = data / '.import-token'
conf = json.loads((root / 'site.config.json').read_text(encoding='utf-8'))

if '--new-token' in sys.argv:
    token = secrets.token_urlsafe(32)
    token_file.write_text(token, encoding='utf-8')
    h = hashlib.sha256(token.encode('utf-8')).hexdigest()
    print(f"insert into public.import_tokens (token_hash, expires_at) values ('{h}', now() + interval '15 minutes');")
    sys.exit(0)

if '--push' in sys.argv:
    if not token_file.exists():
        sys.exit('no token: run with --new-token first')
    token = token_file.read_text(encoding='utf-8').strip()
    rows = {'seed': json.loads((data / 'seed.json').read_text(encoding='utf-8'))}
    plans_p = data / 'sheet-plans.json'
    plans = json.loads(plans_p.read_text(encoding='utf-8'))['plans'] if plans_p.exists() else []
    rows['bundle'] = {'plans': [{k: p[k] for k in ('id', 'rev', 'name', 'data') if k in p} for p in plans]}
    if '--with-config' in sys.argv:
        rows['extract_config'] = json.loads((data / 'extract-config.json').read_text(encoding='utf-8'))
    body = json.dumps({'action': 'import_data', 'token': token, 'rows': rows}, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(conf['supabaseUrl'] + '/functions/v1/admin-users', data=body, method='POST', headers={
        'Content-Type': 'application/json', 'apikey': conf['publishableKey']})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            print('PUSHED', r.status, r.read().decode('utf-8'), f"seed version {rows['seed']['meta'].get('version')}")
    except urllib.error.HTTPError as e:
        print('PUSH FAILED', e.code, e.read().decode('utf-8', 'replace'))
        sys.exit(1)
    finally:
        token_file.unlink(missing_ok=True)
    sys.exit(0)

print(__doc__)
