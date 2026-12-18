-- 0033 공개 조회 잠금 + 클라이언트 직접 쓰기 차단
--
-- 왜:
--  1) profiles 는 read_all_profiles(USING true) 와 Supabase 기본 테이블 권한(anon·authenticated 에 테이블 전체 SELECT)
--     때문에 공개 anon 키만으로 모든 회원의 phone·birth_year·gender·points 등을 읽을 수 있었다.
--     RLS 는 '행'만 거르고 '컬럼'은 못 거른다 → 테이블 단위 SELECT 를 회수하고, 허용 목록(allow-list)에 있는 컬럼만
--     컬럼 단위로 다시 준다. 목록에 없는 컬럼(운영에만 있는 컬럼 포함)은 비공개가 된다.
--     본인 비공개 컬럼은 get_my_profile()(security definer, 본인 행만) 또는 서버(service role)로만 읽는다.
--  2) hospitals.submitted_documents(사업자등록증·개설신고증·면허증·대표자 신분증 사본 URL)가 승인된 병원마다 공개돼 있었다
--     → 같은 허용 목록 방식으로 submitted_documents 를 뺀다. 관리자 화면은 service role 로 읽으므로 그대로 동작한다.
--  3) 의사 면허증·전문의 자격증 이미지 URL 이 공개 표 doctors.certifications 에도 복사돼 있었다(병원장·의사 신청 모두)
--     → 서버 전용 표 doctor_documents 로 옮기고 certifications 에서는 지운다. doctors 의 공개 조회(doctors(*) embed 등)는 그대로.
--  4) posts·comments·consultation_rooms·consultation_messages·event_qa·reviews·reservations 의 INSERT/UPDATE 정책 때문에
--     로그인한 사용자가 API 의 검사(본인인증 만 19세·게시판 규칙·보낸 사람 판정·결제 금액)를 건너뛰고 anon 키 + 자기 JWT 로
--     직접 쓸 수 있었다 → 0028 과 같은 방식: 클라이언트 쓰기 정책을 지우고, API 가 검사한 뒤 service role 로 쓴다.
--     정책 이름만 지우면 운영에서 따로 만든 다른 이름의 정책(대시보드 템플릿 등)은 남을 수 있으므로,
--     표 권한(INSERT·UPDATE·필요하면 DELETE)도 anon·authenticated 에서 회수한다 — 정책이 남거나 다시 생겨도 쓸 수 없다.
--     포인트 재적립에 쓰이던 delete_own_review 도 지운다(앱은 이미 서버로만 쓴다).
--     정책·권한이 다시 생겨도 운영·구조 컬럼은 못 바꾸도록 0032 처럼 BEFORE UPDATE 트리거를 건다.
--  5) identity_verifications 는 서버만 읽고 쓴다 — 본인 조회 정책과 클라이언트 롤 권한도 없앤다.
--
-- 실행 순서: 이 변경을 쓰는 코드(get_my_profile 호출, 글·댓글·상담·이벤트 Q&A 서버 쓰기, doctor_documents 저장,
--   /api/upload 잠금)를 먼저 배포(READY)한 뒤 SQL Editor 에서 이 파일 전체를 한 번에 실행한다.
--   먼저 실행하면 예전 코드의 select('*')·직접 INSERT 가 권한 오류로 실패한다(관리자 화면·글쓰기·상담 등).
-- 전체가 하나의 트랜잭션(begin … commit)이다. 중간에 오류(자체 점검 실패·lock_timeout 등)가 나면 아무것도 바뀌지 않는다.
--   SQL Editor 에서 오류가 난 뒤 다음 쿼리가 'current transaction is aborted' 로 실패하면 rollback; 을 한 번 실행하고 다시 시도한다.
--   psql 로 돌릴 때는 -1(--single-transaction) 없이 psql -f 로 실행한다(파일 안에 begin/commit 이 있다).
-- 여러 번 실행해도 안전하다. 운영에 없는 표(event_qa 등)는 to_regclass 로 확인하고 건너뛴다.
-- 앞으로 profiles·hospitals 에 공개 컬럼을 새로 추가하면 GRANT SELECT (새컬럼) ON ... TO anon, authenticated 를 따로 하거나,
--   아래 6번 허용 목록에 넣고 이 파일을 다시 실행한다(허용 목록에 없는 컬럼은 자동으로 비공개가 된다).

