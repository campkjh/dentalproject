begin;
set local lock_timeout = '5s';
-- Counter writes are issued only by the two server routes.
revoke execute on function public.increment_view_count(uuid), public.track_product_stats(uuid[],uuid[]) from public, anon, authenticated;
grant execute on function public.increment_view_count(uuid), public.track_product_stats(uuid[],uuid[]) to service_role;
alter function public.increment_view_count(uuid) security invoker;
alter function public.track_product_stats(uuid[],uuid[]) security invoker;
-- Profiles RLS already limits reads to the viewer, and role columns are readable.
alter function public.viewer_is_doctor_or_admin() security invoker;
alter function public.viewer_is_doctor_or_admin() set search_path = pg_catalog, pg_temp;
-- Keep the existing RPC name for older clients. Only the auth.uid()-bound
-- projection needs owner rights. Keep that helper outside exposed API schemas.
create schema if not exists dental_internal;
revoke all on schema dental_internal from public,anon,authenticated;
grant usage on schema dental_internal to authenticated,service_role;
create or replace function dental_internal.own_profile()
returns setof public.profiles language sql stable security definer
set search_path = pg_catalog, pg_temp as $$
  select p.* from public.profiles p where p.id = auth.uid()
$$;
revoke all on function dental_internal.own_profile() from public,anon;
grant execute on function dental_internal.own_profile() to authenticated,service_role;
create or replace function public.get_my_profile()
returns setof public.profiles language sql stable security invoker
set search_path = pg_catalog, pg_temp as $$
  select * from dental_internal.own_profile()
$$;
revoke all on function public.get_my_profile() from public,anon;
grant execute on function public.get_my_profile() to authenticated,service_role;

do $$
declare sample record;
begin
 if has_function_privilege('anon','public.get_my_profile()','execute') or
    has_schema_privilege('anon','dental_internal','usage') then raise exception 'unexpected access'; end if;
 for sample in select distinct on (is_admin,is_doctor) id, coalesce(is_admin or is_doctor,false) as privileged
 from public.profiles order by is_admin,is_doctor,id loop
   perform set_config('request.jwt.claim.sub',sample.id::text,true),
     set_config('request.jwt.claims',json_build_object('sub',sample.id,'role','authenticated')::text,true);
   set local role authenticated;
   if (select count(*) from public.get_my_profile())<>1 or
      (select id from public.get_my_profile()) is distinct from sample.id or
      public.viewer_is_doctor_or_admin() is distinct from sample.privileged then
      raise exception 'profile or role mismatch'; end if;
   perform 1 from public.posts limit 1;
   reset role;
 end loop;
 perform set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
 if not has_table_privilege('service_role','public.product_stats_daily','SELECT,INSERT,UPDATE')
    or not has_column_privilege('service_role','public.posts','view_count','UPDATE')
    then raise exception 'service role lacks counter permissions'; end if;
 set local role service_role;
 perform public.increment_view_count(null::uuid);
 perform public.track_product_stats('{}'::uuid[], '{}'::uuid[]);
 reset role;
 set local role anon;
 if public.viewer_is_doctor_or_admin() then raise exception 'anonymous role mismatch'; end if;
 perform 1 from public.posts limit 1;
 reset role;
end $$;
notify pgrst, 'reload schema';
commit;
