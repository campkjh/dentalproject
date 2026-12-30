import { put } from '@vercel/blob';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// 화면에서 쓰는 공개 이미지 업로드(프로필·배너·커뮤니티·이벤트 표지 등) — 로그인한 사람만, 이미지만, 정해진 폴더에만.
import { detectFile } from '@/lib/document-policy';
// 예전 GET(폴더 목록 = 모든 blob URL 공개)·DELETE(누구나 아무 blob 삭제)는 쓰는 화면이 없고 인증도 없어서 없앴다.
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_FOLDERS = new Set([
  'images',
  'admin',
  'profile-images',
  'doctor-profiles',
  'community-posts',
  'home-banners',
  'category-icons',
  'hospital-logos',
  'event-cover',
]);
// 파일 이름의 확장자는 믿지 않는다 — 확인한 형식으로 확장자와 Content-Type 을 정한다(.html 등으로 올리는 것 방지)
const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export async function POST(request: NextRequest) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const formData = await request.formData().catch(() => null);
  const file = formData?.get('file');
  const folderValue = formData?.get('folder');
  const folder = typeof folderValue === 'string' && folderValue ? folderValue : 'images';

  if (!file || typeof file === 'string') {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }
  if (!ALLOWED_FOLDERS.has(folder)) {
    return NextResponse.json({ error: '올릴 수 없는 위치입니다.' }, { status: 400 });
  }
  const contentType = file.type.toLowerCase();
  const ext = EXTENSION_BY_TYPE[contentType];
  if (!ext) {
    return NextResponse.json({ error: '이미지 파일(jpg·png·webp·avif·gif)만 올릴 수 있습니다.' }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: '10MB 이하 이미지만 올릴 수 있습니다.' }, { status: 400 });
  }

  const actual = detectFile(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (actual !== ext && !(['heic','heif'].includes(ext) && actual && ['heic','heif'].includes(actual))) {
    return NextResponse.json({ error: '이미지 형식이 일치하지 않습니다.' }, {status:400});
  }
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const blob = await put(`${folder}/${uniqueName}`, file, {
    access: 'public',
    contentType,
  });

  return NextResponse.json({ url: blob.url, pathname: blob.pathname });
}