begin;

set local lock_timeout = '5s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. 본인 프로필(비공개 컬럼 포함) 조회 — 로그인한 본인 행만 돌려준다
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.get_my_profile()
returns setof public.profiles
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.* from public.profiles p where p.id = auth.uid();
$$;

-- Supabase 는 새 함수에 anon·authenticated EXECUTE 를 기본으로 준다 — anon 은 회수(어차피 auth.uid() 가 없어 빈 결과)
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 글 카운터 트리거를 security definer 로
--    댓글 작성이 서버 권한으로 옮겨지고 posts 의 UPDATE 권한이 회수되면, 호출자 권한으로 돌던 카운터 갱신이
--    고객 세션의 삭제(댓글·좋아요)에서 권한 오류가 난다. 본문은 schema.sql·0005 와 같고, 실행 권한만 함수 소유자로 바꾼다.
--    (update_doctor_answer_count·increment_view_count 는 0006 에서 이미 security definer)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.sync_post_comment_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set comment_count = comment_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set comment_count = greatest(0, comment_count - 1) where id = old.post_id;
  end if;
  return null;
end $$;

create or replace function public.sync_post_like_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set like_count = greatest(0, like_count - 1) where id = old.post_id;
  end if;
  return null;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 클라이언트 직접 쓰기 정책 제거 (+ 서버 전용 표의 본인 조회 정책)
--    남기는 것: 각 표의 SELECT 정책, delete_own_post, delete_own_comment(작성자 확인 후 API 가 세션으로 지운다)
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select v.tbl, v.pol
      from (values
        ('posts'::text,                 'insert_own_post'::text),
        ('posts',                       'update_own_post'),
        ('comments',                    'insert_own_comment'),
        ('comments',                    'update_own_comment'),
        ('consultation_rooms',          'insert_own_consult_room'),
        ('consultation_messages',       'insert_consult_msg'),
        ('event_qa',                    'ask_event_qa'),
        ('event_qa',                    'answer_event_qa'),
        ('reviews',                     'insert_own_review'),      -- 0028 에서 지웠지만 운영 적용 여부를 모르니 다시
        ('reviews',                     'update_own_review'),
        ('reviews',                     'delete_own_review'),
        ('reviews',                     'hospital_hide_review'),
        ('reservations',                'insert_own_reservation'), -- 0028 에서 지웠지만 운영 적용 여부를 모르니 다시
        ('reservations',                'update_own_reservation'), -- (예약 쓰기는 create_customer_booking·서버 권한으로만)
        ('identity_verifications',      'identity_verifications_select_own')
      ) as v(tbl, pol)
  loop
    if to_regclass(format('public.%I', r.tbl)) is null then
      raise notice '0033: public.% 표가 없어 정책 % 는 건너뜀', r.tbl, r.pol;
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', r.pol, r.tbl);
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. 클라이언트 롤의 쓰기 권한 회수 — 이름을 모르는 정책이 남아 있거나(운영에서 따로 만든 정책)
--    schema.sql 재실행으로 insert_own_* 가 다시 생겨도 권한 단계에서 막힌다(schema.sql 은 GRANT 를 하지 않는다).
--    앱의 정상 쓰기는 모두 service role(API) 또는 security definer 함수(카운터·조회수·답변 수·리뷰 포인트)라 영향이 없다.
--    posts·comments 의 DELETE 는 남긴다(delete_own_post·delete_own_comment — 작성자 확인 후 API 가 세션으로 지운다).
--    SELECT 는 건드리지 않는다(실시간 구독·공개 조회 그대로).
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select v.tbl, v.privs
      from (values
        ('posts'::text,             'insert, update'::text),
        ('comments',                'insert, update'),
        ('consultation_rooms',      'insert, update, delete'),
        ('consultation_messages',   'insert, update, delete'),
        ('event_qa',                'insert, update, delete'),
        ('reviews',                 'insert, update, delete'),
        ('reservations',            'insert, update, delete')
      ) as v(tbl, privs)
  loop
    if to_regclass(format('public.%I', r.tbl)) is null then
      raise notice '0033: public.% 표가 없어 쓰기 권한 회수는 건너뜀', r.tbl;
      continue;
    end if;
    execute format('revoke %s on table public.%I from public, anon, authenticated', r.privs, r.tbl);
    execute format('grant all on table public.%I to service_role', r.tbl);
  end loop;
