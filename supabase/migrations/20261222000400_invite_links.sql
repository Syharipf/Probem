begin;
create table probem_private.invite_links (
  id uuid primary key default gen_random_uuid(),
  project uuid not null references probem_private.projects on delete cascade,
  role text not null check (role in ('lead','tester','developer','viewer')),
  fingerprint bytea unique not null,
  expires timestamptz not null default (now()+interval '24 hours')
);
create index on probem_private.invite_links(project,expires);
alter table probem_private.invite_links enable row level security;
revoke all on probem_private.invite_links from public,anon,authenticated;

create function public.probem_manage_links(p_id uuid,p_action text,p_role text default null,p_link uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare secret text; created uuid;
begin
  perform probem_private.owner(p_id);
  delete from probem_private.invite_links where project=p_id and expires<=clock_timestamp();
  if p_action='create' then
    if p_role is null or p_role not in ('lead','tester','developer','viewer') then
      raise exception 'Choose a valid member role';
    end if;
    if (select count(*) from probem_private.invite_links where project=p_id)>=50 then
      raise exception 'Revoke a link before creating another';
    end if;
    secret:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    insert into probem_private.invite_links(project,role,fingerprint)
      values(p_id,p_role,sha256(convert_to(secret,'UTF8'))) returning id into created;
  elsif p_action='revoke' then
    delete from probem_private.invite_links where project=p_id and id=p_link;
  elsif p_action is distinct from 'list' then raise exception 'Unknown invitation action';
  end if;
  return jsonb_build_object('token',secret,'id',created,'links',coalesce((
    select jsonb_agg(jsonb_build_object('id',id,'role',role,'expires',expires) order by expires desc)
    from probem_private.invite_links where project=p_id),'[]'));
end $$;

create function public.probem_join_link(p_token text,p_accept boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare address text:=probem_private.email(); invitation probem_private.invite_links;
  target probem_private.projects; fingerprint_value bytea;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_accept is null then
    raise exception 'Invalid invitation';
  end if;
  fingerprint_value:=sha256(convert_to(p_token,'UTF8'));
  -- Same lock order as owner actions. Recheck the grant after acquiring the project lock.
  select p.* into target from probem_private.projects p join probem_private.invite_links l
    on l.project=p.id where l.fingerprint=fingerprint_value for update of p;
  select * into invitation from probem_private.invite_links
    where project=target.id and fingerprint=fingerprint_value and expires>clock_timestamp() for update;
  if not found then raise exception 'Invitation expired, revoked or already used'; end if;
  if target.owner_id=auth.uid() or exists(select from probem_private.access where project=target.id and member=auth.uid())
    then raise exception 'You already have access to this project'; end if;
  if exists(select from probem_private.access where project=target.id and email=address)
    then raise exception 'Resolve the existing email invitation first'; end if;
  if p_accept then
    insert into probem_private.access(project,email,role,member)
      values(target.id,address,invitation.role,auth.uid());
    delete from probem_private.invite_links where id=invitation.id;
  end if;
  return jsonb_build_object('id',target.id,'name',target.name,'role',invitation.role,'expires',invitation.expires);
end $$;
revoke all on function public.probem_manage_links(uuid,text,text,uuid),public.probem_join_link(text,boolean) from public,anon,authenticated;
grant execute on function public.probem_manage_links(uuid,text,text,uuid),public.probem_join_link(text,boolean) to authenticated;
commit;
