// 이 사이트의 Vercel Blob 저장소. 토큰(vercel_blob_rw_<저장소>_…)이 있으면 그 저장소를, 없으면 운영 저장소를 쓴다.
const PRODUCTION_STORE = '4ipmgcqyzk6ysqa7';

/** 회원 프로필 사진으로 저장할 수 있는 값 — 기본 그림이거나 프로필로 올린 사진(DB 트리거 protect_profile_image 와 같은 규칙) */
export function isProfileImageUrl(value: string) {
  return value === '' || /^\/profile-avatars\/[\w-]+\.png$/.test(value) || isOwnBlobUrl(value, ['profile-images', 'images']);
}

/**
 * 우리 저장소에 올라간 파일 주소인지. folders 를 주면 그 폴더에 있는 것만.
 * 병원장·관리자가 눌러 여는 서류나 다른 회원 화면에 뜨는 사진에 바깥 사이트 주소가 들어가지 못하게 한다.
 */
export function isOwnBlobUrl(value: unknown, folders?: readonly string[]): value is string {
  if (typeof value !== 'string' || /[\s\\]/.test(value)) return false;
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  const store = (process.env.BLOB_READ_WRITE_TOKEN?.split('_')[3] || PRODUCTION_STORE).toLowerCase();
  return url.origin === `https://${store}.public.blob.vercel-storage.com`
    && !url.username && !url.password
    && (!folders || folders.includes(url.pathname.split('/')[1]));
}
