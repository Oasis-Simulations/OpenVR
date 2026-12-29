-- Only the restricted server role can use these short-lived counters.
-- No raw email, account identifier, session token or address is accepted.
begin;
create table if not exists openvr.request_limits (
  bucket text not null check (bucket ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  spent bigint not null check (spent > 0),
  primary key (bucket,expires_at)
);
alter table openvr.request_limits enable row level security;
revoke all on openvr.request_limits from public, anon, authenticated, openvr_runtime;
create index if not exists request_limit_expiry on openvr.request_limits(expires_at);

-- An entire request either fits all of its budgets, or consumes none.
-- Sorting gives overlapping transactions a consistent row-lock order.
create or replace function openvr.consume(requests jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  demand record;
  seconds bigint := floor(extract(epoch from statement_timestamp()));
  deadline bigint;
begin
  if jsonb_typeof(requests) is distinct from 'array' or jsonb_array_length(requests) not between 1 and 10 then
    raise exception 'Invalid request counters';
  end if;
  for demand in
    select * from jsonb_to_recordset(requests) as r(bucket text, period integer, allowance bigint, units bigint)
    order by bucket,period
  loop
    if demand.period is null or demand.period not in (60, 600, 3600, 86400)
       or coalesce(demand.units,0) < 1 or coalesce(demand.allowance,0) < 1 then
      raise exception 'Invalid request dimensions';
    end if;
    deadline := (seconds / demand.period + 1) * demand.period;
    if demand.units > demand.allowance then raise sqlstate 'OV429'; end if;
    insert into openvr.request_limits as quota (bucket,expires_at,spent)
    values(demand.bucket,to_timestamp(deadline),demand.units)
    on conflict (bucket,expires_at) do update set spent = quota.spent + excluded.spent
      where quota.spent <= demand.allowance - excluded.spent;
    if not found then raise sqlstate 'OV429'; end if;
  end loop;
  return 0;
exception when sqlstate 'OV429' then
  return (deadline - seconds)::integer;
end $$;
revoke all on function openvr.consume(jsonb) from public, anon, authenticated;
grant execute on function openvr.consume(jsonb) to openvr_runtime;
select cron.schedule('openvr-expire-request-limits', '*/10 * * * *',
  $$delete from openvr.request_limits where expires_at <= now()$$);
commit;
