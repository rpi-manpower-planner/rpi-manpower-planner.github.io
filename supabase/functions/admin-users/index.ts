// Account management for the RPI Manpower Planner.
// Every action except "bootstrap" needs a signed-in admin. "bootstrap" creates the very first admin once,
// with the one-time setup code; after that it is refused.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    return keys.default ?? Object.values(keys)[0] ?? '';
  } catch {
    return '';
  }
}
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ROLES = ['admin', 'editor', 'viewer'];
const emailOk = (e: unknown): e is string => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const passwordOk = (p: unknown): p is string => typeof p === 'string' && p.length >= 8 && p.length <= 72;
const text = (s: unknown, max = 120) => String(s ?? '').trim().slice(0, max);

async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function log(author: { id: string; name: string }, action: string, detail = '') {
  await admin.from('audit_log').insert({ user_id: author.id || null, user_name: author.name, action: text(action, 300), detail: text(detail, 2000) });
}
async function adminCount() {
  const { count } = await admin.from('members').select('user_id', { count: 'exact', head: true }).eq('role', 'admin');
  return count ?? 0;
}
// Create a confirmed account (no email needed). An email that already has an account is refused, never taken over.
async function createAccount(email: string, password: string, name: string): Promise<{ id: string } | 'exists' | 'weak'> {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
  if (!error) return { id: data.user!.id };
  const msg = String(error.message ?? '').toLowerCase();
  if (/already|exists|registered/.test(msg)) return 'exists';
  if (/password/.test(msg)) return 'weak';
  throw error;
}
const lastAdmin = (e: unknown) => /last_admin/.test(String((e as Error)?.message ?? e));

async function bootstrap(body: Record<string, unknown>) {
  if ((await adminCount()) > 0) return reply({ error: 'setup_done' }, 409);
  const { data: row } = await admin.from('setup').select('code_hash').maybeSingle();
  if (!row) return reply({ error: 'setup_done' }, 409);
  const code = text(body.code, 200);
  if (!code || !sameText(await sha256(code), row.code_hash)) return reply({ error: 'bad_code' }, 403);
  const email = text(body.email, 254).toLowerCase(), name = text(body.name), password = body.password;
  if (!emailOk(email)) return reply({ error: 'bad_email' }, 400);
  if (!passwordOk(password)) return reply({ error: 'weak_password' }, 400);
  const acc = await createAccount(email, password, name);
  if (acc === 'exists') return reply({ error: 'exists' }, 409);
  if (acc === 'weak') return reply({ error: 'weak_password' }, 400);
  const { error } = await admin.from('members').insert({ user_id: acc.id, email, name, role: 'admin', must_change_password: false });
  if (error) throw error;
  await admin.from('setup').delete().eq('id', true);
  await log({ id: acc.id, name: name || email }, 'First admin account created', email);
  return reply({ ok: true });
}

// The local sync pushes the sheet data with a one-time token whose hash was placed in import_tokens
// (by the person's own Supabase connector) a few minutes earlier. The token is deleted when used.
const IMPORT_KEYS = ['seed', 'bundle', 'extract_config'];
async function importData(body: Record<string, unknown>) {
  const token = text(body.token, 200);
  if (!token) return reply({ error: 'bad_token' }, 403);
  const hash = await sha256(token);
  const { data: row } = await admin.from('import_tokens').delete().eq('token_hash', hash).gt('expires_at', new Date().toISOString()).select('token_hash').maybeSingle();
  if (!row) return reply({ error: 'bad_token' }, 403);
  const rows = (body.rows ?? {}) as Record<string, unknown>;
  const upserts = IMPORT_KEYS.filter((k) => rows[k] && typeof rows[k] === 'object').map((k) => ({ key: k, value: rows[k] }));
  if (!upserts.length) return reply({ error: 'nothing_to_import' }, 400);
  const { error } = await admin.from('app_meta').upsert(upserts);
  if (error) throw error;
  const seed = rows.seed as { meta?: { version?: string; sheetModified?: string } } | undefined;
  const plans = rows.bundle ? await refreshSheetPlans(rows.bundle as Bundle) : { added: [], updated: [] };
  const planNote = [plans.added.length ? `added ${plans.added.join(', ')}` : '', plans.updated.length ? `updated ${plans.updated.join(', ')}` : ''].filter(Boolean).join(' · ');
  await log({ id: '', name: 'Sheet sync' }, 'Loaded the Manpower sheet data', `${upserts.map((u) => u.key).join(', ')}${seed?.meta ? ` · version ${seed.meta.version} · sheet ${seed.meta.sheetModified}` : ''}${planNote ? ` · plans ${planNote}` : ''}`);
  return reply({ ok: true, keys: upserts.map((u) => u.key), plans });
}

