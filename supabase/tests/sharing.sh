#!/usr/bin/env bash
# Disposable PostgreSQL cluster, Unix socket only. No Supabase account required.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
initdb --no-locale -E UTF8 -D "$tmp/data" -A trust >/dev/null
pg_ctl -D "$tmp/data" -o "-c wal_level=logical -k $tmp -h ''" -l "$tmp/log" start >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" postgres <<'SQL'
create role authenticated;
create role anon;
create publication supabase_realtime;
create schema auth;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key, email text,email_confirmed_at timestamptz,is_anonymous boolean);
create table auth.identities(user_id uuid, provider text, identity_data jsonb);
create function auth.uid() returns uuid language sql as $$select current_setting('mock.id')::uuid$$;
insert into auth.users select md5(i::text)::uuid, i||'@example.org',case when i<>5 then now() end, i=6 from generate_series(1,8)i;
insert into auth.identities select id,case when email in ('1@example.org','3@example.org','4@example.org') then 'google' else 'email' end,
  jsonb_build_object('email',case when email='7@example.org' then 'old@example.org' else email end,
  'email_verified',email<>'4@example.org') from auth.users where email<>'8@example.org';
\i ../migrations/20261222000100_project_sharing.sql
\i ../migrations/20261222000200_realtime_signals.sql
\i ../migrations/20261222000300_hybrid.sql
\i ../migrations/20261222000400_invite_links.sql
set role authenticated;
do $$
declare p uuid; inv uuid; denied text; item record;
begin
  assert not has_function_privilege('anon','probem_hub()','execute');
  assert not has_schema_privilege('authenticated','probem_private','usage');
  perform set_config('mock.id',md5('1'),true);
  p:=probem_publish(null,'QA',0,'{}');
  assert probem_hub()->'projects'->0->>'role'='owner';
  perform probem_publish(p,'QA',1,'[]');
  begin perform probem_publish(p,'QA',1,'{}'); assert false;
  exception when raise_exception then assert sqlerrm like 'Project changed%'; end;
  perform probem_invite(p,' 2@Example.org ','developer');
  perform set_config('mock.id',md5('2'),true);
  inv:=(probem_hub()->'invites'->0->>'id')::uuid;
  assert inv is not null;
  begin perform probem_open(p); assert false;
  exception when raise_exception then assert sqlerrm='Project unavailable'; end;
  perform set_config('mock.id',md5('3'),true);
  begin perform probem_respond(inv,true); assert false;
  exception when raise_exception then assert sqlerrm='Invitation unavailable'; end;
  perform set_config('mock.id',md5('2'),true);
  perform probem_respond(inv,false);
  assert probem_hub()->'invites'='[]'::jsonb;
  for item in select * from (values ('developer','fix'),('tester','test'),('lead','review'),('viewer',null)) as t(r,k) loop
    perform set_config('mock.id',md5('1'),true);
    perform probem_invite(p,'2@example.org',item.r);
    perform set_config('mock.id',md5('2'),true);
    perform probem_respond((probem_hub()->'invites'->0->>'id')::uuid,true);
    assert probem_open(p)->>'role'=item.r;
    assert probem_open(p)->'members'='[]'::jsonb;
    if item.k is not null then perform probem_note(p,item.k,'ok'); end if;
    foreach denied in array array['fix','test','review'] loop
      if denied is distinct from item.k then
        begin perform probem_note(p,denied,'bad'); assert false;
        exception when raise_exception then assert sqlerrm like 'Not allowed%'; end;
      end if;
    end loop;
    begin perform probem_unpublish(p); assert false;
    exception when raise_exception then assert sqlerrm='Owner access required'; end;
    perform set_config('mock.id',md5('1'),true);
    assert probem_open(p)->'members'->0->>'role'=item.r;
    perform probem_revoke(p,'2@example.org');
    perform set_config('mock.id',md5('2'),true);
    assert probem_hub()->'projects'='[]'::jsonb;
  end loop;
  -- Unverified Google, unconfirmed email, anonymous, stale address, missing identity.
  for i in 4..8 loop
    perform set_config('mock.id',md5(i::text),true);
    begin perform probem_hub(); assert false;
    exception when raise_exception then assert sqlerrm='Verified email or Google account required'; end;
  end loop;
  perform set_config('mock.id',md5('1'),true);
  assert jsonb_array_length(probem_open(p)->'notes')=3;
  perform probem_unpublish(p);
  assert probem_hub()->'projects'='[]'::jsonb;
end $$;
\i signals.sql
\i hybrid.sql
\i links.sql
SQL
echo 'Sharing tests passed'
