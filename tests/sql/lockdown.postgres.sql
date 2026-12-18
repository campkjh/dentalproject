-- 0033_lockdown_public_reads_and_direct_writes 검증.
-- Run only in an empty, disposable local database named mydoc_test_*  (예: createdb mydoc_test_lockdown && psql -d mydoc_test_lockdown -f tests/sql/lockdown.postgres.sql)
-- 0033 은 파일 안에 begin/commit 이 있으므로 이 파일은 바깥 트랜잭션 없이 실행한다(psql -1 금지).
\set ON_ERROR_STOP on
do $$ begin if current_database() not like 'mydoc_test_%' then raise exception 'Refusing non-test database'; end if; end $$;

do $$ begin
 if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
 if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
 if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;
-- 다른 테스트가 BYPASSRLS 없이 만들었을 수도 있다 — Supabase 의 service_role 처럼 RLS 를 우회하게 맞춘다
alter role service_role bypassrls;

create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- ── 운영과 비슷한 최소 스키마(schema.sql 의 해당 컬럼·정책) ─────────────────────
-- profiles.marketing_note·hospitals.internal_memo 는 '운영에만 있는 컬럼' 흉내 — 허용 목록에 없으니 비공개가 되어야 한다.
-- event_qa 는 일부러 만들지 않는다(운영에 없는 표를 건너뛰는지).
create table public.profiles (
  id uuid primary key, name text not null default '', phone text, login_type text, gender text, birth_year text,
  country text, profile_image text, points integer not null default 0, is_doctor boolean not null default false,
  is_admin boolean not null default false, doctor_id uuid, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), marketing_note text
);
create table public.hospitals (
  id uuid primary key, slug text, name text not null, owner_id uuid references public.profiles(id),
  status text not null default 'approved', phone text, submitted_documents jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), internal_memo text
);
create table public.products (
  id uuid primary key, hospital_id uuid references public.hospitals(id) on delete cascade, title text, status text not null default 'active'
);
create table public.doctors (
  id uuid primary key, user_id uuid, hospital_id uuid references public.hospitals(id) on delete set null, name text not null,
  member_status text not null default 'active', is_active boolean not null default true, certifications text[] not null default '{}'
);
create table public.posts (
  id uuid primary key default gen_random_uuid(), author_id uuid not null references public.profiles(id) on delete cascade,
  board_type text not null, title text not null, content text not null, is_anonymous boolean not null default false,
  anonymous_id text, view_count integer not null default 0, like_count integer not null default 0,
  comment_count integer not null default 0, has_answer boolean not null default false, answer_count integer not null default 0,
  is_secret boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.comments (
  id uuid primary key default gen_random_uuid(), post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade, parent_comment_id uuid references public.comments(id) on delete cascade,
  content text not null, is_anonymous boolean not null default false, anonymous_id text, like_count integer not null default 0,
  created_at timestamptz not null default now()
);
create table public.post_likes (
  post_id uuid references public.posts(id) on delete cascade, user_id uuid references public.profiles(id) on delete cascade,
  primary key (post_id, user_id)
);
create table public.consultation_rooms (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id), hospital_id uuid not null references public.hospitals(id),
  last_message text, last_at timestamptz not null default now(), unique (user_id, hospital_id)
);
create table public.consultation_messages (
  id uuid primary key default gen_random_uuid(), room_id uuid not null references public.consultation_rooms(id) on delete cascade,
  sender_type text not null, sender_id uuid, content text not null
);
create table public.reviews (
  id uuid primary key default gen_random_uuid(), author_id uuid not null references public.profiles(id), hospital_id uuid,
  doctor_id uuid, product_id uuid, reservation_id uuid, rating numeric not null default 5, content text not null default '',
  hidden boolean not null default false, created_at timestamptz not null default now()
);
create table public.reservations (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id), hospital_id uuid not null references public.hospitals(id),
  status text not null default 'pending', amount integer not null default 0, customer_name text not null, customer_phone text not null
);
create table public.identity_verifications (
  user_id uuid primary key references public.profiles(id), ci_hash text not null, verified_name text not null
);

