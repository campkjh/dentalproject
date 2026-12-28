import { NextResponse, type NextRequest } from 'next/server';
import { isProfileImageUrl } from '@/lib/blob-url';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const patch: Record<string, unknown> = {};
  if (typeof body.name === 'string') patch.name = body.name;
  if (typeof body.phone === 'string') patch.phone = body.phone;
  if (typeof body.gender === 'string') patch.gender = body.gender;
  if (typeof body.birthYear === 'string') patch.birth_year = body.birthYear;
  if (typeof body.country === 'string') patch.country = body.country;
  if (typeof body.profileImage === 'string') {
    // 다른 회원 화면에도 뜨는 사진이라 올린 파일만 받는다(올리는 동안의 blob: 미리보기 주소도 저장하지 않는다)
    if (!isProfileImageUrl(body.profileImage)) return NextResponse.json({ error: '프로필 사진을 다시 올려 주세요.' }, { status: 400 });
    patch.profile_image = body.profileImage;
  }

  const { error } = await sb.from('profiles').update(patch).eq('id', user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
