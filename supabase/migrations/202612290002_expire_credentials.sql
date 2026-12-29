-- Access checks enforce expiry even if this housekeeping job is delayed.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('openvr-expire-credentials', '17 * * * *',
  $$delete from openvr.credentials where expires_ms <= extract(epoch from now()) * 1000$$);
