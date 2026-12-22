-- Avoid recursive RLS evaluation when a participant submits a conversation report.
-- The SECURITY DEFINER helper checks the conversation participants without
-- re-entering the conversations/conversation_reports RLS policy cycle.
create or replace function public.can_submit_conversation_report(
  p_conversation_id uuid,
  p_reported_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
set row_security = off
as $$
  select exists (
    select 1
    from public.conversations c
    where c.id = p_conversation_id
      and (
        (c.buyer_id = auth.uid() and c.seller_id = p_reported_user_id)
        or
        (c.seller_id = auth.uid() and c.buyer_id = p_reported_user_id)
      )
  );
$$;

revoke all on function public.can_submit_conversation_report(uuid, uuid) from public;
grant execute on function public.can_submit_conversation_report(uuid, uuid) to authenticated;

drop policy if exists "Participants submit conversation reports"
  on public.conversation_reports;

create policy "Participants submit conversation reports"
on public.conversation_reports
for insert
to authenticated
with check (
  reporter_id = (select auth.uid())
  and public.can_submit_conversation_report(conversation_id, reported_user_id)
);