end $$;

-- identity_verifications: 서버(service role)만 쓴다 — 클라이언트 롤의 표 권한 자체를 없앤다
do $$
begin
  if to_regclass('public.identity_verifications') is null then
    raise notice '0033: public.identity_verifications 표가 없어 건너뜀';
    return;
  end if;
  execute 'revoke all on table public.identity_verifications from public, anon, authenticated';
  execute 'grant all on table public.identity_verifications to service_role';
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. 운영·구조 컬럼 보호 트리거 (0032 방식)
--    3·4번으로 클라이언트 UPDATE 는 이미 막혔다. 나중에 정책·권한이 다시 생겨도
--    작성자가 게시판·비밀글·카운터·숨김·작성 시각 같은 컬럼을 직접 못 바꾸게 하는 마지막 잠금이다.
--    0032 와 달리 JWT role 은 보지 않고 current_user 만 본다: 카운터 트리거·update_doctor_answer_count·increment_view_count
--    같은 security definer 함수는 고객 요청(JWT role=authenticated) 안에서 정상적으로 이 컬럼을 바꾸고,
--    그때 current_user 는 함수 소유자다. service role(API)·SQL Editor 도 통과한다.
--    컬럼 이름은 트리거 인자로 받고, 운영에 없는 컬럼(is_secret 등)은 비교 결과가 같아 무시된다.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.protect_server_managed_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  col text;
  new_row jsonb;
  old_row jsonb;
begin
  if current_user::text not in ('anon', 'authenticated') then
    return new;
  end if;
  new_row := to_jsonb(new);
  old_row := to_jsonb(old);
  foreach col in array tg_argv loop
    if (new_row -> col) is distinct from (old_row -> col) then
      raise exception '%.% 은(는) 서버에서만 변경할 수 있습니다.', tg_table_name, col using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

do $$
declare
  r record;
begin
  for r in
    select v.tbl, v.cols
      from (values
        ('posts'::text, array[
          'author_id', 'board_type', 'is_secret', 'is_anonymous', 'anonymous_id',
          'view_count', 'like_count', 'comment_count', 'has_answer', 'answer_count', 'created_at'
        ]::text[]),
        ('comments', array[
          'post_id', 'author_id', 'parent_comment_id', 'is_secret', 'is_anonymous', 'anonymous_id',
          'like_count', 'created_at'
        ]::text[]),
        ('reviews', array[
          'author_id', 'hospital_id', 'doctor_id', 'product_id', 'reservation_id', 'rating', 'hidden', 'created_at'
        ]::text[])
      ) as v(tbl, cols)
  loop
    if to_regclass(format('public.%I', r.tbl)) is null then
      raise notice '0033: public.% 표가 없어 보호 트리거는 건너뜀', r.tbl;
      continue;
    end if;
    execute format('drop trigger if exists protect_server_managed_columns on public.%I', r.tbl);
    execute format(
      'create trigger protect_server_managed_columns before update on public.%I '
      'for each row execute function public.protect_server_managed_columns(%s)',
      r.tbl,
      (select string_agg(quote_literal(u.c), ', ' order by u.o) from unnest(r.cols) with ordinality as u(c, o))
    );
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. 공개 컬럼 허용 목록 (7번 권한 부여와 9번 자체 점검이 같이 쓴다 — 이 트랜잭션이 끝나면 사라진다)
--    is_public = true  : anon·authenticated 가 읽을 수 있는 컬럼
--    is_public = false : 비공개인 줄 알고 있는 컬럼(NOTICE 구분용). 두 목록 어디에도 없는 컬럼도 비공개가 된다.
--    profiles.id·is_admin·is_doctor, hospitals.id·owner_id·status 는 반드시 공개로 남아야 한다:
--    다른 표(products·comments·reservations·consultation_*·post_reports 등)의 RLS 하위 질의가 호출자 권한으로 이 컬럼을 읽고,
--    권한이 없으면 그 표의 조회 전체가 permission denied 로 실패한다.
--    나머지 공개 컬럼은 세션·브라우저 클라이언트가 실제로 읽는 컬럼(글쓴이 이름·사진, 병원 목록·상세)이다.
-- ─────────────────────────────────────────────────────────────────────────────
create temp table lockdown_0033_columns (
  tbl       text    not null,
  col       text    not null,
  is_public boolean not null
) on commit drop;

