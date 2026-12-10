-- Public seller follower counts without exposing follower identities.
-- The function is SECURITY DEFINER so anonymous visitors can retrieve only
-- the aggregate count while table-level SELECT remains restricted.
create or replace function public.get_seller_follower_count_v2(p_seller_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $function$
  select count(*)::bigint
  from public.seller_follows
  where seller_id = p_seller_id;
$function$;

revoke all on function public.get_seller_follower_count_v2(uuid) from public;
grant execute on function public.get_seller_follower_count_v2(uuid) to anon, authenticated;
