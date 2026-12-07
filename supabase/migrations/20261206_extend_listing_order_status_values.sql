alter table public.listing_orders drop constraint if exists listing_orders_status_check;
alter table public.listing_orders add constraint listing_orders_status_check
check (status in ('pending','received','confirmed','shipped','rejected'));
