-- Permit conversation participants to advance only the last-message timestamp.
-- Column-level UPDATE keeps other conversation fields protected.
grant update (last_message_at) on public.conversations to authenticated;

create policy "Participants update conversation timestamp"
on public.conversations
for update
to authenticated
using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
with check (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));