insert into lockdown_0033_columns (tbl, col, is_public)
select 'profiles', c, true
  from unnest(array['id', 'name', 'profile_image', 'is_doctor', 'is_admin', 'doctor_id', 'created_at']) as u(c)
union all
select 'profiles', c, false
  from unnest(array['phone', 'gender', 'birth_year', 'points', 'login_type', 'country', 'updated_at']) as u(c)
union all
select 'hospitals', c, true
  from unnest(array[
    'id', 'slug', 'name', 'category', 'location', 'phone', 'tags', 'logo_url', 'cover_images',
    'introduction', 'holiday_notice', 'address', 'address_detail', 'map_url', 'rating', 'review_count',
    'owner_id', 'status', 'created_at', 'updated_at', 'lat', 'lng', 'booking_methods'
  ]) as u(c)
union all
select 'hospitals', c, false
  from unnest(array['submitted_documents']) as u(c);

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. 컬럼 단위 SELECT 권한 — profiles·hospitals (허용 목록 방식)
--    테이블 단위 SELECT 가 남아 있으면 컬럼 REVOKE 는 효과가 없다. 그래서 테이블 SELECT 를 회수하고
--    (PostgreSQL 은 이때 같은 종류의 컬럼 권한도 함께 회수한다 → 다시 실행해도 같은 결과),
--    허용 목록 중 실제로 있는 컬럼만 다시 준다(운영에 없는 컬럼 때문에 실패하지 않게 pg_attribute 에서 만든다).
--    INSERT·UPDATE·DELETE 권한은 건드리지 않는다(본인 프로필 수정·가입 시 행 생성은 그대로).
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  r record;
  t regclass;
  public_cols text;
  hidden_cols text;
  unexpected_cols text;
begin
  for r in select distinct l.tbl from lockdown_0033_columns l order by 1
  loop
    t := to_regclass(format('public.%I', r.tbl));
    if t is null then
      raise notice '0033: public.% 표가 없어 컬럼 권한은 건너뜀', r.tbl;
      continue;
    end if;

    select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
      into public_cols
      from pg_attribute a
     where a.attrelid = t and a.attnum > 0 and not a.attisdropped
       and exists (select 1 from lockdown_0033_columns l
                    where l.tbl = r.tbl and l.col = a.attname::text and l.is_public);

    select string_agg(a.attname::text, ', ' order by a.attnum)
      into hidden_cols
      from pg_attribute a
     where a.attrelid = t and a.attnum > 0 and not a.attisdropped
       and not exists (select 1 from lockdown_0033_columns l
                        where l.tbl = r.tbl and l.col = a.attname::text and l.is_public);

    select string_agg(a.attname::text, ', ' order by a.attnum)
      into unexpected_cols
      from pg_attribute a
     where a.attrelid = t and a.attnum > 0 and not a.attisdropped
       and not exists (select 1 from lockdown_0033_columns l
                        where l.tbl = r.tbl and l.col = a.attname::text);

    if public_cols is null then
      raise exception '0033: public.% 에 공개할 컬럼이 없습니다.', r.tbl;
    end if;

    execute format('revoke select on table public.%I from public, anon, authenticated', r.tbl);
    execute format('grant select (%s) on table public.%I to anon, authenticated', public_cols, r.tbl);
    execute format('grant select on table public.%I to service_role', r.tbl);
    raise notice '0033: public.% — anon/authenticated SELECT 허용: % / 비공개: %', r.tbl, public_cols, coalesce(hidden_cols, '(없음)');
    if unexpected_cols is not null then
      raise notice '0033: public.% 에 허용 목록에 없는 컬럼이 있어 비공개로 두었습니다 — 화면이 세션 권한으로 읽는 컬럼이면 GRANT SELECT 가 필요합니다: %',
        r.tbl, unexpected_cols;
    end if;
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. 의사 제출 서류(면허증·전문의 자격증 이미지 URL) — 서버 전용 표로 옮긴다
--    hospital-applications 가 licenseImage·certificationImage 를 doctors.certifications 에 넣어 왔고,
--    doctors 는 read_all_doctors(USING true) + 테이블 전체 SELECT 라 anon 키로 그 URL 이 보였다(/doctor/[id] 자격증 칩에도).
--    doctor_documents 는 RLS 를 켜고 정책 없이, anon·authenticated 권한을 모두 회수한다 → service role 만 읽고 쓴다.
--    기존 행의 certifications 에서 http(s) URL 을 꺼내 옮긴다 — 순서상 첫 URL 이 면허증, 그다음이 전문의 자격증이다
--    (신청 코드가 [licenseImage, certificationImage] 순서로 넣었고 면허증은 필수였다). 글자로 된 자격증 이름은 그대로 둔다.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  moved integer := 0;
  cleaned integer := 0;
