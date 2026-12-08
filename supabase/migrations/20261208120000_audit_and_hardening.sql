-- After the security and logic audit (8 Dec 2026).

-- 1. Plan ids: letters, digits, dot, dash, underscore only (they end up inside page markup).
alter table public.scenarios add constraint scenarios_id_format check (id ~ '^[A-Za-z0-9_.-]{1,80}$');

-- 2. New rows always start at version 1, whatever the client sends.
create or replace function public.stamp_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  new.updated_by_name := coalesce((select nullif(m.name, '') from public.members m where m.user_id = (select auth.uid())),
                                  (select m.email from public.members m where m.user_id = (select auth.uid())), '');
  if tg_op = 'UPDATE' then new.version := old.version + 1; else new.version := 1; end if;
  return new;
end $$;
revoke all on function public.stamp_write() from public, anon, authenticated;

-- 3. The activity log is written by the database itself: every plan change and sheet-data change, with the real author.
create or replace function private.log_scenario_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (action, scenario_id) values (left('Created plan "' || new.name || '"', 300), new.id);
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (action, scenario_id) values (left('Deleted plan "' || old.name || '"', 300), old.id);
  elsif new.data is distinct from old.data or new.name is distinct from old.name then
    insert into public.audit_log (action, scenario_id)
    values (left(new.name || ': ' || coalesce(nullif(new.data -> 'log' -> 0 ->> 'msg', ''), 'changed'), 300), new.id);
  end if;
  return null;
end $$;
revoke all on function private.log_scenario_change() from public, anon, authenticated;
create trigger scenarios_audit after insert or update or delete on public.scenarios for each row execute function private.log_scenario_change();

create or replace function private.log_meta_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and new.key in ('seed', 'bundle', 'extract_config') and new.value is distinct from old.value then
    insert into public.audit_log (action, detail) values ('Loaded new Manpower sheet data', new.key);
  end if;
  return null;
end $$;
revoke all on function private.log_meta_change() from public, anon, authenticated;
create trigger app_meta_audit after update on public.app_meta for each row execute function private.log_meta_change();

create or replace function private.log_meta_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and new.key in ('seed', 'bundle', 'extract_config') then
    insert into public.audit_log (action, detail) values ('Loaded new Manpower sheet data', new.key);
  end if;
  return null;
end $$;
revoke all on function private.log_meta_insert() from public, anon, authenticated;
create trigger app_meta_audit_insert after insert on public.app_meta for each row execute function private.log_meta_insert();

-- members can no longer write log lines themselves (nothing to forge, nothing to flood)
drop policy if exists "audit: members write own" on public.audit_log;
revoke insert on public.audit_log from authenticated;

-- a password change is logged by the same call that clears the temporary-password flag
create or replace function public.password_changed() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return; end if;
  update public.members set must_change_password = false where user_id = (select auth.uid());
  insert into public.audit_log (action) values ('Changed own password');
end $$;
revoke all on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;

-- 4. Never zero admins, even if two admins demote or remove each other at the same moment.
create or replace function private.keep_one_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    perform pg_advisory_xact_lock(hashtext('rpi-planner-last-admin'));
    if (select count(*) from public.members where role = 'admin' and user_id <> old.user_id) = 0 then
      raise exception 'last_admin' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $$;
revoke all on function private.keep_one_admin() from public, anon, authenticated;
create trigger members_keep_one_admin before update or delete on public.members for each row execute function private.keep_one_admin();

-- 5. Tidy grants: nothing beyond what the rules need.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
