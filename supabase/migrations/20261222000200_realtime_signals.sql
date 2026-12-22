-- Realtime carries only invalidations. Project data still requires the sharing RPCs.
create table public.probem_signals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1
);
alter table public.probem_signals enable row level security;
revoke all on public.probem_signals from public, anon, authenticated;
grant select on public.probem_signals to authenticated;
create policy read_own_signal on public.probem_signals for select to authenticated
  using (user_id = (select auth.uid()));

create function probem_private.signal_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  project_ids uuid[];
  affected uuid[];
  pending text[];
begin
  if tg_table_name = 'projects' then
    project_ids := array[old.id,new.id];
    affected := array[old.owner_id,new.owner_id];
    select array_agg(email) into pending from probem_private.access
      where project=any(project_ids) and member is null;
  else
    project_ids := array[old.project,new.project];
    if tg_table_name = 'access' then
      -- Keep the removed member and withdrawn invite in the recipient set.
      affected := array[old.member,new.member];
      pending := array[case when old.member is null then old.email end,
                       case when new.member is null then new.email end];
    end if;
  end if;

  -- On unpublish, FK cascades fire the access trigger for every former member.
  -- Pending users can see project names but should not observe private discussion.
  with recipients as (
    select unnest(affected) as id
    union select owner_id from probem_private.projects where id=any(project_ids)
    union select member from probem_private.access where project=any(project_ids)
    union select u.id from auth.users u
      join auth.identities i on i.user_id=u.id
      where cardinality(pending)>0 and lower(u.email)=any(pending)
        and u.email_confirmed_at is not null and u.is_anonymous is false
        and lower(i.identity_data->>'email')=lower(u.email)
        and (i.provider='email' or (i.provider='google' and i.identity_data->>'email_verified'='true'))
  )
  insert into public.probem_signals(user_id)
    select u.id from recipients r join auth.users u on u.id=r.id order by u.id
  on conflict(user_id) do update set revision=public.probem_signals.revision+1;
  return null;
end $$;
revoke all on function probem_private.signal_change() from public, anon, authenticated;

create trigger signal_projects after insert or update or delete on probem_private.projects
  for each row execute function probem_private.signal_change();
create trigger signal_access after insert or update or delete on probem_private.access
  for each row execute function probem_private.signal_change();
create trigger signal_notes after insert or update or delete on probem_private.notes
  for each row execute function probem_private.signal_change();

alter publication supabase_realtime add table public.probem_signals;