begin
  if to_regclass('public.doctors') is null then
    raise notice '0033: public.doctors 표가 없어 의사 제출 서류 이동은 건너뜀';
    return;
  end if;

  create table if not exists public.doctor_documents (
    id          uuid primary key default gen_random_uuid(),
    doctor_id   uuid not null references public.doctors(id) on delete cascade,
    kind        text not null check (kind in ('license', 'specialist')),
    url         text not null,
    created_at  timestamptz not null default now(),
    unique (doctor_id, url)
  );
  alter table public.doctor_documents enable row level security;
  revoke all on table public.doctor_documents from public, anon, authenticated;
  grant all on table public.doctor_documents to service_role;

  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.doctors'::regclass and attname = 'certifications' and attnum > 0 and not attisdropped
  ) then
    insert into public.doctor_documents (doctor_id, kind, url)
    select d.id, case when u.n = 1 then 'license' else 'specialist' end, u.x
      from public.doctors d
      cross join lateral (
        select c.x, row_number() over (order by c.o) as n
          from unnest(d.certifications) with ordinality as c(x, o)
         where c.x ~* '^\s*https?://'
      ) u
    on conflict (doctor_id, url) do nothing;
    get diagnostics moved = row_count;

    update public.doctors d
       set certifications = array(
             select c.x
               from unnest(d.certifications) with ordinality as c(x, o)
              where c.x !~* '^\s*https?://'
              order by c.o)
     where exists (select 1 from unnest(d.certifications) as c(x) where c.x ~* '^\s*https?://');
    get diagnostics cleaned = row_count;
  end if;

  raise notice '0033: 의사 제출 서류 URL % 건을 doctor_documents 로 옮기고 doctors % 행의 certifications 에서 지웠습니다', moved, cleaned;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. 자체 점검 — 하나라도 어긋나면 예외로 전체를 되돌린다
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  leaked_cols text;
  missing_cols text;
  left_policies text;
  left_privs text;
  extra_policies text;
  doctor_urls integer := 0;
