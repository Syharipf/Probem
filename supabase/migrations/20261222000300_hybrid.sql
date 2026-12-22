-- Live collaboration is separate from the signed desktop snapshot.
begin;
create table probem_private.cloud_tokens (
  project uuid references probem_private.projects on delete cascade,
  member uuid references auth.users on delete cascade,
  membership uuid references probem_private.access on delete cascade,
  fingerprint bytea not null unique,
  writable boolean not null,
  expires timestamptz not null,
  primary key(project,member)
);
create table probem_private.activity (
  id bigint generated always as identity primary key,
  project uuid not null references probem_private.projects on delete cascade,
  actor uuid references auth.users on delete set null,
  role text not null,
  defect text not null,
  source_key jsonb not null,
  status text not null,
  evidence text check(length(evidence) between 1 and 4000),
  screenshot bytea check(octet_length(screenshot)<=1048576),
  created_at timestamptz not null default now()
);
create index on probem_private.activity(project,defect,id desc);
alter table probem_private.cloud_tokens enable row level security;
alter table probem_private.activity enable row level security;
revoke all on probem_private.cloud_tokens,probem_private.activity from public,anon,authenticated;

create function probem_private.project_role(pid uuid, who uuid) returns text
language sql stable set search_path='' as $$
  select case when p.owner_id=who then 'owner' else a.role end
  from probem_private.projects p left join probem_private.access a
    on a.project=p.id and a.member=who
  where p.id=pid
$$;

create function public.probem_cloud_token(p_id uuid,p_minutes integer,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor text; secret text; deadline timestamptz; access_id uuid;
begin
  perform probem_private.email();
  perform 1 from probem_private.projects where id=p_id for update;
  actor:=probem_private.project_role(p_id,auth.uid());
  if actor is null then raise exception 'Project unavailable'; end if;
  if p_minutes is null then
    delete from probem_private.cloud_tokens where project=p_id and member=auth.uid();
    return '{}'::jsonb;
  end if;
  if p_minutes not between 1 and 525600 or p_write is null or
     (p_write and actor not in ('developer','tester','owner')) then
    raise exception 'Invalid duration or access level';
  end if;
  select id into access_id from probem_private.access where project=p_id and member=auth.uid();
  secret:=gen_random_uuid()::text||gen_random_uuid()::text;
  deadline:=clock_timestamp()+make_interval(mins=>p_minutes);
  insert into probem_private.cloud_tokens values(p_id,auth.uid(),access_id,
    sha256(convert_to(secret,'UTF8')),p_write,deadline)
  on conflict(project,member) do update set fingerprint=excluded.fingerprint,
    writable=excluded.writable,expires=excluded.expires,membership=excluded.membership;
  return jsonb_build_object('token',secret,'expiresAt',floor(extract(epoch from deadline)));
end $$;

-- Only current-revision findings participate. A new local retest supersedes prior cloud work.
create function probem_private.board(pid uuid) returns jsonb
language sql stable set search_path='' as $$
  with published as (
    select distinct on (r->>'Defect') r, jsonb_build_array(r->'Revision',r->'Case',r->'Attempt',r->'Retest') as stamp
    from probem_private.projects p
    cross join lateral jsonb_path_query(p.reports,'$[*]') doc
    cross join lateral jsonb_path_query(doc,'$.sections[*] ? (@.name == "Defects").rows[*]') r
    where p.id=pid and r->>'Defect' ~ '^DEF-[0-9]{3,16}$' and r->'Revision'=doc->'revision'
      and r->>'Status' in ('open','triaged','fixing','ready-for-retest','reopened','closed')
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',r->>'Defect','title',left(r->>'Title',120),
    'case',left(r->>'Case',32),'severity',left(r->>'Severity',20),
    'source',stamp,'status',case when r->>'Status'='closed' then 'closed'
      else coalesce(last_event.status,r->>'Status') end) order by r->>'Defect'),'[]')
  from published left join lateral (
    select status from probem_private.activity where project=pid and defect=r->>'Defect'
      and source_key=stamp order by id desc limit 1
  ) last_event on true
$$;

