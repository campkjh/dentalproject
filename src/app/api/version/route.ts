import { NextResponse } from 'next/server';
import { APP_VERSION } from '@/lib/app-update';

// 지금 배포된 버전 번호. 빌드할 때 한 번 만들어 두고 그대로 내려준다(AppUpdater 가 켜 둔 화면의 버전과 견준다).
export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json({ version: APP_VERSION });
}
