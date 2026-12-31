begin;
set local lock_timeout='5s';
create or replace function public.viewer_is_doctor_or_admin() returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and
 (p.is_doctor or (p.is_admin and auth.jwt()->>'aal' in ('aal1','aal2'))));
$$;

-- Adjust only the assurance predicate. Preserve ownership, visibility and role conditions.
do $$
declare pol record;
  old_check text := $a$((auth.jwt() ->> 'aal'::text) = 'aal2'::text)$a$;
  new_check text := $a$((auth.jwt() ->> 'aal'::text) in ('aal1','aal2'))$a$;
begin
 for pol in select * from pg_policies where schemaname='public'
  and policyname in ('owner_read_own_products','read_post_reports','admin_update_post_reports',
    'admin_delete_post_reports','admin_write_platform_settings','read_visible_comments')
  and qual like '%p.is_admin%' and qual like '%aal2%' and qual not like '%aal1%' loop
    if strpos(pol.qual,old_check)=0 then raise exception 'Unexpected policy %',pol.policyname; end if;
    execute format('alter policy %I on public.%I using (%s)%s',pol.policyname,pol.tablename,
      replace(pol.qual,old_check,new_check),case when pol.with_check is null then ''
      else ' with check ('||replace(pol.with_check,old_check,new_check)||')' end);
 end loop;
 if exists(select 1 from pg_policies where schemaname='public' and
   ((qual like '%p.is_admin%' and qual like '%aal2%' and qual not like '%aal1%') or
   (with_check like '%p.is_admin%' and with_check like '%aal2%' and with_check not like '%aal1%'))) then
   raise exception 'Incomplete policy update';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
