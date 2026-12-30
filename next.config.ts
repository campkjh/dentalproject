import type { NextConfig } from "next";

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