// Plans A/B/C from the sheet follow it on the server right away, with the same rule the planner uses when a page opens:
// a new sheet plan is added (unless a person deleted it before), an untouched one gets the new data, an edited one is left
// alone (the planner adds the fresh copy beside it on the next visit). Open pages get the change live.
type Plan = { id?: unknown; rev?: unknown; name?: unknown; data?: Record<string, unknown> };
type Bundle = { plans?: Plan[] };
const PLAN_ID = /^[A-Za-z0-9_.-]{1,80}$/;
const shippedLog = (e: { auto?: unknown; msg?: unknown }) => !!e?.auto || /^S2 (built from S1|rebuilt from scratch)/.test(String(e?.msg ?? ''));
async function refreshSheetPlans(bundle: Bundle) {
  const out = { added: [] as string[], updated: [] as string[] };
  const list = (Array.isArray(bundle?.plans) ? bundle.plans : []).filter((p) =>
    typeof p?.id === 'string' && PLAN_ID.test(p.id) && typeof p.rev === 'string' && p.rev && p.data && typeof p.data === 'object');
  if (!list.length) return out;
  const { data: dbRow, error: dbErr } = await admin.from('app_meta').select('value, version').eq('key', 'db').maybeSingle();
  if (dbErr) throw dbErr;
  if (!dbRow?.value) return out; // nobody has opened the planner yet: the first visit builds the plan list
  const shared = dbRow.value as { bundled?: string[]; bundledRev?: Record<string, string> };
  const bundled = Array.isArray(shared.bundled) ? [...shared.bundled] : [];
  const revs: Record<string, string> = { ...(shared.bundledRev ?? {}) };
  const now = new Date().toISOString();
  for (const pl of list) {
    const id = pl.id as string, rev = pl.rev as string, name = text(pl.name, 200) || id;
    const { data: sc, error } = await admin.from('scenarios').select('id, data, meta, version').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!bundled.includes(id)) { // a plan the planner has never listed
      bundled.push(id);
      revs[id] = rev;
      if (sc) continue;
      const { error: insErr } = await admin.from('scenarios').insert({ id, name, data: pl.data, meta: { created: now, updated: now } });
      if (insErr && insErr.code !== '23505') throw insErr;
      if (!insErr) out.added.push(name);
      continue;
    }
    if (revs[id] === rev || !sc) continue; // already current, or a person deleted it: leave it gone
    const log = Array.isArray((sc.data as { log?: unknown })?.log) ? ((sc.data as { log: { auto?: unknown; msg?: unknown }[] }).log) : [];
    if (!log.every(shippedLog)) continue; // edited by someone: the planner keeps theirs and adds the new copy beside it
    const { data: upd, error: updErr } = await admin.from('scenarios') // the data only: a name someone gave the plan stays
      .update({ data: pl.data, meta: { ...((sc.meta as Record<string, unknown>) ?? {}), updated: now } })
      .eq('id', id).eq('version', sc.version).select('id').maybeSingle();
    if (updErr) throw updErr;
    if (!upd) continue; // changed a moment ago: the planner sorts it out on the next visit
    revs[id] = rev;
    out.updated.push(name);
  }
  if (out.added.length || out.updated.length || bundled.length !== (shared.bundled ?? []).length) {
    const { error: metaErr } = await admin.from('app_meta').update({ value: { ...shared, bundled, bundledRev: revs } }).eq('key', 'db').eq('version', dbRow.version);
    if (metaErr) throw metaErr; // a page that saved meanwhile simply refreshes the same plan again on its next visit
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: 'bad_request' }, 400);
  }
  try {
    if (body.action === 'bootstrap') return await bootstrap(body);
    if (body.action === 'import_data') return await importData(body);

    // everything else: a signed-in admin only
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return reply({ error: 'not_signed_in' }, 401);
    const { data: auth, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !auth?.user) return reply({ error: 'not_signed_in' }, 401);
    const { data: me } = await admin.from('members').select('role, name, email').eq('user_id', auth.user.id).maybeSingle();
    if (!me || me.role !== 'admin') return reply({ error: 'not_admin' }, 403);
    const author = { id: auth.user.id, name: me.name || me.email };

    switch (body.action) {
      case 'list': {
        const { data: members, error } = await admin.from('members').select('user_id, email, name, role, must_change_password, created_at').order('created_at');
        if (error) throw error;
        const seen = new Map<string, string | null>();
        for (let page = 1; page <= 20; page++) {
          const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
          (data?.users ?? []).forEach((u) => seen.set(u.id, u.last_sign_in_at ?? null));
          if (!data || data.users.length < 200) break;
        }
        return reply({ members: (members ?? []).map((m) => ({ ...m, last_sign_in_at: seen.get(m.user_id) ?? null })) });
      }
      case 'create': {
        const email = text(body.email, 254).toLowerCase(), name = text(body.name), role = text(body.role, 20), password = body.password;
        if (!emailOk(email)) return reply({ error: 'bad_email' }, 400);
        if (!ROLES.includes(role)) return reply({ error: 'bad_role' }, 400);
        if (!passwordOk(password)) return reply({ error: 'weak_password' }, 400);
        const acc = await createAccount(email, password, name);
        if (acc === 'exists') return reply({ error: 'exists' }, 409);
        if (acc === 'weak') return reply({ error: 'weak_password' }, 400);
        const { error } = await admin.from('members').insert({ user_id: acc.id, email, name, role, must_change_password: true, created_by: author.id });
        if (error) throw error;
        await log(author, `Added ${name || email} as ${role}`, email);
        return reply({ ok: true, user_id: acc.id });
      }
      case 'update': {
        const id = text(body.user_id, 64);
        const { data: target } = await admin.from('members').select('role, name, email').eq('user_id', id).maybeSingle();
        if (!target) return reply({ error: 'not_found' }, 404);
        const patch: Record<string, string> = {};
        if (body.name !== undefined) patch.name = text(body.name);
        if (body.role !== undefined) {
          const role = text(body.role, 20);
          if (!ROLES.includes(role)) return reply({ error: 'bad_role' }, 400);
          if (target.role === 'admin' && role !== 'admin' && (await adminCount()) <= 1) return reply({ error: 'last_admin' }, 409);
          patch.role = role;
        }
        const { error } = await admin.from('members').update(patch).eq('user_id', id);
        if (error) { if (lastAdmin(error)) return reply({ error: 'last_admin' }, 409); throw error; }
        await log(author, `Changed ${target.name || target.email}${patch.role ? `: role ${target.role} → ${patch.role}` : ''}${patch.name !== undefined ? ' (name)' : ''}`, target.email);
        return reply({ ok: true });
      }
      case 'reset_password': {
        const id = text(body.user_id, 64), password = body.password;
        if (!passwordOk(password)) return reply({ error: 'weak_password' }, 400);
        const { data: target } = await admin.from('members').select('name, email').eq('user_id', id).maybeSingle();
        if (!target) return reply({ error: 'not_found' }, 404);
        const { error } = await admin.auth.admin.updateUserById(id, { password });
        if (error) throw error;
        await admin.from('members').update({ must_change_password: true }).eq('user_id', id);
        await log(author, `Reset the password of ${target.name || target.email}`, target.email);
        return reply({ ok: true });
      }
      case 'delete': {
        const id = text(body.user_id, 64);
        if (id === author.id) return reply({ error: 'self' }, 409);
        const { data: target } = await admin.from('members').select('role, name, email').eq('user_id', id).maybeSingle();
        if (!target) return reply({ error: 'not_found' }, 404);
        if (target.role === 'admin' && (await adminCount()) <= 1) return reply({ error: 'last_admin' }, 409);
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) { if (lastAdmin(error)) return reply({ error: 'last_admin' }, 409); throw error; }
        await log(author, `Removed ${target.name || target.email}`, target.email);
        return reply({ ok: true });
      }
      default:
        return reply({ error: 'bad_action' }, 400);
    }
  } catch (e) {
    console.error(e);
    return reply({ error: 'server', message: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
