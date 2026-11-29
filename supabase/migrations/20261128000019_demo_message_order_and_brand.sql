begin;

-- Update the user-facing copy while preserving the profile trigger's checks.
create or replace function public.enforce_profile_guards()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.birth_date is not null then
    if new.birth_date > (current_date - interval '18 years')::date then
      raise exception 'You must be 18 or older to use Maithri.';
    end if;
  end if;

  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      new.is_plus_mock := false;
    elsif tg_op = 'UPDATE' and new.is_plus_mock is distinct from old.is_plus_mock then
      raise exception 'is_plus_mock can only be updated by the server.';
    end if;
  end if;

  return new;
end;
$$;

-- Correct the original demo opener only when it shares the reply's timestamp.
-- Match both accounts and the exact seed messages to leave member chats alone.
update public.messages as opener
set created_at = opener.created_at - interval '1 microsecond'
from public.messages as reply, auth.users as anya, auth.users as aarav
where anya.email = 'anya@elitmus-demo.in'
  and aarav.email = 'aarav@elitmus-demo.in'
  and opener.match_id = reply.match_id
  and opener.sender_id = anya.id
  and reply.sender_id = aarav.id
  and opener.reply_to_prompt_key = 'A perfect Sunday'
  and reply.reply_to_prompt_key is null
  and opener.content = 'Hey Aarav! Loved your prompt about Sunday Cubbon Park runs and filter coffee.'
  and reply.content = 'Thanks Anya! One more thoughtful message from either of us will unblur our photos.'
  and opener.created_at = reply.created_at;

commit;
