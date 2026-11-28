begin;
do $test$
declare viewer uuid; existing uuid; candidate uuid; assigned integer; day_key date := date '2099-01-01';
begin
 select a.id,m.id into strict viewer,existing from auth.users a join public.matches m on a.id in (m.user_a,m.user_b) where a.email='aarav@elitmus-demo.in' and exists(select 1 from public.messages where match_id=m.id) limit 1;
 select p.id into strict candidate from public.profiles p join auth.users u on u.id=p.id where u.email like '%@elitmus-demo.in' and p.id<>viewer and not exists(select 1 from public.matches m where viewer in(m.user_a,m.user_b) and p.id in(m.user_a,m.user_b)) and not exists(select 1 from public.reports_blocks b where viewer in(b.reporter_id,b.reported_id) and p.id in(b.reporter_id,b.reported_id)) limit 1;
 insert into public.daily_pick_history values(viewer,existing,day_key) on conflict(viewer_id,match_id) do update set shown_on=excluded.shown_on;
 select count(*) into assigned from public.allocate_daily_picks(viewer,day_key,1,jsonb_build_array(jsonb_build_object('partner_id',candidate,'score',90)));
 if assigned<>1 then raise exception 'Daily slot was refilled'; end if;
 select count(*) into assigned from public.allocate_daily_picks(viewer,day_key+1,1,jsonb_build_array(jsonb_build_object('partner_id',candidate,'score',90)));
 if assigned<>1 then raise exception 'Next day allocation failed'; end if;
end $test$;
rollback;