begin
  -- 허용 목록 밖의 컬럼(+ 서버 전용 표의 모든 컬럼)이 anon/authenticated 에 열려 있으면 안 된다
  select string_agg(format('%s.%s', c.relname, a.attname), ', ' order by c.relname, a.attnum)
    into leaked_cols
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
   where c.oid in (to_regclass('public.profiles'), to_regclass('public.hospitals'),
                   to_regclass('public.identity_verifications'), to_regclass('public.doctor_documents'))
     and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from lockdown_0033_columns l
                      where l.tbl = c.relname::text and l.col = a.attname::text and l.is_public)
     and (has_column_privilege('anon', c.oid, a.attnum, 'SELECT')
          or has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT'));
  if leaked_cols is not null then
    raise exception '0033: 아직 공개된 비공개 컬럼: %', leaked_cols;
  end if;

  -- 허용 목록의 공개 컬럼(실제로 있는 것)은 남아 있어야 한다 — RLS 하위 질의·화면·embed 가 쓴다
  select string_agg(format('%s.%s', l.tbl, l.col), ', ' order by l.tbl, l.col)
    into missing_cols
    from lockdown_0033_columns l
    join pg_attribute a
      on a.attrelid = to_regclass(format('public.%I', l.tbl))
     and a.attname::text = l.col and a.attnum > 0 and not a.attisdropped
   where l.is_public
     and not (has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')
              and has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT'));
  if missing_cols is not null then
    raise exception '0033: 공개로 남아야 할 컬럼 권한이 빠졌습니다: %', missing_cols;
  end if;

  -- 지운 쓰기 정책이 남아 있으면 안 된다
  select string_agg(format('%s.%s', tablename, policyname), ', ')
    into left_policies
    from pg_policies
   where schemaname = 'public'
     and (tablename::text, policyname::text) in (
       ('posts', 'insert_own_post'), ('posts', 'update_own_post'),
       ('comments', 'insert_own_comment'), ('comments', 'update_own_comment'),
       ('consultation_rooms', 'insert_own_consult_room'), ('consultation_messages', 'insert_consult_msg'),
       ('event_qa', 'ask_event_qa'), ('event_qa', 'answer_event_qa'),
       ('reviews', 'insert_own_review'), ('reviews', 'update_own_review'),
       ('reviews', 'delete_own_review'), ('reviews', 'hospital_hide_review'),
       ('reservations', 'insert_own_reservation'), ('reservations', 'update_own_reservation'),
       ('identity_verifications', 'identity_verifications_select_own')
     );
  if left_policies is not null then
    raise exception '0033: 남아 있는 클라이언트 쓰기 정책: %', left_policies;
  end if;

  -- 클라이언트 롤에 INSERT/UPDATE 권한이 남아 있으면 안 된다(표·컬럼 단위 모두)
  select string_agg(format('%s:%s', c.relname, p.priv), ', ' order by c.relname, p.priv)
    into left_privs
    from pg_class c
    cross join (values ('INSERT'::text), ('UPDATE')) as p(priv)
   where c.oid in (to_regclass('public.posts'), to_regclass('public.comments'),
                   to_regclass('public.consultation_rooms'), to_regclass('public.consultation_messages'),
                   to_regclass('public.event_qa'), to_regclass('public.reviews'),
                   to_regclass('public.reservations'), to_regclass('public.identity_verifications'),
                   to_regclass('public.doctor_documents'))
     and (has_any_column_privilege('anon', c.oid, p.priv)
          or has_any_column_privilege('authenticated', c.oid, p.priv));
  if left_privs is not null then
    raise exception '0033: 클라이언트 쓰기 권한이 남아 있습니다: %', left_privs;
  end if;

  -- doctors.certifications 에 서류 URL 이 남아 있으면 안 된다
  if to_regclass('public.doctors') is not null and exists (
    select 1 from pg_attribute
     where attrelid = 'public.doctors'::regclass and attname = 'certifications' and attnum > 0 and not attisdropped
  ) then
    execute $q$
      select count(*) from public.doctors d
       where exists (select 1 from unnest(d.certifications) as c(x) where c.x ~* '^\s*https?://')
    $q$ into doctor_urls;
    if doctor_urls > 0 then
      raise exception '0033: doctors.certifications 에 서류 URL 이 % 행 남아 있습니다', doctor_urls;
    end if;
  end if;

  -- 참고: 남은 INSERT/UPDATE/ALL 정책(권한을 회수했으므로 효과는 없다 — 정리 대상으로만 알린다)
  select string_agg(format('%s.%s(%s)', tablename, policyname, cmd), ', ')
    into extra_policies
    from pg_policies
   where schemaname = 'public'
     and tablename in ('posts', 'comments', 'consultation_rooms', 'consultation_messages', 'event_qa', 'reviews', 'reservations')
     and cmd in ('INSERT', 'UPDATE', 'ALL');
  if extra_policies is not null then
    raise notice '0033: 남은 INSERT/UPDATE/ALL 정책(권한 회수로 효과 없음): %', extra_policies;
  end if;
end $$;

-- PostgREST 가 새 함수(get_my_profile)·새 표와 바뀐 권한을 바로 보도록 (commit 때 전달된다)
notify pgrst, 'reload schema';

commit;

-- ─────────────────────────────────────────────────────────────────────────────
-- 확인용 (주석을 풀어 따로 실행 — 위 마이그레이션에는 포함되지 않는다)
-- ─────────────────────────────────────────────────────────────────────────────
-- 1) 컬럼 권한: profiles 는 id·name·profile_image·is_doctor·is_admin·doctor_id·created_at 만,
--    hospitals 는 submitted_documents 가 없어야 한다
-- select table_name, grantee, string_agg(column_name, ', ' order by column_name) as selectable
--   from information_schema.column_privileges
--  where table_schema = 'public' and table_name in ('profiles', 'hospitals', 'doctor_documents', 'identity_verifications')
--    and grantee in ('anon', 'authenticated') and privilege_type = 'SELECT'
--  group by table_name, grantee order by 1, 2;
--
-- 2) 남은 정책: posts·comments·consultation_*·reviews·event_qa·reservations 에 INSERT/UPDATE 정책이 없어야 한다
-- select tablename, policyname, cmd from pg_policies
--  where schemaname = 'public'
--    and tablename in ('profiles', 'hospitals', 'posts', 'comments', 'consultation_rooms', 'consultation_messages',
--                      'reviews', 'reservations', 'event_qa', 'identity_verifications', 'doctor_documents')
--  order by 1, 3, 2;
--
-- 3) anon 흉내(끝나면 rollback). 마지막 세 줄만 42501 permission denied 여야 한다.
-- begin;
--   set local role anon;
--   select set_config('request.jwt.claims', '{"role":"anon"}', true);
--   select count(*) from public.products;          -- 성공(정책 하위 질의가 profiles.is_admin·hospitals.owner_id 를 읽는다)
--   select count(*) from public.comments;          -- 성공
--   select id, name, owner_id from public.hospitals limit 1;   -- 성공
--   select id, name, is_doctor from public.profiles limit 1;   -- 성공
--   select name, certifications from public.doctors limit 5;   -- 성공(서류 URL 은 없어야 한다)
--   select phone from public.profiles limit 1;     -- ERROR 42501
--   select submitted_documents from public.hospitals limit 1;  -- ERROR 42501
--   select url from public.doctor_documents limit 1;           -- ERROR 42501
-- rollback;
--
-- 4) 로그인 사용자 흉내(<user-uuid> 를 실제 id 로). get_my_profile 은 본인 행 1개(전화번호 포함)를 돌려줘야 한다.
-- begin;
--   select set_config('request.jwt.claims', '{"role":"authenticated","sub":"<user-uuid>"}', true);
--   set local role authenticated;
--   select id, phone, points, is_admin from public.get_my_profile();
--   select count(*) from public.reservations;      -- 성공(내 예약 수)
--   insert into public.posts(author_id, board_type, title, content)
--     values ('<user-uuid>', 'question', 't', 'c');  -- ERROR 42501 permission denied for table posts
-- rollback;
--
-- 5) 밖에서(anon 키): 아래는 401/403(42501) 이어야 한다
--   curl "$SUPABASE_URL/rest/v1/profiles?select=phone&limit=1" -H "apikey: $ANON_KEY"
--   curl "$SUPABASE_URL/rest/v1/hospitals?select=submitted_documents&limit=1" -H "apikey: $ANON_KEY"
--   curl "$SUPABASE_URL/rest/v1/doctor_documents?select=url&limit=1" -H "apikey: $ANON_KEY"
--   그리고 아래 결과에 https:// 로 시작하는 값이 없어야 한다
--   curl "$SUPABASE_URL/rest/v1/doctors?select=certifications" -H "apikey: $ANON_KEY"
--
-- 6) (선택) 예전 호출자 권한 트리거 때문에 어긋난 카운터를 한 번 다시 세기 — posts.updated_at 도 함께 바뀐다
-- update public.posts p set comment_count = (select count(*) from public.comments c where c.post_id = p.id)
--  where comment_count is distinct from (select count(*) from public.comments c where c.post_id = p.id);
-- update public.posts p set like_count = (select count(*) from public.post_likes l where l.post_id = p.id)
--  where like_count is distinct from (select count(*) from public.post_likes l where l.post_id = p.id);
