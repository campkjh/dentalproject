import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from './types';
import { VIEW_COOKIE } from '@/lib/view-cookie';

export async function updateSession(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  if (process.env.VERCEL_ENV === 'preview' && !process.env.SUPABASE_SERVICE_ROLE_KEY && pathname.startsWith('/api/')) {
    const { previewResponse } = await import('../preview-api');
    return previewResponse(request) ?? NextResponse.json({error:'미리보기에서는 이용할 수 없습니다.'},{status:403});
  }
  if (pathname.startsWith('/api/posts/preview-thread-') ||
      pathname.startsWith('/api/products/preview-') ||
      (pathname === '/api/community/like' && searchParams.get('postId')?.startsWith('preview-'))) {
    const { previewResponse } = await import('../preview-api');
    const response = previewResponse(request);
    if (response) return response;
  }
  let supabaseResponse = NextResponse.next({ request });

  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    if (process.env.NODE_ENV === 'development' && request.nextUrl.pathname.startsWith('/api/')) {
      const { previewResponse } = await import('../preview-api');
      return previewResponse(request) ?? supabaseResponse;
    }
    return supabaseResponse;
  }

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh session so server components get a fresh token
  const { data: { user } } = await supabase.auth.getUser();

  // 의사 화면 계정(기기 쿠키 md-view=partner)이 고객 홈('/')을 열면 고객 화면을 거치지 않고 곧장 의사 홈으로
  if (user && request.nextUrl.pathname === '/' && request.cookies.get(VIEW_COOKIE)?.value === 'partner') {
    const url = request.nextUrl.clone();
    url.pathname = '/partner';
    url.search = '';
    const redirect = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return supabaseResponse;
}
