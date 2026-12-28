-- 0035 병원 메모 비공개 + 알림·신고 직접 쓰기 정리
--
--  reservations.memo  병원이 적는 메모. 예약한 고객이 공개 키로 자기 예약을 읽을 때(실시간 알림 포함) 같이 보였다.
--                     병원 화면은 서버(/api/my-hospital)로만 읽으므로 고객·병원 모두 직접 조회에서 이 칸만 뺀다.
--  notifications      본인 알림을 직접 만들거나 내용을 고칠 수 있어 예약 일정 변경 기록을 꾸밀 수 있었다.
--                     알림은 서버와 예약 트리거만 만든다. 본인은 읽기·읽음 표시·삭제만 한다.
--  post_reports       신고자를 다른 회원으로 적을 수 있었다. 본인 이름으로, 처리 전 상태로만 접수한다.
--
-- 실행 순서: 이 변경에 맞춘 코드를 먼저 배포(READY)한 뒤 SQL Editor 에서 파일 전체를 한 번에 실행한다.
--   먼저 실행하면 예전 코드의 내 예약 조회(select *)가 권한 오류로 비어 보인다.
-- 하나의 트랜잭션이다. 끝의 자체 점검이 하나라도 어긋나면 아무것도 바뀌지 않는다. 여러 번 실행해도 결과가 같다.
begin;
set local lock_timeout = '5s';

-- 1. 예약 — memo 를 뺀 칸만 다시 준다(표 단위 권한을 거두면 칸 단위 권한도 함께 사라진다)
do $$
declare cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols
    from pg_attribute
   where attrelid = 'public.reservations'::regclass and attnum > 0 and not attisdropped and attname <> 'memo';
  revoke select on table public.reservations from public, anon, authenticated;
  execute format('grant select (%s) on table public.reservations to anon, authenticated', cols);
  grant select on table public.reservations to service_role;
end $$;

-- 2. 알림 — 만들기·내용 고치기는 서버만. 본인은 읽음 표시만 바꾼다
revoke insert, update on table public.notifications from public, anon, authenticated;
grant update (is_read) on table public.notifications to authenticated;
grant all on table public.notifications to service_role;

-- 3. 글 신고 — 본인 이름으로, 처리 전 상태로만
drop policy if exists "auth_insert_post_reports" on public.post_reports;
drop policy if exists "insert_own_post_report" on public.post_reports;
create policy "insert_own_post_report" on public.post_reports
  for insert with check (
    reporter_id = (select auth.uid())
    and status = 'pending' and resolution is null and resolved_by is null and resolved_at is null
  );

-- 자체 점검 — 권한을 대조한 뒤, 실제로 로그인한 고객 권한이 되어 본다
do $$
declare
  customer uuid;
  other uuid;
  sample_post uuid;
  unknown_policies text;
  col text;
begin
  foreach col in array array['anon', 'authenticated'] loop
    if has_column_privilege(col, 'public.reservations', 'memo', 'select') then
      raise exception '0035: % 권한으로 병원 메모가 보입니다.', col;
    end if;
    if not has_column_privilege(col, 'public.reservations', 'id', 'select') then
      raise exception '0035: % 권한으로 예약을 읽을 수 없습니다.', col;
    end if;
    if has_table_privilege(col, 'public.notifications', 'insert') or has_column_privilege(col, 'public.notifications', 'content', 'update') then
      raise exception '0035: % 권한으로 알림을 만들거나 고칠 수 있습니다.', col;
    end if;
  end loop;
  if not has_column_privilege('service_role', 'public.reservations', 'memo', 'select')
     or not has_table_privilege('service_role', 'public.notifications', 'insert') then
    raise exception '0035: 서버 권한이 모자랍니다.';
  end if;
  -- 정책은 서로 OR 로 합쳐진다. 저장소에 없는 접수 정책이 있으면 위에서 좁힌 조건이 다시 열린다
  select string_agg(policyname, ', ') into unknown_policies from pg_policies
   where schemaname = 'public' and tablename = 'post_reports' and permissive = 'PERMISSIVE'
     and cmd in ('INSERT', 'ALL') and policyname <> 'insert_own_post_report';
  if unknown_policies is not null then
    raise exception '0035: 저장소에 없는 신고 접수 정책이 있습니다: %', unknown_policies;
  end if;

  select id into customer from public.profiles where not is_doctor and not coalesce(is_admin, false) order by created_at limit 1;
  select id into other from public.profiles where id <> customer limit 1;
  select id into sample_post from public.posts limit 1;
  if customer is null then
    raise notice '0035: 고객 계정이 없어 실제 권한 점검은 건너뛰었습니다.';
    return;
  end if;

  perform set_config('request.jwt.claim.sub', customer::text, true),
          set_config('request.jwt.claim.role', 'authenticated', true),
          set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', customer)::text, true);
  set local role authenticated;

  perform id, status, visit_at, amount, payment_status from public.reservations limit 1;
  begin
    perform memo from public.reservations limit 1;
    raise exception '0035: 고객이 병원 메모를 읽을 수 있습니다.' using errcode = 'P0001';
  exception when insufficient_privilege then null; -- 막힌 것이 정상
  end;

  update public.notifications set is_read = is_read where user_id = customer; -- 읽음 표시는 되어야 한다
  begin
    insert into public.notifications (user_id, type, title, content) values (customer, 'info', '0035 점검', '');
    raise exception '0035: 고객이 알림을 직접 만들 수 있습니다.' using errcode = 'P0001';
  exception when insufficient_privilege then null;
  end;

  if sample_post is not null then
    begin
      insert into public.post_reports (post_id, reporter_id, reason) values (sample_post, customer, '기타');
      raise exception 'rollback' using errcode = 'P0035'; -- 접수는 되어야 한다. 점검용 신고는 남기지 않는다
    exception when sqlstate 'P0035' then null;
    end;
    if other is not null then
      begin
        insert into public.post_reports (post_id, reporter_id, reason) values (sample_post, other, '기타');
        raise exception '0035: 다른 회원 이름으로 신고할 수 있습니다.' using errcode = 'P0001';
      exception when insufficient_privilege then null;
      end;
    end if;
  end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true), set_config('request.jwt.claims', '', true);
  raise notice '0035: 점검 통과';
end $$;

commit;

-- 되돌리기: 아래를 실행한다.
-- begin;
-- grant select on table public.reservations to anon, authenticated;
-- grant insert, update on table public.notifications to authenticated;
-- drop policy if exists "insert_own_post_report" on public.post_reports;
-- create policy "auth_insert_post_reports" on public.post_reports for insert with check (auth.role() = 'authenticated');
-- commit;
