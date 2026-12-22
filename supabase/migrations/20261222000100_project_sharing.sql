create schema probem_private;
revoke all on schema probem_private from public, anon, authenticated;

create table probem_private.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 256),
  version integer not null default 1,
  reports jsonb not null check (jsonb_typeof(reports) in ('object','array') and octet_length(reports::text) <= 8388608)
);
create index on probem_private.projects(owner_id);

-- A pending row becomes a membership bound to the accepting user's UUID.
create table probem_private.access (
  id uuid primary key default gen_random_uuid(),
  project uuid not null references probem_private.projects on delete cascade,
  email text not null check (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  role text not null check (role in ('lead','tester','developer','viewer')),
  member uuid references auth.users on delete cascade,
  unique (project,email),
  unique (project,member)
);
create index on probem_private.access(member);
create index on probem_private.access(email) where member is null;

create table probem_private.notes (
  id bigint generated always as identity primary key,
  project uuid not null references probem_private.projects on delete cascade,
  author text not null,
  kind text not null check (kind in ('review','fix','test')),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on probem_private.notes(project,id);
alter table probem_private.projects enable row level security;
alter table probem_private.access enable row level security;
alter table probem_private.notes enable row level security;
revoke all on all tables in schema probem_private from public, anon, authenticated;

create function probem_private.email() returns text
language plpgsql stable set search_path = '' as $$
declare address text;
begin
  select lower(u.email) into address from auth.users u
    join auth.identities i on i.user_id = u.id
    where u.id = auth.uid() and u.email_confirmed_at is not null
      and u.is_anonymous is false and nullif(btrim(u.email),'') is not null
      and lower(i.identity_data->>'email') = lower(u.email)
      and (i.provider = 'email' or (i.provider = 'google' and i.identity_data->>'email_verified' = 'true'));
  if address is null then raise exception 'Verified email or Google account required'; end if;
  return address;
end $$;

create function probem_private.owner(p_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform probem_private.email();
  perform 1 from probem_private.projects where id = p_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Owner access required'; end if;
end $$;

create function public.probem_hub() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare address text := probem_private.email();
begin
  return jsonb_build_object(
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'version',p.version,'role',
        case when p.owner_id = auth.uid() then 'owner' else a.role end) order by p.name,p.id)
      from probem_private.projects p left join probem_private.access a on a.project=p.id and a.member=auth.uid()
      where p.owner_id = auth.uid() or a.member is not null
    ),'[]'),
    'invites',coalesce((
      select jsonb_agg(jsonb_build_object('id',a.id,'name',p.name,'role',a.role) order by p.name,a.id)
      from probem_private.access a join probem_private.projects p on p.id=a.project
      where a.email=address and a.member is null
    ),'[]')
  );
end $$;

create function public.probem_publish(p_id uuid,p_name text,p_version integer,p_reports jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null then
    perform probem_private.email();
    if coalesce(p_version,0) <> 0 then raise exception 'Invalid initial version'; end if;
    insert into probem_private.projects(owner_id,name,reports) values(auth.uid(),btrim(p_name),p_reports)
      returning id into p_id;
  else
    perform probem_private.owner(p_id);
    update probem_private.projects set name=btrim(p_name),reports=p_reports,version=version+1
      where id=p_id and version=p_version;
    if not found then raise exception 'Project changed. Refresh before publishing.'; end if;
  end if;
  return p_id;
end $$;

create function public.probem_open(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform probem_private.email();
  select jsonb_build_object('id',p.id,'name',p.name,'version',p.version,'reports',p.reports,
    'role',case when p.owner_id=auth.uid() then 'owner' else a.role end,
    'members',coalesce((select jsonb_agg(jsonb_build_object('email',m.email,'role',m.role) order by m.email)
      from probem_private.access m where p.owner_id=auth.uid() and m.project=p.id and m.member is not null),'[]'),
    'pending',coalesce((select jsonb_agg(jsonb_build_object('email',m.email,'role',m.role) order by m.email)
      from probem_private.access m where p.owner_id=auth.uid() and m.project=p.id and m.member is null),'[]'),
    'notes',coalesce((select jsonb_agg(jsonb_build_object('author',n.author,'kind',n.kind,'text',n.body,'at',n.created_at) order by n.id)
      from probem_private.notes n where n.project=p.id),'[]'))
  into result from probem_private.projects p left join probem_private.access a on a.project=p.id and a.member=auth.uid()
  where p.id=p_id and (p.owner_id=auth.uid() or a.member is not null);
  if result is null then raise exception 'Project unavailable'; end if;
  return result;
end $$;

create function public.probem_invite(p_id uuid,p_email text,p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare address text := lower(btrim(p_email));
begin
  perform probem_private.owner(p_id);
  if address=probem_private.email() then raise exception 'Already the owner'; end if;
  insert into probem_private.access(project,email,role) values(p_id,address,p_role)
    on conflict(project,email) do nothing;
  if not found then raise exception 'Already invited or joined'; end if;
end $$;

create function public.probem_respond(p_invite uuid,p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare address text := probem_private.email();
begin
  if p_accept then
    update probem_private.access set member=auth.uid() where id=p_invite and email=address and member is null;
  elsif not p_accept then
    delete from probem_private.access where id=p_invite and email=address and member is null;
  else raise exception 'Response required';
  end if;
  if not found then raise exception 'Invitation unavailable'; end if;
end $$;

create function public.probem_revoke(p_id uuid,p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform probem_private.owner(p_id);
  delete from probem_private.access where project=p_id and email=lower(btrim(p_email));
  if not found then raise exception 'Member or invitation unavailable'; end if;
end $$;

create function public.probem_note(p_id uuid,p_kind text,p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor text;
begin
  perform probem_private.email();
  -- Serialize against membership removal, then read the current role.
  select 'owner' into actor from probem_private.projects
    where id=p_id and owner_id=auth.uid();
  if not found then
    select role into actor from probem_private.access
      where project=p_id and member=auth.uid() for share;
  end if;
  if actor is null or not (actor='owner' or (actor='lead' and p_kind='review')
    or (actor='tester' and p_kind='test') or (actor='developer' and p_kind='fix'))
  then raise exception 'Not allowed to post this note'; end if;
  insert into probem_private.notes(project,author,kind,body) values(p_id,actor,p_kind,btrim(p_text));
end $$;

revoke all on all functions in schema probem_private from public, anon, authenticated;
revoke all on function public.probem_hub(), public.probem_publish(uuid,text,integer,jsonb),
  public.probem_open(uuid), public.probem_invite(uuid,text,text), public.probem_respond(uuid,boolean),
  public.probem_revoke(uuid,text), public.probem_note(uuid,text,text) from public, anon, authenticated;
grant execute on function public.probem_hub(), public.probem_publish(uuid,text,integer,jsonb),
  public.probem_open(uuid), public.probem_invite(uuid,text,text), public.probem_respond(uuid,boolean),
  public.probem_revoke(uuid,text), public.probem_note(uuid,text,text) to authenticated;

create function public.probem_unpublish(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform probem_private.owner(p_id);
  delete from probem_private.projects where id=p_id;
end $$;
revoke all on function public.probem_unpublish(uuid) from public, anon, authenticated;
grant execute on function public.probem_unpublish(uuid) to authenticated;