-- schema.sql 의 (호출자 권한) 카운터 트리거 — 0033 이 security definer 로 바꾼다
create function public.sync_post_comment_count() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then update public.posts set comment_count = comment_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then update public.posts set comment_count = greatest(0, comment_count - 1) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger trg_sync_post_comment_count after insert or delete on public.comments for each row execute function public.sync_post_comment_count();
create function public.sync_post_like_count() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then update public.posts set like_count = like_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then update public.posts set like_count = greatest(0, like_count - 1) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger trg_sync_post_like_count after insert or delete on public.post_likes for each row execute function public.sync_post_like_count();

alter table public.profiles enable row level security;
alter table public.hospitals enable row level security;
alter table public.products enable row level security;
alter table public.doctors enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.consultation_rooms enable row level security;
alter table public.consultation_messages enable row level security;
alter table public.reviews enable row level security;
alter table public.reservations enable row level security;
alter table public.identity_verifications enable row level security;

create policy read_all_profiles on public.profiles for select using (true);
create policy update_own_profile on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy read_hospitals on public.hospitals for select using (status = 'approved' or owner_id = auth.uid());
create policy read_active_products on public.products for select using (status = 'active');
create policy owner_read_own_products on public.products for select using (
  exists (select 1 from public.hospitals h where h.id = products.hospital_id and h.owner_id = auth.uid())
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true)
);
create policy read_all_doctors on public.doctors for select using (true);
create policy read_all_posts on public.posts for select using (true);
create policy insert_own_post on public.posts for insert with check (auth.uid() = author_id);
create policy update_own_post on public.posts for update using (auth.uid() = author_id);
create policy delete_own_post on public.posts for delete using (auth.uid() = author_id);
-- 운영에서 대시보드 템플릿으로 따로 만든 정책 흉내 — 이름으로는 안 지워지지만 권한 회수로 막혀야 한다
create policy "Enable insert for authenticated users only" on public.posts for insert to authenticated with check (true);
create policy read_all_comments on public.comments for select using (true);
create policy insert_own_comment on public.comments for insert with check (auth.uid() = author_id);
create policy update_own_comment on public.comments for update using (auth.uid() = author_id);
create policy delete_own_comment on public.comments for delete using (auth.uid() = author_id);
create policy manage_own_post_like on public.post_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy read_own_consult_room on public.consultation_rooms for select using (
  auth.uid() = user_id or exists (select 1 from public.hospitals h where h.id = consultation_rooms.hospital_id and h.owner_id = auth.uid())
);
create policy insert_own_consult_room on public.consultation_rooms for insert with check (auth.uid() = user_id);
create policy read_consult_msg on public.consultation_messages for select using (
  exists (select 1 from public.consultation_rooms r where r.id = consultation_messages.room_id
          and (r.user_id = auth.uid() or exists (select 1 from public.hospitals h where h.id = r.hospital_id and h.owner_id = auth.uid())))
);
create policy insert_consult_msg on public.consultation_messages for insert with check (
  exists (select 1 from public.consultation_rooms r where r.id = room_id
          and (r.user_id = auth.uid() or exists (select 1 from public.hospitals h where h.id = r.hospital_id and h.owner_id = auth.uid())))
);
create policy read_all_reviews on public.reviews for select using (true);
create policy insert_own_review on public.reviews for insert with check (auth.uid() = author_id);
create policy update_own_review on public.reviews for update using (auth.uid() = author_id) with check (auth.uid() = author_id);
create policy delete_own_review on public.reviews for delete using (auth.uid() = author_id);
create policy read_own_reservation on public.reservations for select using (
  auth.uid() = user_id or exists (select 1 from public.hospitals h where h.id = reservations.hospital_id and h.owner_id = auth.uid())
);
create policy insert_own_reservation on public.reservations for insert with check (auth.uid() = user_id);
create policy update_own_reservation on public.reservations for update using (auth.uid() = user_id);
create policy identity_verifications_select_own on public.identity_verifications for select using (auth.uid() = user_id);

-- Supabase 기본 권한 흉내: 클라이언트 롤에 모든 표 권한
grant all on all tables in schema public to anon, authenticated, service_role;

