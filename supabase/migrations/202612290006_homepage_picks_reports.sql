-- Homepage picks, official games, takedowns, player reports and link names. Apply as the schema owner just
-- before deploying the functions that use them. Earlier functions ignore all
-- of it, so the site keeps working in between.
begin;
set local lock_timeout = '5s';

-- An admin's pick lives on the project record beside its visibility. Every
-- public game was listed until now, so keep exactly those on the homepage.
-- Releases that exist today were shared by their own hosts. Mark them, so the
-- old links lead to the game's permanent address. This runs once. Applying the
-- file again must not add games that no admin picked.
do $$
begin
  if to_regclass('openvr.reports') is not null then return; end if;
  update openvr.projects set tag = gen_random_uuid(), updated_at = now(), data = data ||
    jsonb_build_object('versions', coalesce((
      select jsonb_agg(v || '{"shared":true}' order by n) from jsonb_array_elements(data->'versions') with ordinality as t(v, n)
    ), '[]')) ||
    case when visibility <> 'public' or active_release is null then '{}' else jsonb_build_object(
      'homepage', jsonb_build_object('version', active_release, 'by', jsonb_build_object('name', 'migration'),
        'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
      'featured', case when featured_release = active_release then active_release end,
      'publishedAt', coalesce((
        select v->>'createdAt' from jsonb_array_elements(data->'versions') v where v->>'id' = active_release limit 1
      ), to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))) end
  where not removed;
  -- OpenVR's own workshop is an external entry that only an operator could add.
  -- Creator games become official on the admin page.
  update openvr.projects set tag = gen_random_uuid(), updated_at = now(), data = data ||
    jsonb_build_object('official', jsonb_build_object('version', active_release, 'by', jsonb_build_object('name', 'migration'),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
  where id = 'hands-on-practice' and data ? 'external' and data->>'publisher' = 'OpenVR' and not removed;
end $$;
create index if not exists openvr_listed on openvr.projects (id)
  where visibility = 'public' and not removed and data ? 'homepage';
create index if not exists openvr_official on openvr.projects (id)
  where visibility = 'public' and not removed and data ? 'official';
create index if not exists openvr_blocked on openvr.projects (id)
  where data ? 'blocked' and not removed;

-- Free text from players without accounts. No address, account or network
-- identifier is stored. Closing a report drops its text and keeps who closed it.
create table if not exists openvr.reports (
  id text primary key check (id ~ '^[a-z2-7]{26}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 8192),
  tag uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  project_id text generated always as (data->>'project') stored not null
);
create index if not exists openvr_open_reports on openvr.reports (id) where not data ? 'closed';
alter table openvr.reports enable row level security;
revoke all on openvr.reports from public, anon, authenticated, openvr_runtime;
grant select, insert, update on openvr.reports to openvr_runtime;
drop policy if exists backend on openvr.reports;
create policy backend on openvr.reports for all to openvr_runtime using (true) with check (true);

-- Link names, as in https://NAME.openvr.dev/. The primary key settles two
-- simultaneous claims. A row outlives a rename and a deleted game, so nobody
-- else can take over links that people shared.
create table if not exists openvr.names (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(id) between 3 and 40),
  data jsonb not null check (jsonb_typeof(data) = 'object' and (data ? 'held' or data->>'project' is not null)),
  tag uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  project_id text generated always as (data->>'project') stored
);
create index if not exists openvr_name_project on openvr.names (project_id);
alter table openvr.names enable row level security;
revoke all on openvr.names from public, anon, authenticated, openvr_runtime;
grant select, insert, update, delete on openvr.names to openvr_runtime;
drop policy if exists backend on openvr.names;
create policy backend on openvr.names for all to openvr_runtime using (true) with check (true);

-- The same rules as library/server/names.mjs.
create or replace function pg_temp.fold(name text) returns text language sql immutable as $$
  select replace(replace(translate(replace(name, '-', ''), '01i34578', 'olleastb'), 'vv', 'w'), 'rn', 'm')
$$;
create or replace function pg_temp.slug(title text) returns text language sql immutable as $$
  select regexp_replace(left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    lower(regexp_replace(normalize(title, NFKD), '[\u0300-\u036f]', '', 'g')),
    '[''’]', '', 'g'), '[^a-z0-9]+', '-', 'g'), '^-|-$', '', 'g'), '^g-', 'g'), 40), '-$', '')
