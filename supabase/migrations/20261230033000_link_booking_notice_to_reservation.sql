-- 병원이 받는 '새 예약이 들어왔습니다' 알림을 누르면 그 예약이 바로 열리게 한다.
-- 예전에는 모든 알림이 같은 주소(예약 달력)라서, 오늘이 아닌 예약이면 빈 날짜가 열렸다.
-- 지금 쓰는 함수에서 알림 주소만 바꾼다. 두 번 실행해도 안전하고, 예상과 다르면 아무것도 바꾸지 않고 멈춘다.
begin;
set local lock_timeout = '5s';
do $$
declare
  fn constant regprocedure := 'public.customer_booking_effects()'::regprocedure;
  old_link constant text := $q$'/hospital/appointments'$q$;
  new_link constant text := $q$'/partner/reservations/' || new.id$q$;
  body text := pg_get_functiondef(fn);
begin
  if position(new_link in body) = 0 then
    if (length(body) - length(replace(body, old_link, ''))) <> length(old_link) then
      raise exception '알림 주소를 찾지 못해 바꾸지 않았습니다';
    end if;
    execute replace(body, old_link, new_link);
  end if;

  body := pg_get_functiondef(fn);
  if position(new_link in body) = 0 or position(old_link in body) > 0 then
    raise exception '알림 주소가 바뀌지 않았습니다';
  end if;
end $$;
commit;
