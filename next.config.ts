import type { NextConfig } from "next";

// Keep local and preview builds disconnected even if an old environment file is restored.
if (process.env.VERCEL_ENV !== 'production' || process.env.NODE_ENV === 'development') {
  for (const key of [
    'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
    'NEXT_PUBLIC_TOSS_CLIENT_KEY', 'TOSS_SECRET_KEY', 'BLOB_READ_WRITE_TOKEN',
    'NAVER_MAP_CLIENT_SECRET', 'NEXT_PUBLIC_NAVER_MAP_CLIENT_ID', 'NEXT_PUBLIC_SITE_URL',
    'PORTONE_API_SECRET',
  ]) delete process.env[key];
}

const nextConfig: NextConfig = {
  // 배포본 번호 — 켜 둔 화면이 예전 배포본인지 알아내는 데 쓴다(lib/app-update.ts). 로컬에서는 빈 값이라 꺼져 있다
  env: {
    MYDOC_APP_VERSION: process.env.NEXT_DEPLOYMENT_ID || process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || '',
  },
  images: {
    // 상품 카드 사진 색 뽑기(lib/image-tone)가 /_next/image 로 작게 받아 읽는다
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
    ],
  },
};

export default nextConfig;
