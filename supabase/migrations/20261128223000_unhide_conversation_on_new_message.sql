-- Restore a conversation to the recipient's inbox when a new message arrives.
-- Hiding a conversation remains a per-user action; only the receiving participant is unhidden.
create or replace function public.souki_unhide_recipient_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient_id uuid;
begin
  select case
    when c.buyer_id = new.sender_id then c.seller_id
    when c.seller_id = new.sender_id then c.buyer_id
    else null
  end
  into recipient_id
  from public.conversations c
  where c.id = new.conversation_id;

  if recipient_id is not null then
    delete from public.conversation_hidden
    where conversation_id = new.conversation_id
      and user_id = recipient_id;
  end if;

  return new;
end;
$$;

drop trigger if exists souki_unhide_recipient_after_message on public.messages;
create trigger souki_unhide_recipient_after_message
after insert on public.messages
for each row
execute function public.souki_unhide_recipient_on_new_message();
