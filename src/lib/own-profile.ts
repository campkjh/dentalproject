/**
 * 본인에게만 돌려주는 profiles 컬럼(전화번호·성별·생년·포인트 등 비공개 컬럼 포함).
 * 0033 이후 비공개 컬럼은 anon/authenticated 가 테이블에서 직접 읽을 수 없으므로,
 * 서버에서는 auth.getUser() 로 확인한 본인 id 로만 service role(createAdminClient)에서 이 컬럼을 읽는다.
 * 다른 사람의 프로필을 읽을 때는 쓰지 않는다.
 */
export const OWN_PROFILE_COLUMNS =
  'id, name, phone, login_type, gender, birth_year, country, profile_image, points, is_doctor, is_admin, doctor_id, created_at, updated_at';
