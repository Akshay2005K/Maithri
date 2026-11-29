begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'db-check-one@example.com'),
  ('00000000-0000-4000-8000-000000000002', 'db-check-two@example.com');

insert into public.profiles (id, full_name, age, gender, looking_for, city, dpdp_consent_at)
values
  ('00000000-0000-4000-8000-000000000001', 'DB Check One', 25, 'man', 'women', 'Bengaluru', now()),
  ('00000000-0000-4000-8000-000000000002', 'DB Check Two', 25, 'woman', 'men', 'Bengaluru', now());

insert into public.matches (id, user_a, user_b, compatibility_score)
values ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002', 90);

insert into public.messages (match_id, sender_id, content)
values ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000002', 'A valid fixture message');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $test$
begin
  update public.profiles set birth_date = current_date
    where id = '00000000-0000-4000-8000-000000000001';
  raise exception 'The profile age guard did not reject an underage birth date';
exception when raise_exception then
  if sqlerrm <> 'You must be 18 or older to use Maithri.' then raise; end if;
end $test$;

do $test$
declare updated_rows integer;
begin
  if has_table_privilege('authenticated', 'public.messages', 'UPDATE')
     or has_column_privilege('authenticated', 'public.messages', 'content', 'UPDATE')
     or has_table_privilege('authenticated', 'public.reports_blocks', 'INSERT') then
    raise exception 'Message or report permissions are broader than expected';
  end if;
  update public.messages set read_at = now()
    where match_id = '00000000-0000-4000-8000-000000000003';
  get diagnostics updated_rows = row_count;
  if updated_rows <> 1 then raise exception 'Recipient read receipt failed'; end if;
end $test$;

reset role;
insert into public.account_moderation values
  ('00000000-0000-4000-8000-000000000002', true, 'Fixture suspension');
set local role authenticated;
do $test$
begin
  if public.can_read_match('00000000-0000-4000-8000-000000000003') then
    raise exception 'Suspended match remains readable';
  end if;
end $test$;
reset role;

delete from public.account_moderation where user_id = '00000000-0000-4000-8000-000000000002';
insert into public.reports_blocks (reporter_id, reported_id, reason) values
  ('00000000-0000-4000-8000-000000000001',
   '00000000-0000-4000-8000-000000000002', 'Fixture report');
set local role authenticated;
do $test$
begin
  if public.can_read_match('00000000-0000-4000-8000-000000000003') then
    raise exception 'Blocked match remains readable';
  end if;
end $test$;
reset role;

insert into public.payments (id, user_id, plan, amount_inr, cashfree_order_id)
values ('00000000-0000-4000-8000-000000000004',
        '00000000-0000-4000-8000-000000000001', 'plus', 199, 'fixture-order');

set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
do $test$
declare first_expiry timestamptz; second_expiry timestamptz;
begin
  select expires_at into strict first_expiry
    from public.apply_cashfree_payment('00000000-0000-4000-8000-000000000004');
  perform public.apply_cashfree_payment('00000000-0000-4000-8000-000000000004');
  select plan_expires_at into strict second_expiry from public.profiles
    where id = '00000000-0000-4000-8000-000000000001' and plan = 'plus';
  if first_expiry is distinct from now() + interval '720 hours'
     or second_expiry is distinct from first_expiry then
    raise exception 'Payment expiry changed unexpectedly';
  end if;
end $test$;
rollback;
