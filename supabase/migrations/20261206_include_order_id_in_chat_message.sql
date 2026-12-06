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
 values (p_conversation_id, v_buyer, v_order_id::text, 'order') returning id into v_message_id;
 update public.conversations set last_message_at = now() where id = p_conversation_id;
 return query select v_order_id, v_message_id;
end;
$$;