insert into public.profiles (id, name, phone, gender, birth_year, points, is_admin, marketing_note) values
  ('11111111-1111-4111-8111-111111111111', '고객', '01011112222', 'F', '1990', 500, false, 'secret'),
  ('22222222-2222-4222-8222-222222222222', '원장', '01033334444', 'M', '1980', 0, false, null),
  ('33333333-3333-4333-8333-333333333333', '관리자', '01055556666', null, null, 0, true, null);
insert into public.hospitals (id, slug, name, owner_id, submitted_documents, internal_memo) values
  ('44444444-4444-4444-8444-444444444444', 'h1', '검증치과', '22222222-2222-4222-8222-222222222222',
   '{"의사 면허증": "https://x.public.blob.vercel-storage.com/hospital-docs/license.png"}', 'memo');
insert into public.products (id, hospital_id, title) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '44444444-4444-4444-8444-444444444444', '스케일링');
insert into public.doctors (id, user_id, hospital_id, name, certifications) values
  ('77777777-7777-4777-8777-777777777777', '22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', '원장',
   array['보존과 전문의',
         'https://x.public.blob.vercel-storage.com/hospital-docs/license.png',
         'https://x.public.blob.vercel-storage.com/hospital-docs/cert.png']);
insert into public.posts (id, author_id, board_type, title, content) values
  ('55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', 'question', '질문', '내용');
