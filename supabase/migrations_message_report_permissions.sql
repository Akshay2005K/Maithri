begin;

-- The existing row policy identifies which incoming messages a member can mark.
revoke update on public.messages from public, anon, authenticated;
grant update (read_at) on public.messages to authenticated;

-- The authenticated block endpoint verifies the match and writes as service_role.
drop policy if exists "create own reports" on public.reports_blocks;
revoke insert on public.reports_blocks from public, anon, authenticated;
grant insert on public.reports_blocks to service_role;

commit;
