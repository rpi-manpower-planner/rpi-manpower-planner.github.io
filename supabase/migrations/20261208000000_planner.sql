-- RPI Manpower Planner: database for the website (Supabase / Postgres).
-- Members with roles, shared plans, shared app data, an activity log, one-time setup and import tokens.
-- Signed-in members read; admins and editors write; accounts are managed only by the admin-users edge function.

create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '',
  role text not null default 'viewer' check (role in ('admin', 'editor', 'viewer')),
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table public.scenarios (
  id text primary key check (length(id) between 1 and 80),
  name text not null check (length(name) between 1 and 200),
  data jsonb not null,
  meta jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text not null default ''
);

create table public.app_meta (
  key text primary key check (key in ('db', 'seed', 'bundle', 'extract_config')),
  value jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text not null default ''
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  user_name text not null default '',
  action text not null check (length(action) <= 300),
  scenario_id text,
  detail text check (length(detail) <= 2000)
);
create index audit_log_at_idx on public.audit_log (at desc);

-- one-time code that lets the first admin create their own account (deleted once used)
create table public.setup (
  id boolean primary key default true check (id),
  code_hash text not null,
  created_at timestamptz not null default now()
);

-- one-time, short-lived tokens for pushing the sheet data (only the hash is stored; deleted when used)
create table public.import_tokens (
  token_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- role helpers (private: used by the rules, not callable from the API)
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.members m where m.user_id = (select auth.uid())
$$;
create or replace function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.user_id = (select auth.uid()))
$$;
create or replace function private.can_edit() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.user_id = (select auth.uid()) and m.role in ('admin', 'editor'))
$$;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.user_id = (select auth.uid()) and m.role = 'admin')
$$;
revoke all on function private.my_role(), private.is_member(), private.can_edit(), private.is_admin() from public, anon;
grant execute on function private.my_role(), private.is_member(), private.can_edit(), private.is_admin() to authenticated;

-- public on purpose: the sign-in page asks whether the one-time admin setup is still open (true/false only)
create or replace function public.setup_needed() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.setup) and not exists (select 1 from public.members where role = 'admin')
$$;
-- public on purpose: a signed-in member marks their own temporary password as changed
create or replace function public.password_changed() returns void
language sql volatile security definer set search_path = '' as $$
  update public.members set must_change_password = false where user_id = (select auth.uid())
$$;
revoke all on function public.setup_needed(), public.password_changed() from public;
grant execute on function public.setup_needed() to anon, authenticated;
grant execute on function public.password_changed() to authenticated;

-- ---------------------------------------------------------------- stamp every write: version + who + when
create or replace function public.stamp_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  new.updated_by_name := coalesce((select nullif(m.name, '') from public.members m where m.user_id = (select auth.uid())),
                                  (select m.email from public.members m where m.user_id = (select auth.uid())), '');
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  return new;
end $$;
revoke all on function public.stamp_write() from public, anon, authenticated;
create trigger scenarios_stamp before insert or update on public.scenarios for each row execute function public.stamp_write();
create trigger app_meta_stamp before insert or update on public.app_meta for each row execute function public.stamp_write();

-- signed-in users cannot fake the author of a log line; the account service (no user session) passes it explicitly
create or replace function public.stamp_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    new.user_id := (select auth.uid());
    new.user_name := coalesce((select nullif(m.name, '') from public.members m where m.user_id = (select auth.uid())),
                              (select m.email from public.members m where m.user_id = (select auth.uid())), '');
  end if;
  new.at := now();
  return new;
end $$;
revoke all on function public.stamp_audit() from public, anon, authenticated;
create trigger audit_stamp before insert on public.audit_log for each row execute function public.stamp_audit();

-- ---------------------------------------------------------------- row level security
alter table public.members enable row level security;
alter table public.scenarios enable row level security;
alter table public.app_meta enable row level security;
alter table public.audit_log enable row level security;
alter table public.setup enable row level security;          -- no policies: server only
alter table public.import_tokens enable row level security;  -- no policies: server only

revoke all on public.members, public.scenarios, public.app_meta, public.audit_log, public.setup, public.import_tokens from anon;
revoke all on public.setup, public.import_tokens from authenticated;
revoke insert, update, delete on public.members from authenticated;
revoke update, delete on public.audit_log from authenticated;

create policy "members: see self, admins see all" on public.members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy "scenarios: members read" on public.scenarios for select to authenticated using ((select private.is_member()));
create policy "scenarios: editors add" on public.scenarios for insert to authenticated with check ((select private.can_edit()));
create policy "scenarios: editors change" on public.scenarios for update to authenticated using ((select private.can_edit())) with check ((select private.can_edit()));
create policy "scenarios: editors delete" on public.scenarios for delete to authenticated using ((select private.can_edit()));

create policy "app_meta: members read" on public.app_meta for select to authenticated using ((select private.is_member()));
create policy "app_meta: editors add" on public.app_meta for insert to authenticated with check ((select private.can_edit()));
create policy "app_meta: editors change" on public.app_meta for update to authenticated using ((select private.can_edit())) with check ((select private.can_edit()));

create policy "audit: admins read" on public.audit_log for select to authenticated using ((select private.is_admin()));
create policy "audit: members write own" on public.audit_log for insert to authenticated with check ((select private.is_member()));

-- live updates for signed-in members (realtime honours the rules above)
alter publication supabase_realtime add table public.scenarios, public.app_meta;