insert into public.consultation_rooms (id, user_id, hospital_id) values
  ('66666666-6666-4666-8666-666666666666', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444');
insert into public.reviews (id, author_id, hospital_id, content) values
  ('88888888-8888-4888-8888-888888888888', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', '좋아요');
insert into public.identity_verifications (user_id, ci_hash, verified_name) values
  ('11111111-1111-4111-8111-111111111111', 'hash', '고객');

-- ── 0033 을 두 번 적용(다시 실행해도 같은 결과여야 한다) ───────────────────────
\ir ../../supabase/migrations/0033_lockdown_public_reads_and_direct_writes.sql
\ir ../../supabase/migrations/0033_lockdown_public_reads_and_direct_writes.sql

-- ── 데이터 이동: 의사 서류 URL 은 doctor_documents 로, certifications 에는 이름만 ──
do $$ begin
  if (select count(*) from public.doctor_documents where doctor_id = '77777777-7777-4777-8777-777777777777') <> 2 then
    raise exception 'doctor documents not moved exactly once';
  end if;
  if not exists (select 1 from public.doctor_documents
                  where kind = 'license' and url = 'https://x.public.blob.vercel-storage.com/hospital-docs/license.png') then
    raise exception 'license document kind wrong';
  end if;
  if not exists (select 1 from public.doctor_documents
                  where kind = 'specialist' and url = 'https://x.public.blob.vercel-storage.com/hospital-docs/cert.png') then
    raise exception 'specialist document kind wrong';
  end if;
  if (select certifications from public.doctors where id = '77777777-7777-4777-8777-777777777777') <> array['보존과 전문의'] then
    raise exception 'certification names changed or URLs left';
  end if;
  if not exists (select 1 from pg_policies where tablename = 'posts' and policyname = 'Enable insert for authenticated users only') then
    raise exception 'test setup: extra policy should still exist (only privileges block it)';
  end if;
  if exists (select 1 from pg_policies where policyname in ('insert_own_post', 'insert_own_comment', 'insert_own_consult_room',
             'insert_consult_msg', 'insert_own_reservation', 'update_own_reservation', 'delete_own_review', 'identity_verifications_select_own')) then
    raise exception 'named client write policy left';
  end if;
  if not has_table_privilege('authenticated', 'public.posts', 'DELETE')
     or not has_table_privilege('authenticated', 'public.comments', 'DELETE') then
    raise exception 'author delete privilege removed';
  end if;
end $$;

-- ── anon: 공개 컬럼·RLS 하위 질의는 그대로, 비공개 컬럼은 42501 ───────────────
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  perform id, name, profile_image, is_doctor, is_admin, doctor_id, created_at from public.profiles;
  perform id, slug, name, owner_id, status, phone, created_at, updated_at from public.hospitals;
  if (select count(*) from public.products) <> 1 then raise exception 'anon product read broken (policy subqueries)'; end if;
  if (select count(*) from public.posts) <> 1 then raise exception 'anon post read broken'; end if;
  if exists (select 1 from public.doctors d, unnest(d.certifications) as c(x) where c.x ~* '^\s*https?://') then
    raise exception 'doctor document URL still public';
  end if;

  begin perform phone from public.profiles; raise exception 'anon read profiles.phone';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.profiles where birth_year = '1990'; raise exception 'anon filtered on profiles.birth_year';
  exception when insufficient_privilege then null; end;
  begin perform h.name, p.phone from public.hospitals h join public.profiles p on p.id = h.owner_id; raise exception 'anon embedded profiles.phone';
  exception when insufficient_privilege then null; end;
  begin perform points from public.profiles; raise exception 'anon read profiles.points';
  exception when insufficient_privilege then null; end;
  begin perform marketing_note from public.profiles; raise exception 'unlisted profiles column is public';
  exception when insufficient_privilege then null; end;
  begin perform * from public.profiles; raise exception 'anon select * on profiles';
  exception when insufficient_privilege then null; end;
  begin perform submitted_documents from public.hospitals; raise exception 'anon read hospitals.submitted_documents';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.hospitals where submitted_documents is not null; raise exception 'anon filtered on submitted_documents';
  exception when insufficient_privilege then null; end;
  begin perform internal_memo from public.hospitals; raise exception 'unlisted hospitals column is public';
  exception when insufficient_privilege then null; end;
  begin perform url from public.doctor_documents; raise exception 'anon read doctor_documents';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.identity_verifications; raise exception 'anon read identity_verifications';
  exception when insufficient_privilege then null; end;
  begin perform public.get_my_profile(); raise exception 'anon can call get_my_profile';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── authenticated(고객 u1): 본인 프로필은 get_my_profile 로만, 직접 쓰기는 모두 42501 ──
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
do $$
declare
  me record;
begin
  if (select count(*) from public.get_my_profile()) <> 1 then raise exception 'get_my_profile must return exactly my row'; end if;
  select * into me from public.get_my_profile();
  if me.id <> '11111111-1111-4111-8111-111111111111'::uuid or me.phone is distinct from '01011112222' or me.points <> 500 then
    raise exception 'get_my_profile returned wrong row';
  end if;
  begin perform phone from public.profiles where id = auth.uid(); raise exception 'authenticated read profiles.phone directly';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.reservations) <> 0 then raise exception 'reservation read broken'; end if;

  begin insert into public.posts (author_id, board_type, title, content) values (auth.uid(), 'free', 't', 'c');
    raise exception 'authenticated inserted a post (identity gate bypass)';
  exception when insufficient_privilege then null; end;
  begin insert into public.comments (post_id, author_id, content) values ('55555555-5555-4555-8555-555555555555', auth.uid(), 'x');
    raise exception 'authenticated inserted a comment';
  exception when insufficient_privilege then null; end;
  begin insert into public.consultation_rooms (user_id, hospital_id) values (auth.uid(), '44444444-4444-4444-8444-444444444444');
    raise exception 'authenticated inserted a consultation room';
  exception when insufficient_privilege then null; end;
  begin insert into public.consultation_messages (room_id, sender_type, sender_id, content)
      values ('66666666-6666-4666-8666-666666666666', 'hospital', auth.uid(), 'spoof');
    raise exception 'authenticated inserted a consultation message';
  exception when insufficient_privilege then null; end;
  begin insert into public.reservations (user_id, hospital_id, customer_name, customer_phone)
      values (auth.uid(), '44444444-4444-4444-8444-444444444444', 'a', 'b');
    raise exception 'authenticated inserted a reservation';
  exception when insufficient_privilege then null; end;
  begin update public.posts set board_type = 'free' where id = '55555555-5555-4555-8555-555555555555';
    raise exception 'authenticated updated a post';
  exception when insufficient_privilege then null; end;
  begin update public.reviews set hidden = false where author_id = auth.uid();
    raise exception 'authenticated updated a review';
  exception when insufficient_privilege then null; end;
  begin delete from public.reviews where author_id = auth.uid();
    raise exception 'authenticated deleted a review';
  exception when insufficient_privilege then null; end;
  begin insert into public.doctor_documents (doctor_id, kind, url)
      values ('77777777-7777-4777-8777-777777777777', 'license', 'https://evil.example/x.png');
    raise exception 'authenticated wrote doctor_documents';
  exception when insufficient_privilege then null; end;

  -- 좋아요는 세션으로 그대로 쓴다 → definer 카운터가 posts 를 갱신해야 한다
  insert into public.post_likes (post_id, user_id) values ('55555555-5555-4555-8555-555555555555', auth.uid());
end $$;
reset role;

-- ── 카운터: 서버 권한 댓글 작성 + 세션의 삭제(좋아요·댓글)에서도 맞아야 한다 ──
do $$ begin
  if (select like_count from public.posts where id = '55555555-5555-4555-8555-555555555555') <> 1 then
    raise exception 'like_count not incremented by definer trigger';
  end if;
end $$;
set role service_role;
insert into public.comments (id, post_id, author_id, content) values
  ('99999999-9999-4999-8999-999999999999', '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', '답변');
reset role;
do $$ begin
  if (select comment_count from public.posts where id = '55555555-5555-4555-8555-555555555555') <> 1 then
    raise exception 'comment_count not incremented on server insert';
  end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
delete from public.post_likes where post_id = '55555555-5555-4555-8555-555555555555' and user_id = auth.uid();
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
delete from public.comments where id = '99999999-9999-4999-8999-999999999999' and author_id = auth.uid();
reset role;
do $$ begin
  if (select like_count from public.posts where id = '55555555-5555-4555-8555-555555555555') <> 0 then
    raise exception 'like_count not decremented on session delete';
  end if;
  if (select comment_count from public.posts where id = '55555555-5555-4555-8555-555555555555') <> 0 then
    raise exception 'comment_count not decremented on session delete';
  end if;
end $$;

-- ── 보호 트리거: 권한·정책이 다시 생겨도 작성자는 구조 컬럼을 못 바꾼다 ──
grant update on public.posts to authenticated;
create policy lockdown_test_update on public.posts for update using (author_id = auth.uid());
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
do $$ begin
  update public.posts set title = '수정' where id = '55555555-5555-4555-8555-555555555555';
  if not found then raise exception 'test setup: author title update did not apply'; end if;
  begin update public.posts set board_type = 'free' where id = '55555555-5555-4555-8555-555555555555';
    raise exception 'author changed board_type';
  exception when insufficient_privilege then null; end;
  begin update public.posts set comment_count = 99 where id = '55555555-5555-4555-8555-555555555555';
    raise exception 'author changed comment_count';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
drop policy lockdown_test_update on public.posts;
revoke update on public.posts from authenticated;

-- ── 작성자 글 삭제(세션)는 그대로 — 댓글·좋아요 연쇄 삭제도 성공해야 한다 ──
set role service_role;
insert into public.comments (post_id, author_id, content) values
  ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', '남은 댓글');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
delete from public.posts where id = '55555555-5555-4555-8555-555555555555' and author_id = auth.uid();
reset role;
do $$ begin
  if exists (select 1 from public.posts where id = '55555555-5555-4555-8555-555555555555') then raise exception 'author post delete failed'; end if;
  if exists (select 1 from public.comments where post_id = '55555555-5555-4555-8555-555555555555') then raise exception 'cascade delete failed'; end if;
end $$;

-- ── service role(API)은 모두 읽는다 ──
set role service_role;
do $$ begin
  perform phone, points, marketing_note from public.profiles;
  perform submitted_documents, internal_memo from public.hospitals;
  if (select count(*) from public.doctor_documents) <> 2 then raise exception 'service role cannot read doctor_documents'; end if;
end $$;
reset role;

select 'column lockdown, allow-list, doctor document move, write-privilege revoke, definer counters, protect trigger and re-run verified' as result;
