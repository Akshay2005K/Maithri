begin;

alter table public.profiles
  add column destination_city text,
  add column move_date date,
  add constraint valid_destination check (
    (destination_city is null and move_date is null) or
    (destination_city is not null and move_date is not null and
      destination_city in ('Bengaluru', 'Hyderabad', 'Pune', 'NCR', 'Chennai', 'Mumbai'))
  );

create function public.guard_destination() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.destination_city is not null then
    if new.plan is distinct from 'pro' or
      (new.plan_expires_at is not null and new.plan_expires_at <= now()) then
      raise exception 'Destination picks require active Pro.' using errcode = '42501';
    end if;
    if new.destination_city = new.city or new.move_date <= (now() at time zone 'Asia/Kolkata')::date then
      raise exception 'Choose a different city and a future move date.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger zz_guard_destination_insert before insert on public.profiles
for each row execute function public.guard_destination();

create trigger zz_guard_destination_update before update of destination_city, move_date on public.profiles
for each row when (old.destination_city is distinct from new.destination_city or old.move_date is distinct from new.move_date)
execute function public.guard_destination();

alter table public.profiles add column share_approximate_distance boolean not null default false;

create table public.approximate_locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  captured_at timestamptz not null default now()
);
alter table public.approximate_locations enable row level security;
revoke all on public.approximate_locations from public, anon, authenticated;
grant select, insert, update, delete on public.approximate_locations to service_role;

create function public.clear_approximate_location() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.approximate_locations where user_id = new.id;
  return new;
end;
$$;
create trigger clear_approximate_location after update of share_approximate_distance on public.profiles
for each row when (old.share_approximate_distance and not new.share_approximate_distance)
execute function public.clear_approximate_location();

create function public.record_approximate_location(p_user uuid, p_latitude double precision, p_longitude double precision)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.profiles where id = p_user and share_approximate_distance for update;
  if not found then return; end if;
  insert into public.approximate_locations as current_location (user_id, latitude, longitude)
  values (p_user, p_latitude, p_longitude)
  on conflict (user_id) do update set
    latitude = excluded.latitude, longitude = excluded.longitude, captured_at = excluded.captured_at
  where current_location.captured_at <= now() - interval '24 hours';
end;
$$;
revoke all on function public.record_approximate_location(uuid, double precision, double precision) from public, anon, authenticated;
grant execute on function public.record_approximate_location(uuid, double precision, double precision) to service_role;

commit;

