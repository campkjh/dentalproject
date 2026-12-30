begin;
set local lock_timeout = '5s';
-- Only trigger dispatch and server code need these functions.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
    where p.pronamespace='public'::regnamespace
    and ((p.prorettype='trigger'::regtype and p.proname in
      ('customer_booking_effects','handle_new_user','refresh_review_totals',
       'require_paid_customer_review','sync_post_comment_count','sync_post_like_count',
       'sync_product_like_count'))
      or p.oid in (to_regprocedure('public.toggle_comment_like(uuid,uuid)'),
                   to_regprocedure('public.toggle_post_like(uuid,uuid)')))
  loop
    execute format('grant execute on function %s to service_role',f);
    execute format('revoke execute on function %s from public, anon, authenticated',f);
    if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute')
      then raise exception 'Client access retained for %',f; end if;
  end loop;
  for f in select p.oid::regprocedure from pg_proc p
    where p.oid in (to_regprocedure('public.touch_updated_at()'),
      to_regprocedure('public.increment_view_count(uuid)'),
      to_regprocedure('public.toggle_comment_like(uuid,uuid)'),
      to_regprocedure('public.toggle_post_like(uuid,uuid)'))
  loop
    execute format('alter function %s set search_path = pg_catalog, public, pg_temp',f);
  end loop;
end $$;
commit;
