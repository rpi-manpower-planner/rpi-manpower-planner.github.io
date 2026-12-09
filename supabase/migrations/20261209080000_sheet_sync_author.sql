-- The sheet push (account service, no user session) now refreshes the sheet plans on the server itself.
-- Writes without a signed-in user are labelled "Sheet sync" instead of an empty author, in the plan stamp and the activity log.

create or replace function public.stamp_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if (select auth.uid()) is null then
    new.updated_by_name := 'Sheet sync';
  else
    new.updated_by_name := coalesce((select nullif(m.name, '') from public.members m where m.user_id = (select auth.uid())),
                                    (select m.email from public.members m where m.user_id = (select auth.uid())), '');
  end if;
  if tg_op = 'UPDATE' then new.version := old.version + 1; else new.version := 1; end if;
  return new;
end $$;
revoke all on function public.stamp_write() from public, anon, authenticated;

create or replace function private.log_scenario_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who text := case when (select auth.uid()) is null then 'Sheet sync' else '' end; -- a signed-in author is filled in by stamp_audit
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (action, scenario_id, user_name) values (left('Created plan "' || new.name || '"', 300), new.id, who);
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (action, scenario_id, user_name) values (left('Deleted plan "' || old.name || '"', 300), old.id, who);
  elsif new.data is distinct from old.data or new.name is distinct from old.name then
    insert into public.audit_log (action, scenario_id, user_name)
    values (left(new.name || ': ' || coalesce(nullif(new.data -> 'log' -> 0 ->> 'msg', ''), 'changed'), 300), new.id, who);
  end if;
  return null;
end $$;
revoke all on function private.log_scenario_change() from public, anon, authenticated;
