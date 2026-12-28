-- 0034 공개 키로 직접 읽을 수 있는 행을 화면에 실제로 보이는 것으로 좁힌다
--
--  profiles  본인 행만. 후기·글의 작성자 이름은 서버 API 가 붙인다.
--  doctors   승인된 병원의 수락된 의사(나간 의사 포함 — 예전 후기에 이름이 남는다). 신청 중·거절은 본인과 그 병원 대표만.
--  posts·comments  익명 글·댓글은 본인만. 다른 의사에게는 서버 API 가 작성자를 지우고 내려 준다.
--                  비밀 댓글에 단 답글은 비밀로 맞춘다(새 답글은 서버 API 가 비밀로 저장한다).
--  profiles.profile_image  본인이 직접 바꿀 때도 우리 사이트에 올린 사진만(/api/profile 과 같은 규칙).
--
-- 실행 순서: 이 규칙에 맞춘 코드를 먼저 배포(READY)한 뒤 SQL Editor 에서 파일 전체를 한 번에 실행한다.
--   먼저 실행하면 예전 코드에서 작성자 이름이 '익명'으로 나오고 의사 라운지의 익명 글이 보이지 않는다.
-- 하나의 트랜잭션이다. 끝의 자체 점검이 하나라도 어긋나면 아무것도 바뀌지 않는다. 여러 번 실행해도 결과가 같다.
-- 되돌리기: 파일 맨 아래 참고.
begin;
set local lock_timeout = '5s';

drop policy if exists "read_all_profiles" on public.profiles;
drop policy if exists "read_own_profile" on public.profiles;
create policy "read_own_profile" on public.profiles
  for select using (id = (select auth.uid()));

drop policy if exists "read_all_doctors" on public.doctors;
drop policy if exists "read_visible_doctors" on public.doctors;
create policy "read_visible_doctors" on public.doctors
  for select using (
    user_id = (select auth.uid())
    or exists (select 1 from public.hospitals h where h.id = doctors.hospital_id and h.owner_id = (select auth.uid()))
    or (
      member_status in ('active', 'left')
      and (hospital_id is null or exists (select 1 from public.hospitals h where h.id = doctors.hospital_id and h.status = 'approved'))
    )
  );

drop policy if exists "read_all_posts" on public.posts;
drop policy if exists "read_visible_posts" on public.posts;
create policy "read_visible_posts" on public.posts
  for select using (
    author_id = (select auth.uid())
    or (
      not is_anonymous
      and ((select public.viewer_is_doctor_or_admin()) or (board_type = 'question' and not is_secret))
    )
  );

drop policy if exists "read_all_comments" on public.comments;
drop policy if exists "read_visible_comments" on public.comments;
create policy "read_visible_comments" on public.comments
  for select using (
    author_id = (select auth.uid())
    or (
      not is_anonymous
      and (
        exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_admin)
        -- 글을 볼 수 있어야 댓글도(위 posts 정책을 따른다)
        or (not is_secret and exists (select 1 from public.posts po where po.id = comments.post_id))
        or (is_secret and exists (select 1 from public.posts po where po.id = comments.post_id and po.author_id = (select auth.uid())))
      )
    )
  );

update public.comments r set is_secret = true
  from public.comments p
 where p.id = r.parent_comment_id and p.is_secret and not r.is_secret;

-- 검사 대상을 정하는 방식은 0032(protect_profile_privileges)와 같다. 서버 권한·가입 트리거·SQL Editor 는 통과한다.
create or replace function public.protect_profile_image()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  jwt_role text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
begin
  if current_user::text not in ('anon', 'authenticated') and jwt_role not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.profile_image is not distinct from old.profile_image then return new; end if;
  end if;
  if coalesce(new.profile_image, '') = ''
     or new.profile_image ~ '^/profile-avatars/[A-Za-z0-9_-]+[.]png$'
     or new.profile_image ~ '^https://4ipmgcqyzk6ysqa7[.]public[.]blob[.]vercel-storage[.]com/(profile-images|images)/[A-Za-z0-9._%-]+$' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.profile_image := null;
    return new;
  end if;
  raise exception '프로필 사진은 마이닥에 올린 사진만 쓸 수 있습니다.' using errcode = '42501';
end $$;

drop trigger if exists protect_profile_image on public.profiles;
create trigger protect_profile_image
  before insert or update on public.profiles
  for each row execute function public.protect_profile_image();

-- 자체 점검 — 정책 이름을 대조한 뒤, 실제로 비로그인·로그인 권한이 되어 읽어 본다.
do $$
declare
  expected_doctors bigint;
  expected_posts bigint;
  sample record;
  unknown_policies text;
  n bigint;