alter function public.probem_open(uuid) rename to probem_snapshot;
revoke all on function public.probem_snapshot(uuid) from public,anon,authenticated;
create function public.probem_open(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select public.probem_snapshot(p_id) || jsonb_build_object('board',probem_private.board(p_id),
    'activity',coalesce((select jsonb_agg(row order by row.id desc) from
      (select id::text as id,role,defect,status,evidence,created_at as at,screenshot is not null as image
       from probem_private.activity where project=p_id order by id desc limit 100) row),'[]'))
$$;

create function public.probem_screenshot(p_id uuid,p_event bigint) returns text
language plpgsql stable security definer set search_path='' as $$
begin
  perform probem_private.email();
  if probem_private.project_role(p_id,auth.uid()) is null then raise exception 'Project unavailable'; end if;
  return (select replace(encode(screenshot,'base64'),E'\n','') from probem_private.activity
    where project=p_id and id=p_event);
end $$;

create function probem_private.advance(pid uuid,who uuid,ver integer,ref text,action text,body text,image text)
returns jsonb language plpgsql set search_path='' as $$
declare actor text; item jsonb; next_status text; picture bytea; v integer;
begin
  select version into v from probem_private.projects where id=pid for update;
  actor:=probem_private.project_role(pid,who);
  if actor is null or actor not in ('developer','tester','owner') then raise exception 'Write access denied'; end if;
  if ver is distinct from v then raise exception 'Project changed. Refresh and review the new version.'; end if;
  select value into item from jsonb_array_elements(probem_private.board(pid)) where value->>'id'=ref;
  if item is null then raise exception 'Unknown defect'; end if;
  body:=nullif(btrim(body),'');
  if action='advance' then
    next_status:=case item->>'status' when 'open' then 'triaged' when 'reopened' then 'triaged'
      when 'triaged' then 'fixing' when 'fixing' then 'ready-for-retest' end;
  elsif action in ('pass','fail') and actor in ('owner','tester') and item->>'status'='ready-for-retest' and body is not null then
    next_status:=case action when 'pass' then 'closed' else 'reopened' end;
  elsif action='evidence' and body is not null then
    next_status:=item->>'status';
  end if;
  if next_status is null then raise exception 'Transition denied or retest evidence required'; end if;
  if image is not null then
    if length(image)>1398104 then raise exception 'Screenshot too large'; end if;
    picture:=decode(image,'base64');
    if substring(picture from 1 for 3)<>decode('ffd8ff','hex') then raise exception 'Expected JPEG screenshot'; end if;
  end if;
  insert into probem_private.activity(project,actor,role,defect,source_key,status,evidence,screenshot)
    values(pid,who,actor,ref,item->'source',next_status,body,picture);
  update probem_private.projects set version=version+1 where id=pid;
  return jsonb_build_object('version',v+1,'id',ref,'status',next_status);
end $$;

create function public.probem_finding(p_id uuid,p_version integer,p_ref text,p_action text,p_text text,p_image text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform probem_private.email();
  return probem_private.advance(p_id,auth.uid(),p_version,p_ref,p_action,p_text,p_image);
end $$;

-- STDIO clients use a project grant, never an end user's Supabase session.
create function public.probem_cloud_mcp(p_id uuid,p_token text,p_tool text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid; actor text; can_write boolean; p probem_private.projects; result jsonb;
begin
  if length(p_token)<>72 or p_token is null then raise exception 'Invalid cloud token'; end if;
  if p_tool='probem_transition_defect' then
    perform 1 from probem_private.projects where id=p_id for update;
  end if;
  select g.member,g.writable into who,can_write from probem_private.cloud_tokens g
    join auth.users u on u.id=g.member
    where g.project=p_id and g.fingerprint=sha256(convert_to(p_token,'UTF8'))
      and g.expires>clock_timestamp() and u.email_confirmed_at is not null and u.is_anonymous is false
      and exists(select from auth.identities i where i.user_id=u.id and lower(i.identity_data->>'email')=lower(u.email)
        and (i.provider='email' or (i.provider='google' and i.identity_data->>'email_verified'='true')))
    for share of g;
  actor:=probem_private.project_role(p_id,who);
  if actor is null then raise exception 'Invalid or expired cloud token'; end if;
  select * into strict p from probem_private.projects where id=p_id;
  result:=jsonb_build_object('name',p.name,'role',actor,'version',p.version,
     'writable',can_write and actor in ('owner','tester','developer'));
  if p_tool='probem_overview' then return result;
  elsif p_tool='probem_list_defects' then
    return result || jsonb_build_object('defects',probem_private.board(p_id));
  elsif p_tool='probem_report' then
    if (p_args->>'index') ~ '^[0-5]$' then
      return result || jsonb_build_object('report',p.reports->((p_args->>'index')::integer));
    end if;
  elsif p_tool='probem_transition_defect' and can_write then
    return probem_private.advance(p_id,who,(p_args->>'version')::integer,p_args->>'id','advance',null,null);
  end if;
  raise exception 'Tool unavailable';
end $$;

revoke all on all functions in schema probem_private from public,anon,authenticated;
revoke all on function public.probem_open(uuid), public.probem_cloud_token(uuid,integer,boolean),
  public.probem_finding(uuid,integer,text,text,text,text),public.probem_screenshot(uuid,bigint),
  public.probem_cloud_mcp(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.probem_open(uuid),public.probem_cloud_token(uuid,integer,boolean),
  public.probem_finding(uuid,integer,text,text,text,text),public.probem_screenshot(uuid,bigint) to authenticated;
grant execute on function public.probem_cloud_mcp(uuid,text,text,jsonb) to anon;
commit;
