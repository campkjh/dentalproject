-- Install with the database owner. No row changes. Reject cascading deletion at the source.
begin;
set local lock_timeout = '5s';
create or replace function public.keep_transaction_history()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if old.is_admin or old.is_doctor or old.points <> 0
    or exists(select 1 from public.reservations where user_id=old.id)
    or exists(select 1 from public.point_history where user_id=old.id)
    or exists(select 1 from public.coupons where user_id=old.id and status='used')
    or exists(select 1 from public.hospitals where owner_id=old.id)
    or exists(select 1 from public.doctors where user_id=old.id)
  then raise exception 'Retention review required' using errcode='23503'; end if;
  return old;
end;
$$;
revoke all on function public.keep_transaction_history() from public, anon, authenticated;
drop trigger if exists preserve_account_history on public.profiles;
create trigger preserve_account_history before delete on public.profiles
for each row execute function public.keep_transaction_history();

-- Signed uploads are issued server-side. Block direct client access even under a broader permissive policy.
drop policy if exists mydoc_documents_private on storage.objects;
create policy mydoc_documents_private on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'mydoc-private-docs') with check (bucket_id <> 'mydoc-private-docs');
do $$
begin
 if not exists(select 1 from storage.buckets where id='mydoc-private-docs' and not public)
   or exists(select 1 from pg_class where oid in ('public.doctor_documents'::regclass, 'public.identity_verifications'::regclass, 'public.reservations'::regclass, 'storage.objects'::regclass) and not relrowsecurity)
   or has_table_privilege('authenticated','public.doctor_documents','select')
   or has_table_privilege('anon','public.doctor_documents','select')
 then raise exception 'Verify private storage and migrations 0032-0035'; end if;
end;
$$;
commit;
