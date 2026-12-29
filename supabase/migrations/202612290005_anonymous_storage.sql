-- New v1 unlisted games only. Older Blob manifests stay valid and uncharged.
begin;
set local lock_timeout = '5s';
create table if not exists openvr.anonymous_reservations (
  release_hash text primary key check (release_hash ~ '^[a-f0-9]{64}$'),
  bytes bigint not null check (bytes between 1 and 17179869184)
);
create table if not exists openvr.anonymous_storage (
  singleton boolean primary key check (singleton),
  used_bytes bigint not null check (used_bytes between 0 and 17179869184)
);
alter table openvr.anonymous_reservations enable row level security;
alter table openvr.anonymous_storage enable row level security;
revoke all on openvr.anonymous_reservations, openvr.anonymous_storage
  from public, anon, authenticated, openvr_runtime;
insert into openvr.anonymous_storage(singleton, used_bytes)
  select true, coalesce(sum(bytes), 0) from openvr.anonymous_reservations
  on conflict do nothing;

-- Serialize both operations on the same row. A duplicate ID or invalid
-- reservation aborts the entire statement, including the counter update.
create or replace function openvr.reserve_anonymous(p_hash text, p_bytes bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_bytes is null or p_bytes <= 0 then raise exception 'Invalid reservation'; end if;
  update openvr.anonymous_storage set used_bytes = used_bytes + p_bytes
    where singleton and used_bytes <= 17179869184 - p_bytes;
  if not found then return false; end if;
  insert into openvr.anonymous_reservations(release_hash, bytes) values (p_hash, p_bytes);
  return true;
end $$;

-- Only the stored size may be refunded. Legacy and repeated deletes are no-ops.
create or replace function openvr.release_anonymous(p_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  reserved bigint;
begin
  perform 1 from openvr.anonymous_storage where singleton for update;
  if not found then raise exception 'Missing storage counter'; end if;
  delete from openvr.anonymous_reservations where release_hash = p_hash returning bytes into reserved;
  if not found then return false; end if;
  update openvr.anonymous_storage set used_bytes = used_bytes - reserved where singleton;
  return true;
end $$;
revoke all on function openvr.reserve_anonymous(text, bigint), openvr.release_anonymous(text)
  from public, anon, authenticated;
grant execute on function openvr.reserve_anonymous(text, bigint), openvr.release_anonymous(text)
  to openvr_runtime;
commit;
