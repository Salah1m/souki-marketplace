drop policy if exists "Buyers start eligible conversations" on public.conversations;
create policy "Buyers start eligible conversations"
on public.conversations for insert to authenticated
with check (
 buyer_id = auth.uid()
 and buyer_id <> seller_id
 and not public.souki_users_blocked(buyer_id, seller_id)
 and exists (
  select 1 from public.listings l
  where l.id = conversations.listing_id
   and l.seller_id = conversations.seller_id
   and l.status = 'active'
   and (l.communication_mode = any (array['chat'::text,'both'::text]) or l.accepts_orders = true)
 )
);