import { createClient } from '@/lib/supabase/server';

export async function listHospitals() {
  const sb = await createClient();
  const { data, error } = await sb
    .from('hospitals')
    .select(
      `id, slug, name, category, location, phone, booking_methods, tags, logo_url, cover_images, rating, review_count, address, lat, lng,
       doctors (id, name, title, specialty, is_owner, profile_image),
       operating_hours (day, start_time, end_time, is_closed)`
    )
    .eq('status', 'approved')
    .order('review_count', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

export async function getHospital(idOrSlug: string) {
  const sb = await createClient();
  const isUuid = /^[0-9a-f]{8}-/.test(idOrSlug);
  const { data, error } = await sb
    .from('hospitals')
    .select(
      // hospitals.* 는 0033 이후 비공개 submitted_documents 때문에 권한 오류가 난다 — 공개 컬럼만 고른다
      `id, slug, name, category, location, phone, tags, logo_url, cover_images, introduction, holiday_notice,
       address, address_detail, map_url, rating, review_count, owner_id, status, created_at, updated_at,
       lat, lng, booking_methods, doctors (*), operating_hours (*),
       products!products_hospital_id_fkey (id, title, price, original_price, discount, image_url, rating, review_count, like_count, tags, category, sub_category)`
    )
    .eq(isUuid ? 'id' : 'slug', idOrSlug)
    .maybeSingle();

  if (error) throw error;
  return data;
}
