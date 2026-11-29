create index if not exists reports_blocks_reporter_created_at
  on public.reports_blocks (reporter_id, created_at);

create or replace function public.limit_hourly_reports()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reporter_id::text, 451));
  if (select count(*) from public.reports_blocks
      where reporter_id = new.reporter_id and created_at > clock_timestamp() - interval '1 hour') >= 10 then
    raise exception using errcode = 'PT429', message = 'You can submit up to 10 reports per hour. Please try again later.';
  end if;
  return new;
end;
$$;

drop trigger if exists limit_hourly_reports on public.reports_blocks;
create trigger limit_hourly_reports before insert on public.reports_blocks
for each row execute function public.limit_hourly_reports();
