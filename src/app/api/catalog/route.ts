/* eslint-disable @typescript-eslint/no-explicit-any */
import { publicListing, publicFeed } from '@/lib/showcase';
import { REVIEW_START } from '@/lib/review-window';
import { NextResponse } from 'next/server';
import { withAuthorNames } from '@/lib/author-names';
import { loadCommunityPosts } from '@/lib/community-posts';
import { getCommunityViewer } from '@/lib/community-viewer';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import {
  normalizeHospital,
  normalizeProduct,
  normalizeReview,
  normalizeCategory,
} from '@/lib/api/normalize';

export const dynamic = 'force-dynamic';

function isMissingProductColumn(error: { message?: string; details?: string | null; hint?: string | null } | null, column: string) {
  const text = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`.toLowerCase();
  return text.includes(column.toLowerCase());
}

export async function GET() {
  const sb = await createClient();
  const admin = await createAdminClient();

  // Essential data only — posts/comments/announcements load on their own pages
  const [hospitalsRes, productsRes, categoriesRes, reviewsRes, posts, announcementsRes] = await Promise.all([
    sb
      .from('hospitals')
      .select(
        `id, slug, name, category, location, phone, tags, logo_url, cover_images,
         introduction, holiday_notice, booking_methods, address, address_detail, rating, review_count,
         doctors (id, name, title, specialty, profile_image, is_owner, bio, careers),
         operating_hours (day, start_time, end_time, is_closed)`
      )
      .eq('status', 'approved')
      .eq('doctors.member_status', 'active') // 병원장이 수락한 의사만
      .eq('doctors.is_active', true),
    sb
      .from('products')
      .select(
        `id, title, location, price, original_price, discount, rating, review_count, like_count,
         image_url, detail_image_url, image_urls, detail_image_urls, description, options, tags, category, sub_category, hospital_id, created_at,
         hospitals (id, name, location, booking_methods)`
      )
      .eq('status', 'active')
      .eq('approval_status', 'approved')
      .order('created_at', { ascending: false }),
    sb.from('categories').select('*').order('sort_order'),
    sb
      .from('reviews')
      .select(
        `id, author_id, hospital_id, doctor_id, product_id, rating, content, treatment_name, total_cost, treatment_date, before_image, after_image, created_at,
         doctor:doctors (name, title), hospital:hospitals!inner (status)`
      )
      .gte('created_at', REVIEW_START).eq('hidden', false)
      .eq('hospital.status', 'approved') // 승인된 병원의 후기만
      .order('created_at', { ascending: false })
      .limit(50),
    // 의사 전용 게시판은 공용 카탈로그에 싣지 않는다
    getCommunityViewer(sb).then((viewer) => loadCommunityPosts(admin, viewer, { board: 'question', limit: 50 })).catch(() => []),
    sb.from('announcements').select('id, title, content, published_at').order('published_at', { ascending: false }).limit(10),
  ]);

  if (hospitalsRes.error) return NextResponse.json({ error: hospitalsRes.error.message }, { status: 500 });
  let productsData = productsRes.data as any[] | null;
  let productsError = productsRes.error;

  // 여러 장 이미지 칸(0024) 마이그레이션 전이면 그 칸만 빼고 다시
  if (productsError && (isMissingProductColumn(productsError, 'image_urls') || isMissingProductColumn(productsError, 'detail_image_urls'))) {
    const fallback = await sb
      .from('products')
      .select(
        `id, title, location, price, original_price, discount, rating, review_count, like_count,
         image_url, detail_image_url, description, tags, category, sub_category, hospital_id, created_at,
         hospitals (id, name, location, booking_methods)`
      )
      .eq('status', 'active')
      .eq('approval_status', 'approved')
      .order('created_at', { ascending: false });
    productsData = fallback.data;
    productsError = fallback.error;
  }

  if (productsError && isMissingProductColumn(productsError, 'approval_status')) {
    const fallback = await sb
      .from('products')
      .select(
        `id, title, location, price, original_price, discount, rating, review_count, like_count,
         image_url, detail_image_url, tags, category, sub_category, hospital_id,
         hospitals (id, name, location, booking_methods)`
      )
      .eq('status', 'active');
    productsData = fallback.data;
    productsError = fallback.error;
  }

  if (productsError && isMissingProductColumn(productsError, 'detail_image_url')) {
    const fallback = await sb
      .from('products')
      .select(
        `id, title, location, price, original_price, discount, rating, review_count, like_count,
         image_url, tags, category, sub_category, hospital_id,
         hospitals (id, name, location, booking_methods)`
      )
      .eq('status', 'active');
    productsData = fallback.data;
    productsError = fallback.error;
  }

  if (productsError) return NextResponse.json({ error: productsError.message }, { status: 500 });
  if (categoriesRes.error) return NextResponse.json({ error: categoriesRes.error.message }, { status: 500 });
  if (reviewsRes.error) return NextResponse.json({ error: reviewsRes.error.message }, { status: 500 });

  const hospitalsRaw = (hospitalsRes.data ?? []) as any[];
  const productsRaw = (productsData ?? []) as any[];
  const reviewsRaw = await withAuthorNames(admin, (reviewsRes.data ?? []) as any[]);

  const hospitals = hospitalsRaw.map(normalizeHospital);

  // Patch product hospital_id to use hospital slug (for legacy compat with mock-data id like 'h1')
  const hospitalIdToSlug = new Map<string, string>();
  for (const h of hospitalsRaw) {
    hospitalIdToSlug.set(h.id, h.slug ?? h.id);
  }
  const products = productsRaw.map((p) => {
    const slug = hospitalIdToSlug.get(p.hospital_id) ?? p.hospital_id;
    return normalizeProduct({
      ...p,
      hospital_id: slug,
      hospitals: p.hospitals ? { ...p.hospitals, id: slug } : null,
    });
  });

  const reviews = reviewsRaw.map((r) =>
    normalizeReview({
      ...r,
      hospital_id: r.hospital_id ? hospitalIdToSlug.get(r.hospital_id) ?? r.hospital_id : null,
    })
  );

  const categories = (categoriesRes.data ?? []).map(normalizeCategory);

  const announcements = (announcementsRes.data as any[] | null ?? []).map((a) => ({
    id: a.id,
    title: a.title,
    date: a.published_at ? new Date(a.published_at).toLocaleDateString('ko-KR').replaceAll('. ', '.') : '',
    content: a.content ?? '',
  }));

  return NextResponse.json(
    { ...publicListing(hospitals, products, reviews), categories, posts: publicFeed(posts, 50), comments: [], announcements },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    }
  );
}
