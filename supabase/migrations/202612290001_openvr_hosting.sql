-- Run as the database owner. Give openvr_runtime a separate generated password
-- outside this file. The launcher uses the transaction pooler, never PostgREST.
begin;
do $$
begin
  if not exists (select from pg_roles where rolname = 'openvr_runtime') then
    create role openvr_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;
end $$;
create schema if not exists openvr;
revoke all on schema openvr from public, anon, authenticated;
grant usage on schema openvr to openvr_runtime;

-- A single append-only activation row switches every server to the same store.
-- Until it exists, old project reads work but metadata writes fail closed.
create table if not exists openvr.activation (
  id integer primary key check (id = 1),
  activated_at timestamptz not null default now(),
  imported integer not null check (imported >= 0)
);
create table if not exists openvr.profiles (
  id text primary key check (id ~ '^[a-f0-9]{32}$'),
  handle text not null check (handle ~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$'),
  updated_at timestamptz not null default now()
);
create unique index if not exists openvr_handle on openvr.profiles (lower(handle));

-- Bounded project aggregates (20 members, 12 releases) keep each ACL,
-- review and active release in one atomic compare-and-swap. Projection views
-- below make them queryable without copying auth or publication decisions.
create table if not exists openvr.projects (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and data ? 'id' and data->>'id' = id),
  tag uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  owner_id text generated always as (data->>'owner') stored,
  title text generated always as (data->>'title') stored,
  visibility text generated always as (data->>'visibility') stored,
  active_release text generated always as (data->>'active') stored,
  featured_release text generated always as (data->>'featured') stored,
  revision bigint generated always as ((data->>'revision')::bigint) stored not null,
  removed boolean generated always as (coalesce((data->>'removed')::boolean, false)) stored,
  check (owner_id is null or owner_id ~ '^[a-f0-9]{32}$'),
  check (removed or ((owner_id is not null or data ? 'external') and title is not null
    and visibility is not null and visibility in ('private','public','unlisted')
    and jsonb_typeof(data->'members') = 'array' and jsonb_array_length(data->'members') <= 20
    and jsonb_typeof(data->'versions') = 'array' and jsonb_array_length(data->'versions') <= 12)),
  check (visibility = 'private' or removed or active_release is not null)
);
create index if not exists openvr_owner on openvr.projects (owner_id, id) where not removed;
create index if not exists openvr_members on openvr.projects using gin ((data->'members')) where not removed;
create index if not exists openvr_discovery on openvr.projects (id) where visibility = 'public' and not removed;

create or replace view openvr.memberships with (security_invoker=true) as
select id as project_id, owner_id as account_id, 'owner'::text as permission
from openvr.projects where not removed and owner_id is not null
union all
select p.id, m.account_id, 'editor'::text
from openvr.projects p cross join lateral jsonb_array_elements_text(p.data->'members') m(account_id)
where not p.removed;

create or replace view openvr.releases with (security_invoker=true) as
select p.id as project_id, r->>'id' as release_id, r->>'number' as version,
       r->>'review' as review, (r->>'bytes')::bigint as stored_bytes,
       coalesce((r->>'archiveBytes')::bigint, 0) as archive_bytes,
       (r->>'createdAt')::timestamptz as created_at, r->'update' as release_notes,
       case when p.active_release = r->>'id' then p.visibility else 'private' end as visibility
from openvr.projects p cross join lateral jsonb_array_elements(p.data->'versions') r
where not p.removed;

create or replace view openvr.deployments with (security_invoker=true) as
select p.id as project_id, d->>'id' as deployment_id, d->>'releaseId' as release_id,
       d->>'uploader' as uploader_id, d->>'review' as review, d->'findings' as findings,
       d->'validation' as validation, (d->>'createdAt')::timestamptz as created_at,
       case when p.active_release = d->>'releaseId' and p.visibility in ('public','unlisted')
            then 'published' else d->>'stage' end as stage
from openvr.projects p cross join lateral jsonb_array_elements(p.data->'deployments') d
where not p.removed;

-- Only opaque credential digests, never raw passwords, tokens or OAuth grants.
create table if not exists openvr.credentials (
  id text primary key check (id ~ '^(sessions|devices|codes)/[a-f0-9]{64}$'),
  data jsonb not null,
  tag uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  expires_ms bigint generated always as ((data->>'expires')::bigint) stored not null,
  account_id text generated always as (data->>'id') stored,
  terminal boolean generated always as (coalesce((data->>'terminal')::boolean, false)) stored
);
create index if not exists openvr_expiration on openvr.credentials (expires_ms);
create index if not exists openvr_terminals on openvr.credentials (account_id,id) where terminal;
create table if not exists openvr.quotas (
  id text primary key check (id ~ '^[a-f0-9]{32}$'), data jsonb not null,
  tag uuid not null default gen_random_uuid(), updated_at timestamptz not null default now()
);
create table if not exists openvr.statistics (
  id text primary key references openvr.projects (id), data jsonb not null,
  tag uuid not null default gen_random_uuid(), updated_at timestamptz not null default now(),
  plays bigint generated always as ((data->>'plays')::bigint) stored
);

-- No privileges through the public Data API, including on new objects.
revoke all on all tables in schema openvr from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['activation','profiles','projects','credentials','quotas','statistics'] loop
    execute format('alter table openvr.%I enable row level security', t);
    execute format('drop policy if exists backend on openvr.%I', t);
    execute format('create policy backend on openvr.%I for all to openvr_runtime using (true) with check (true)', t);
  end loop;
end $$;
grant select on all tables in schema openvr to openvr_runtime;
grant insert on openvr.activation to openvr_runtime;
grant insert, update on openvr.profiles, openvr.projects, openvr.quotas to openvr_runtime;
grant insert, update, delete on openvr.credentials, openvr.statistics to openvr_runtime;
commit;
