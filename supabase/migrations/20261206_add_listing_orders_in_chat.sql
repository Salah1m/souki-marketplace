alter table public.listings add column if not exists accepts_orders boolean not null default false;

create table if not exists public.listing_orders (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.listings(id) on delete cascade,
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 buyer_id uuid not null references auth.users(id) on delete cascade,
 seller_id uuid not null references auth.users(id) on delete cascade,
 customer_name text not null check (char_length(btrim(customer_name)) between 2 and 100),
 phone text not null check (char_length(btrim(phone)) between 6 and 30),
 address text not null check (char_length(btrim(address)) between 5 and 500),
 quantity integer not null default 1 check (quantity between 1 and 1000),
 options jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object'),
 status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint listing_orders_not_self check (buyer_id <> seller_id)
);
create index if not exists listing_orders_conversation_created_idx on public.listing_orders(conversation_id, created_at desc);
create index if not exists listing_orders_seller_status_idx on public.listing_orders(seller_id, status, created_at desc);
alter table public.listing_orders enable row level security;

create policy "Order participants can view orders" on public.listing_orders for select to authenticated
using (buyer_id = auth.uid() or seller_id = auth.uid());

create policy "Buyers can create eligible listing orders" on public.listing_orders for insert to authenticated
with check (
 buyer_id = auth.uid() and buyer_id <> seller_id
 and exists (
  select 1 from public.listings l
  join public.conversations c on c.id = listing_orders.conversation_id
  where l.id = listing_orders.listing_id
   and l.seller_id = listing_orders.seller_id
   and l.status = 'active' and l.accepts_orders = true
   and c.listing_id = l.id and c.buyer_id = auth.uid() and c.seller_id = l.seller_id
 )
);

create policy "Sellers can update order status" on public.listing_orders for update to authenticated
using (seller_id = auth.uid() and status = 'pending')
with check (seller_id = auth.uid() and status in ('confirmed','rejected'));
grant select, insert, update on public.listing_orders to authenticated;

alter table public.messages drop constraint if exists messages_message_type_check;
alter table public.messages add constraint messages_message_type_check
check (message_type = any (array['text','image','audio','location','order']));

create or replace function public.create_listing_order(
 p_listing_id uuid, p_conversation_id uuid, p_customer_name text, p_phone text,
 p_address text, p_quantity integer default 1, p_options jsonb default '{}'::jsonb
)
returns table(order_id uuid, message_id uuid)
language plpgsql security invoker set search_path = public
as $$
declare
 v_buyer uuid := auth.uid();
 v_seller uuid;
 v_order_id uuid;
 v_message_id uuid;
begin
 if v_buyer is null then raise exception 'يجب تسجيل الدخول لإرسال الطلب'; end if;
 select l.seller_id into v_seller
 from public.listings l join public.conversations c on c.id = p_conversation_id
 where l.id = p_listing_id and l.status = 'active' and l.accepts_orders = true
  and c.listing_id = l.id and c.buyer_id = v_buyer and c.seller_id = l.seller_id;
 if v_seller is null or v_seller = v_buyer then
  raise exception 'هذا الإعلان لا يقبل الطلبات أو أن المحادثة غير صالحة';
 end if;
 insert into public.listing_orders
  (listing_id, conversation_id, buyer_id, seller_id, customer_name, phone, address, quantity, options)
 values (p_listing_id, p_conversation_id, v_buyer, v_seller,
  btrim(p_customer_name), btrim(p_phone), btrim(p_address), p_quantity, coalesce(p_options,'{}'::jsonb))
 returning id into v_order_id;
 insert into public.messages (conversation_id, sender_id, body, message_type)
 values (p_conversation_id, v_buyer, 'طلب جديد', 'order') returning id into v_message_id;
 update public.conversations set last_message_at = now() where id = p_conversation_id;
 return query select v_order_id, v_message_id;
end;
$$;
revoke all on function public.create_listing_order(uuid,uuid,text,text,text,integer,jsonb) from public, anon;
grant execute on function public.create_listing_order(uuid,uuid,text,text,text,integer,jsonb) to authenticated;
