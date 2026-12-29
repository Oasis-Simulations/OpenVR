-- Apply as the schema owner. Seed the ledger and install its trigger under
-- the same write lock. Existing projects can still be read during the scan.
begin;
set local lock_timeout = '5s';
lock table openvr.projects in share row exclusive mode;

create table if not exists openvr.storage_usage (
  scope text primary key check (scope = '*' or scope ~ '^[a-f0-9]{32}$'),
  used_bytes bigint not null check (used_bytes >= 0)
);
alter table openvr.storage_usage enable row level security;
revoke all on openvr.storage_usage from public, anon, authenticated, openvr_runtime;
grant select on openvr.storage_usage to openvr_runtime;
drop policy if exists read_usage on openvr.storage_usage;
create policy read_usage on openvr.storage_usage for select to openvr_runtime using (true);

-- A version's bytes already include any archive. Until preview creates the
-- version, reserve the entire deployment even if only one chunk has arrived.
-- Presentation image slots have separate per-image limits.
create or replace function openvr.project_storage_bytes(project jsonb)
returns bigint language plpgsql immutable strict set search_path = '' as $$
declare
  amount text;
  total bigint := 0;
begin
  if (project->>'removed')::boolean or jsonb_typeof(project->'external') = 'object' then
    return 0;
  end if;
  for amount in
    select v->>'bytes' from jsonb_array_elements(project->'versions') v
    union all
    select d->>'total' from jsonb_array_elements(project->'deployments') d
      where d->>'stage' in ('uploading', 'checking')
  loop
    if amount is null or amount !~ '^[0-9]+$' then
      raise exception 'Invalid OpenVR storage amount' using errcode = '23514';
    end if;
    total := total + amount::bigint;
  end loop;
  return total;
end $$;
revoke all on function openvr.project_storage_bytes(jsonb) from public, anon, authenticated, openvr_runtime;

-- Reapplying the migration rebuilds the ledger from the authoritative rows.
-- Preserve oversized historical accounts. Only growth incurs a limit check.
delete from openvr.storage_usage;
insert into openvr.storage_usage (scope, used_bytes)
select owner_id, sum(bytes)::bigint
from (
  select owner_id, openvr.project_storage_bytes(data) as bytes
  from openvr.projects where not removed
) p
group by owner_id having sum(bytes) > 0;
insert into openvr.storage_usage (scope, used_bytes)
select '*', coalesce(sum(used_bytes), 0)::bigint from openvr.storage_usage;

create or replace function openvr.reserve_project_storage()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner_limit constant bigint := 12884901888; -- 12 GiB
  site_limit constant bigint := 274877906944; -- 256 GiB
  previous_owner text;
  next_owner text;
  previous_size bigint := 0;
  next_size bigint := 0;
  site_total bigint;
  owner_total bigint;
begin
  if tg_op <> 'INSERT' then
    previous_owner := old.owner_id;
    previous_size := openvr.project_storage_bytes(old.data);
  end if;
  if tg_op <> 'DELETE' then
    next_owner := new.owner_id;
    next_size := openvr.project_storage_bytes(new.data);
  end if;

  -- Metadata changes, part acknowledgements, review and release swaps need
  -- no ledger writes. In particular, never take a site lock per upload part.
  if previous_size = next_size and
      (next_size = 0 or previous_owner is not distinct from next_owner) then
    return null;
  end if;

  -- This update is the common first row lock for all reservations, including
  -- an owner transfer at constant size. Concurrent writers see the committed
  -- total, or their transaction aborts. A raised error rolls back both the
  -- project write and every ledger change made by this trigger.
  update openvr.storage_usage
    set used_bytes = used_bytes + (next_size - previous_size)
    where scope = '*' returning used_bytes into strict site_total;

  if previous_size > 0 then
    update openvr.storage_usage set used_bytes = used_bytes - previous_size
      where scope = previous_owner;
    if not found then raise exception 'OpenVR storage account missing'; end if;
    delete from openvr.storage_usage where scope = previous_owner and used_bytes = 0;
  end if;
  if next_size > 0 then
    insert into openvr.storage_usage as u (scope, used_bytes) values (next_owner, next_size)
      on conflict (scope) do update set used_bytes = u.used_bytes + excluded.used_bytes
      returning used_bytes into owner_total;
    if owner_total > owner_limit and
        (next_size > previous_size or previous_owner is distinct from next_owner) then
      raise exception 'OpenVR owner storage limit reached' using errcode = 'OV001';
    end if;
  end if;
  if site_total > site_limit and next_size > previous_size then
    raise exception 'OpenVR site storage limit reached' using errcode = 'OV002';
  end if;
  return null;
end $$;
revoke all on function openvr.reserve_project_storage() from public, anon, authenticated, openvr_runtime;

-- AFTER observes generated owner_id and fires only for committed candidates
-- (an INSERT ... ON CONFLICT DO NOTHING cannot spend storage).
drop trigger if exists enforce_storage_budget on openvr.projects;
create trigger enforce_storage_budget after insert or update or delete on openvr.projects
for each row execute function openvr.reserve_project_storage();
commit;
