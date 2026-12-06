begin;

-- Apply the same visibility rules to direct Supabase reads as to match messages.
drop policy if exists "read own matches" on public.matches;
create policy "read own matches" on public.matches
  for select to authenticated
  using (public.can_read_match(id));

commit;
