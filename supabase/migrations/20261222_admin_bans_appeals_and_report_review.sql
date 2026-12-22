-- Souki moderation: admin bans, appeals, and report review.
create table if not exists public.admin_user_bans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (length(trim(reason)) between 5 and 1000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  active boolean not null default true,
  lifted_at timestamptz,
  lifted_by uuid references auth.users(id),
  lift_note text
);
create unique index if not exists admin_user_bans_one_active_per_user
  on public.admin_user_bans(user_id) where active;

create table if not exists public.admin_ban_appeals (
  id uuid primary key default gen_random_uuid(),
  ban_id uuid not null references public.admin_user_bans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (length(trim(reason)) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  admin_response text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index if not exists admin_ban_appeals_status_created_idx
  on public.admin_ban_appeals(status, created_at desc);

alter table public.conversation_reports
  add column if not exists status text not null default 'pending'
    check (status in ('pending','dismissed','action_taken')),
  add column if not exists admin_note text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id);

create or replace function public.souki_is_admin(p_user_id uuid default auth.uid())
returns boolean language sql stable security definer
set search_path = pg_catalog, public set row_security = off
as $$ select exists(select 1 from public.admins a where a.user_id=p_user_id); $$;
revoke all on function public.souki_is_admin(uuid) from public;
grant execute on function public.souki_is_admin(uuid) to authenticated;

-- PostgREST needs table SELECT privileges in addition to RLS policies.
grant select on table public.admin_user_bans to authenticated;
grant select on table public.admin_ban_appeals to authenticated;

alter table public.admin_user_bans enable row level security;
alter table public.admin_ban_appeals enable row level security;
drop policy if exists "Admins view user bans" on public.admin_user_bans;
create policy "Admins view user bans" on public.admin_user_bans for select to authenticated
using (public.souki_is_admin());
drop policy if exists "Admins view ban appeals" on public.admin_ban_appeals;
create policy "Admins view ban appeals" on public.admin_ban_appeals for select to authenticated
using (public.souki_is_admin() or user_id=auth.uid());

create or replace function public.souki_my_active_ban()
returns table(ban_id uuid, reason text, created_at timestamptz, appeal_status text, appeal_id uuid)
language sql stable security definer
set search_path = pg_catalog, public, auth set row_security = off
as $$
 select b.id,b.reason,b.created_at,a.status,a.id
 from public.admin_user_bans b
 left join lateral (
   select x.id,x.status from public.admin_ban_appeals x
   where x.ban_id=b.id order by x.created_at desc limit 1
 ) a on true
 where b.user_id=auth.uid() and b.active
 order by b.created_at desc limit 1;
$$;
revoke all on function public.souki_my_active_ban() from public;
grant execute on function public.souki_my_active_ban() to authenticated;

create or replace function public.souki_submit_ban_appeal(p_reason text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth set row_security = off
as $$
declare v_ban public.admin_user_bans%rowtype; v_id uuid;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 if length(trim(coalesce(p_reason,''))) < 10 or length(trim(p_reason)) > 2000 then
   raise exception 'APPEAL_REASON_INVALID';
 end if;
 select * into v_ban from public.admin_user_bans
 where user_id=auth.uid() and active order by created_at desc limit 1;
 if not found then raise exception 'NO_ACTIVE_BAN'; end if;
 if exists(select 1 from public.admin_ban_appeals where ban_id=v_ban.id and status='pending') then
   raise exception 'APPEAL_ALREADY_PENDING';
 end if;
 insert into public.admin_ban_appeals(ban_id,user_id,reason)
 values(v_ban.id,auth.uid(),trim(p_reason)) returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.souki_submit_ban_appeal(text) from public;
grant execute on function public.souki_submit_ban_appeal(text) to authenticated;

create or replace function public.souki_admin_ban_user(p_user_id uuid,p_reason text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth set row_security = off
as $$
declare v_id uuid;
begin
 if auth.uid() is null or not public.souki_is_admin(auth.uid()) then raise exception 'ADMIN_REQUIRED'; end if;
 if p_user_id is null or p_user_id=auth.uid() then raise exception 'INVALID_TARGET'; end if;
 if length(trim(coalesce(p_reason,''))) < 5 or length(trim(p_reason)) > 1000 then raise exception 'BAN_REASON_INVALID'; end if;
 if exists(select 1 from public.admins where user_id=p_user_id) then raise exception 'CANNOT_BAN_ADMIN'; end if;
 insert into public.admin_user_bans(user_id,reason,created_by)
 values(p_user_id,trim(p_reason),auth.uid())
 on conflict (user_id) where active do update set reason=excluded.reason,created_by=excluded.created_by,created_at=now()
 returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.souki_admin_ban_user(uuid,text) from public;
grant execute on function public.souki_admin_ban_user(uuid,text) to authenticated;

create or replace function public.souki_admin_lift_user_ban(p_user_id uuid,p_note text default null)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, auth set row_security = off
as $$
begin
 if auth.uid() is null or not public.souki_is_admin(auth.uid()) then raise exception 'ADMIN_REQUIRED'; end if;
 update public.admin_user_bans set active=false,lifted_at=now(),lifted_by=auth.uid(),lift_note=nullif(trim(coalesce(p_note,'')),'')
 where user_id=p_user_id and active;
 return found;
end;
$$;
revoke all on function public.souki_admin_lift_user_ban(uuid,text) from public;
grant execute on function public.souki_admin_lift_user_ban(uuid,text) to authenticated;

create or replace function public.souki_admin_review_ban_appeal(p_appeal_id uuid,p_status text,p_response text default null)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, auth set row_security = off
as $$
declare v_ban_id uuid; v_user_id uuid;
begin
 if auth.uid() is null or not public.souki_is_admin(auth.uid()) then raise exception 'ADMIN_REQUIRED'; end if;
 if p_status not in ('accepted','rejected') then raise exception 'INVALID_APPEAL_STATUS'; end if;
 update public.admin_ban_appeals set status=p_status,admin_response=nullif(trim(coalesce(p_response,'')),''),reviewed_at=now(),reviewed_by=auth.uid()
 where id=p_appeal_id and status='pending' returning ban_id,user_id into v_ban_id,v_user_id;
 if not found then raise exception 'APPEAL_NOT_PENDING'; end if;
 if p_status='accepted' then
   update public.admin_user_bans set active=false,lifted_at=now(),lifted_by=auth.uid(),lift_note='Accepted appeal'
   where id=v_ban_id and active;
 end if;
 return true;
end;
$$;
revoke all on function public.souki_admin_review_ban_appeal(uuid,text,text) from public;
grant execute on function public.souki_admin_review_ban_appeal(uuid,text,text) to authenticated;

create or replace function public.souki_admin_resolve_conversation_report(p_report_id uuid,p_status text,p_note text default null)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, auth set row_security = off
as $$
begin
 if auth.uid() is null or not public.souki_is_admin(auth.uid()) then raise exception 'ADMIN_REQUIRED'; end if;
 if p_status not in ('dismissed','action_taken') then raise exception 'INVALID_REPORT_STATUS'; end if;
 update public.conversation_reports set status=p_status,admin_note=nullif(trim(coalesce(p_note,'')),''),reviewed_at=now(),reviewed_by=auth.uid()
 where id=p_report_id and status='pending';
 return found;
end;
$$;
revoke all on function public.souki_admin_resolve_conversation_report(uuid,text,text) from public;
grant execute on function public.souki_admin_resolve_conversation_report(uuid,text,text) to authenticated;