begin
  if (select count(*) from pg_class
       where oid in ('public.profiles'::regclass, 'public.doctors'::regclass, 'public.posts'::regclass, 'public.comments'::regclass)
         and relrowsecurity) <> 4 then
    raise exception '0034: RLS 가 꺼진 표가 있습니다.';
  end if;
  -- 조회 정책은 서로 OR 로 합쳐진다. 저장소에 없는 정책이 하나라도 있으면 위에서 좁힌 범위가 다시 열린다
  select string_agg(tablename || '.' || policyname, ', ') into unknown_policies from pg_policies
   where schemaname = 'public' and permissive = 'PERMISSIVE' and cmd in ('SELECT', 'ALL')
     and (tablename, policyname) not in (
       ('profiles', 'read_own_profile'), ('doctors', 'read_visible_doctors'),
       ('posts', 'read_visible_posts'), ('comments', 'read_visible_comments'))
     and tablename in ('profiles', 'doctors', 'posts', 'comments');
  if unknown_policies is not null then
    raise exception '0034: 저장소에 없는 조회 정책이 있습니다: %', unknown_policies;
  end if;
  select count(*) into expected_doctors from public.doctors d
   where d.member_status in ('active', 'left')
     and (d.hospital_id is null or exists (select 1 from public.hospitals h where h.id = d.hospital_id and h.status = 'approved'));
  select count(*) into expected_posts from public.posts where board_type = 'question' and not is_secret and not is_anonymous;

  -- 로그인하지 않은 사람
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select count(*) into n from public.profiles;
  if n <> 0 then raise exception '0034: 비로그인에 회원 %명이 보입니다.', n; end if;
  select count(*) into n from public.doctors;
  if n <> expected_doctors then raise exception '0034: 비로그인에 보이는 의사 % (예상 %)', n, expected_doctors; end if;
  select count(*) into n from public.posts;
  if n <> expected_posts then raise exception '0034: 비로그인에 보이는 글 % (예상 %)', n, expected_posts; end if;
  select count(*) into n from public.comments where is_anonymous or is_secret;
  if n <> 0 then raise exception '0034: 비로그인에 익명·비밀 댓글 %개가 보입니다.', n; end if;
  perform 1 from public.reviews limit 1;       -- 다른 표의 정책이 위 표를 읽을 때 권한 오류가 없는지
  perform 1 from public.products limit 1;
  perform 1 from public.hospitals limit 1;
  perform 1 from public.comments limit 1;
  reset role;

  -- 로그인한 고객 한 명, 의사 한 명, 관리자 한 명
  for sample in
    (select id, '고객' as kind from public.profiles where not is_doctor and not coalesce(is_admin, false) limit 1)
    union all (select id, '의사' from public.profiles where is_doctor and not coalesce(is_admin, false) limit 1)
    union all (select id, '관리자' from public.profiles where is_admin limit 1)
  loop
    perform set_config('request.jwt.claim.sub', sample.id::text, true),
            set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', sample.id)::text, true);
    set local role authenticated;
    select count(*) into n from public.profiles;
    if n <> 1 then raise exception '0034: % 권한에 회원 %명이 보입니다(본인 1명이어야 함).', sample.kind, n; end if;
    select count(*) into n from public.posts where is_anonymous and author_id <> sample.id;
    if n <> 0 then raise exception '0034: % 권한에 남의 익명 글 %개가 보입니다.', sample.kind, n; end if;
    select count(*) into n from public.comments where is_anonymous and author_id <> sample.id;
    if n <> 0 then raise exception '0034: % 권한에 남의 익명 댓글 %개가 보입니다.', sample.kind, n; end if;
    select count(*) into n from public.posts where board_type = 'question' and not is_secret and not is_anonymous;
    if n <> expected_posts then raise exception '0034: % 권한에 보이는 질문글 % (예상 %)', sample.kind, n, expected_posts; end if;
    perform 1 from public.products limit 1;
    perform 1 from public.reservations limit 1;
    if sample.kind = '고객' then
      begin
        update public.profiles set profile_image = 'https://example.invalid/x.png' where id = sample.id;
        if found then raise exception '0034: 바깥 주소가 프로필 사진으로 저장됩니다.' using errcode = 'P0001'; end if;
      exception when insufficient_privilege then null; -- 막힌 것이 정상
      end;
    end if;
    reset role;
  end loop;

  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  raise notice '0034: 점검 통과 — 공개 의사 %명, 공개 질문글 %개', expected_doctors, expected_posts;
end $$;

commit;

-- 되돌리기(예전처럼 넓게): 아래를 실행한 뒤 0019 의 posts·comments 정책 부분을 다시 실행한다.
-- begin;
-- drop policy if exists "read_own_profile" on public.profiles;
-- create policy "read_all_profiles" on public.profiles for select using (true);
-- drop policy if exists "read_visible_doctors" on public.doctors;
-- create policy "read_all_doctors" on public.doctors for select using (true);
-- drop trigger if exists protect_profile_image on public.profiles;
-- commit;
