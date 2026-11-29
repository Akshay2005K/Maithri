begin;

insert into auth.users (id, email) values
  ('10000000-0000-4000-8000-000000000001', 'daily-cap-viewer@example.com'),
  ('10000000-0000-4000-8000-000000000002', 'daily-cap-partner@example.com'),
  ('10000000-0000-4000-8000-000000000003', 'daily-cap-replacement@example.com');

insert into public.profiles (id, full_name, age, gender, looking_for, city, dpdp_consent_at)
values
  ('10000000-0000-4000-8000-000000000001', 'Cap Viewer', 25, 'man', 'women', 'Bengaluru', now()),
  ('10000000-0000-4000-8000-000000000002', 'Cap Partner', 25, 'woman', 'men', 'Bengaluru', now()),
  ('10000000-0000-4000-8000-000000000003', 'Cap Replacement', 25, 'woman', 'men', 'Bengaluru', now());

do $test$
declare
  viewer constant uuid := '10000000-0000-4000-8000-000000000001';
  partner constant uuid := '10000000-0000-4000-8000-000000000002';
  replacement constant uuid := '10000000-0000-4000-8000-000000000003';
  day_key constant date := date '2099-01-01';
  first_pick public.matches%rowtype;
  assigned public.matches%rowtype;
begin
  select * into strict first_pick
  from public.allocate_daily_picks(viewer, day_key, 1,
    jsonb_build_array(jsonb_build_object('partner_id', partner, 'score', 95)));

  insert into public.reports_blocks (reporter_id, reported_id, reason)
    values (viewer, partner, 'Daily cap fixture');

  select * into strict assigned
  from public.allocate_daily_picks(viewer, day_key, 1,
    jsonb_build_array(jsonb_build_object('partner_id', replacement, 'score', 90)));
  if assigned.id <> first_pick.id then
    raise exception 'Blocking a pick freed an already consumed slot';
  end if;

  select * into strict assigned
  from public.allocate_daily_picks(viewer, day_key + 1, 1,
    jsonb_build_array(jsonb_build_object('partner_id', replacement, 'score', 90)));
  if assigned.id = first_pick.id or replacement not in (assigned.user_a, assigned.user_b) then
    raise exception 'Next-day allocation did not assign the replacement';
  end if;
end
$test$;

rollback;