$$;
create or replace function pg_temp.allowed(name text) returns boolean language sql immutable as $$
  select name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(name) between 3 and 40 and name !~ '^g-'
    and pg_temp.fold(name) not like '%' || pg_temp.fold('openvr') || '%'
    and pg_temp.fold(name) not like '%' || pg_temp.fold('oasissim') || '%'
    and name !~ '(^|-)sign-(in|on|up)(-|$)'
    and replace(name, '-', '') !~ '^(www|web|api|app|cdn|ns|mx|mail|smtp|imap|pop|ftp|play|admin|static)[0-9]+$'
    and not exists (select from regexp_split_to_table(name, '-') part
      join unnest(array['login','logon','signin','signon','signup','password','passwords','oauth','auth','sso','verify','verification']) word
        on pg_temp.fold(part) = pg_temp.fold(word))
    and not exists (select from regexp_split_to_table($reserved$
    electrical play www web api app apps admin administrator root login logon signin signon signup register
    logout oauth auth sso account accounts myaccount profile profiles user users settings security secure
    verify verification password passwords billing pay payment payments checkout support help helpdesk
    contact about legal terms privacy abuse report reports status docs documentation blog news press careers
    jobs mail email webmail smtp imap pop ftp dns cdn static assets asset media images img files file
    download downloads upload uploads dev developer developers staging stage test testing preview previews
    beta internal system server host hosting console dashboard creator creators publish publisher library
    catalog gallery store shop home index official team staff moderator moderation mod mcp cli agent agents
    pair assist draft drafts release releases game games port porter oasis oasissimulations localhost google
    meta oculus vercel supabase
    $reserved$, '\s+') word where word <> '' and pg_temp.fold(name) = pg_temp.fold(word))
$$;

-- Name every live hosted game after its title, oldest first. The first line of
-- the order keeps the name Duskwand already uses for that game alone. Safe to
-- apply again: it only names live games that still have none.
do $$
declare
  game record; stem text; option text; done boolean;
begin
  for game in
    select id, title, owner_id from openvr.projects
    where not removed and not data ? 'external' and not data ? 'link' and not data ? 'linkTaken' and active_release is not null
      and (visibility in ('public', 'unlisted') or id = 'lccv73t3fig6wl47y5bxqiqn4a')
    order by id = 'lccv73t3fig6wl47y5bxqiqn4a' desc,
      (select min(v->>'createdAt') from jsonb_array_elements(data->'versions') v), id
    for update
  loop
    stem := pg_temp.slug(game.title);
    done := false;
    foreach option in array array[stem, left(stem, 35) || '-game'] ||
      (select array_agg(left(coalesce(nullif(stem, ''), 'game'), 37) || '-' || n) from generate_series(2, 99) n) ||
      array['game-' || left(game.id, 8), 'game-' || left(game.id, 16)]
    loop
      option := replace(option, '--', '-');
      continue when not pg_temp.allowed(option);
      insert into openvr.names (id, data) values (option, jsonb_build_object('project', game.id, 'owner', game.owner_id,
        'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))) on conflict (id) do nothing;
      done := found;
      exit when done;
    end loop;
    if not done then raise exception 'No free link name for game %', game.id; end if;
    update openvr.projects set data = data || jsonb_build_object('link', option), tag = gen_random_uuid(), updated_at = now()
      where id = game.id;
  end loop;
end $$;
commit;
