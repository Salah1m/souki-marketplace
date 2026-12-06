-- Expand Souki order lifecycle: pending -> received -> confirmed -> shipped.
-- Rejection remains available before confirmation.
create or replace function public.guard_listing_order_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
 if new.listing_id is distinct from old.listing_id
  or new.conversation_id is distinct from old.conversation_id
  or new.buyer_id is distinct from old.buyer_id
  or new.seller_id is distinct from old.seller_id
  or new.customer_name is distinct from old.customer_name
  or new.phone is distinct from old.phone
  or new.address is distinct from old.address
  or new.quantity is distinct from old.quantity
  or new.options is distinct from old.options
 then
  raise exception 'لا يمكن تعديل بيانات الطلب الأساسية';
 end if;
 if not (
   (old.status = 'pending' and new.status in ('received','rejected'))
   or (old.status = 'received' and new.status in ('confirmed','rejected'))
   or (old.status = 'confirmed' and new.status = 'shipped')
 ) then
  raise exception 'انتقال حالة الطلب غير صالح';
 end if;
 new.updated_at := now();
 return new;
end;
$$;
drop policy if exists "Sellers can update order status" on public.listing_orders;
create policy "Sellers can update order status"
on public.listing_orders for update to authenticated
using (seller_id = (select auth.uid()) and status in ('pending','received','confirmed'))
with check (seller_id = (select auth.uid()) and status in ('received','confirmed','shipped','rejected'));
alter table public.listing_orders replica identity full;
do $$
begin
 if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='listing_orders') then
  alter publication supabase_realtime add table public.listing_orders;
 end if;
end $$;
