-- Admin-only alerts for newly published marketplace listings.
create table if not exists public.admin_notification_settings (
  id boolean primary key default true check (id = true),
  new_listing_alerts_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.admin_notification_settings (id, new_listing_alerts_enabled)
values (true, true)
on conflict (id) do nothing;

create table if not exists public.admin_listing_notifications (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  listing_title text not null,
  created_at timestamptz not null default now()
);
create index if not exists admin_listing_notifications_created_idx
  on public.admin_listing_notifications (created_at desc);

alter table public.admin_notification_settings enable row level security;
alter table public.admin_listing_notifications enable row level security;

drop policy if exists "Admins read listing notification setting" on public.admin_notification_settings;
create policy "Admins read listing notification setting" on public.admin_notification_settings
for select to authenticated using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "Admins update listing notification setting" on public.admin_notification_settings;
create policy "Admins update listing notification setting" on public.admin_notification_settings
for update to authenticated using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "Admins read listing notifications" on public.admin_listing_notifications;
create policy "Admins read listing notifications" on public.admin_listing_notifications
for select to authenticated using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

grant select, update on public.admin_notification_settings to authenticated;
grant select on public.admin_listing_notifications to authenticated;

create or replace function public.souki_notify_admins_new_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select s.new_listing_alerts_enabled
               from public.admin_notification_settings s
               where s.id = true), true) then
    insert into public.admin_listing_notifications (listing_id, seller_id, listing_title)
    values (new.id, new.seller_id, coalesce(new.title, 'إعلان جديد'));
  end if;
  return new;
end;
$$;

drop trigger if exists souki_notify_admins_new_listing_trigger on public.listings;
create trigger souki_notify_admins_new_listing_trigger
after insert on public.listings
for each row execute function public.souki_notify_admins_new_listing();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='admin_listing_notifications') then
    alter publication supabase_realtime add table public.admin_listing_notifications;
  end if;
end $$;
