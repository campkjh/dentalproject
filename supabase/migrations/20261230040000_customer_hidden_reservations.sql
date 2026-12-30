-- 고객이 예약내역에서 지난 예약을 지운 시각을 적는 칸.
-- 예약과 결제 기록은 지우지 않는다. 병원·관리자 화면과 고객의 결제·환불 내역에는 그대로 남는다.
-- 이 칸은 서버만 읽고 쓴다(고객 공개 키에는 권한을 주지 않는다). 두 번 실행해도 안전하다.
begin;
set local lock_timeout = '5s';
alter table public.reservations add column if not exists customer_hidden_at timestamptz;
comment on column public.reservations.customer_hidden_at is '고객이 예약내역에서 지운 시각(기록은 보존)';
notify pgrst, 'reload schema';
commit;
