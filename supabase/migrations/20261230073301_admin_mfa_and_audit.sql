begin;
set local lock_timeout='5s';

create table if not exists public.admin_owners(
  user_id uuid primary key references public.profiles(id) on delete restrict
);
create table if not exists public.admin_security_events(
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  action text not null check(length(action) between 1 and 100),
  subject text check(length(subject)<=100),
  created_at timestamptz not null default clock_timestamp(),
  alert text
);
create index if not exists admin_events_actor_time on public.admin_security_events(actor,created_at desc);
create index if not exists admin_events_alert_time on public.admin_security_events(created_at desc) where alert is not null;
create unique index if not exists admin_event_session on public.admin_security_events(actor,subject) where action='login';
alter table public.admin_owners enable row level security;
alter table public.admin_security_events enable row level security;
revoke all on public.admin_owners,public.admin_security_events from public, anon, authenticated, service_role;
grant select on public.admin_owners to service_role;
grant select,insert on public.admin_security_events to service_role;
drop policy if exists owner_server on public.admin_owners;
create policy owner_server on public.admin_owners for select to service_role using(true);
drop policy if exists audit_server on public.admin_security_events;
create policy audit_server on public.admin_security_events for all to service_role using(true) with check(true);

create or replace function public.classify_admin_event() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare n int; lim int; code text;
begin
  new.alert:=null;
  if new.action like 'role.%' or new.action like 'admin.completed.%' then
    new.alert:='role';
  elsif new.action in ('login','mfa.denied','mfa.failed','document.read','admin.read','access.denied') then
    lim:=case new.action when 'login' then 3 when 'document.read' then 10 when 'admin.read' then 60 else 5 end;
    code:=case new.action when 'login' then 'sessions' when 'document.read' then 'documents'
      when 'admin.read' then 'bulk' else 'denied' end;
    perform pg_advisory_xact_lock(hashtext(new.actor::text),hashtext(code));
    select count(*) into n from (select 1 from public.admin_security_events
      where actor=new.actor and action=new.action and created_at>new.created_at-interval '10 minutes' limit lim) recent;
    if n+1>=lim and not exists(select 1 from public.admin_security_events where actor=new.actor
      and alert=code and created_at>new.created_at-interval '10 minutes') then new.alert:=code; end if;
  end if;
  return new;
end $$;
revoke execute on function public.classify_admin_event() from public,anon,authenticated;
drop trigger if exists admin_security_alert on public.admin_security_events;
create trigger admin_security_alert before insert on public.admin_security_events for each row execute function public.classify_admin_event();

-- Both permission changes and the corresponding audit event commit together.
create or replace function public.change_admin_membership(p_actor uuid,p_target uuid,p_grant boolean)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if p_actor=p_target or p_grant is null or not exists(
  select 1 from public.admin_owners o join public.profiles p on p.id=o.user_id where o.user_id=p_actor and p.is_admin)
  or exists(select 1 from public.admin_owners where user_id=p_target) then
   raise exception 'Owner approval required' using errcode='42501';
 end if;
 update public.profiles set is_admin=p_grant where id=p_target and is_admin is distinct from p_grant;
 if not found then raise exception 'No membership change'; end if;
 insert into public.admin_security_events(actor,action,subject)
 values(p_actor,case when p_grant then 'role.grant' else 'role.revoke' end,p_target::text);
end $$;
revoke all on function public.change_admin_membership(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.change_admin_membership(uuid,uuid,boolean) to service_role;

-- RLS checks the verified access token even when a client goes directly to the Data API.
create or replace function public.viewer_is_doctor_or_admin() returns boolean language sql stable security invoker
set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and
 (p.is_doctor or (p.is_admin and auth.jwt()->>'aal'='aal2')));
$$;
do $$
declare pol record; expr text; chk text;
begin
 for pol in select * from pg_policies where schemaname='public'
   and policyname in ('owner_read_own_products','read_post_reports','admin_update_post_reports',
   'admin_delete_post_reports','admin_write_platform_settings','read_visible_comments')
   and qual like '%p.is_admin%' and qual not like '%aal2%' loop
   expr:=replace(pol.qual,'p.is_admin','(p.is_admin and (auth.jwt()->>''aal'')=''aal2'')');
   chk:=replace(pol.with_check,'p.is_admin','(p.is_admin and (auth.jwt()->>''aal'')=''aal2'')');
   execute format('alter policy %I on public.%I using (%s)%s',pol.policyname,pol.tablename,expr,
      case when chk is null then '' else ' with check ('||chk||')' end);
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
