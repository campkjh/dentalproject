import { getBookingMethods } from '@/lib/booking-methods';
import type { Hospital, Product, Doctor, Review, OperatingHour } from '@/types';
import { categoryLabel, categoryName, specialtyLabel, toCategoryCode } from '@/lib/category-code';
import {
  extractProductDetailImageUrl,
  getVisibleProductTags,
  normalizeProductImageUrl,
  resolveHospitalImageUrl,
  resolveProductImageUrl,
} from '@/lib/images';

/* eslint-disable @typescript-eslint/no-explicit-any */

export function normalizeOptionalImage(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return undefined;
}

export function normalizeHospital(row: any): Hospital {
  return {
    id: row.slug ?? row.id,
    bookingMethods: getBookingMethods(row.booking_methods),
    name: row.name,
    category: categoryLabel(row.category),
    location: row.location ?? '',
    phone: row.phone ?? '',
    tags: row.tags ?? [],
    logoUrl: resolveHospitalImageUrl(row),
    coverImages: ((row.cover_images ?? []) as Array<string | null | undefined>)
      .map(normalizeProductImageUrl)
      .filter((url): url is string => Boolean(url)),
    introduction: row.introduction ?? undefined,
    operatingHours: (row.operating_hours ?? [])
      .filter((o: any) => ['일', '월', '화', '수', '목', '금', '토'].includes(o.day))
      .map((o: any): OperatingHour => ({
        day: o.day,
        startTime: o.start_time ?? undefined,
        endTime: o.end_time ?? undefined,
        isClosed: o.is_closed ?? false,
      })),
    holidayNotice: row.holiday_notice ?? undefined,
    address: row.address ?? '',
    addressDetail: row.address_detail ?? undefined,
    mapUrl: row.map_url ?? undefined,
    lat: typeof row.lat === 'number' ? row.lat : undefined,
    lng: typeof row.lng === 'number' ? row.lng : undefined,
    doctors: (row.doctors ?? []).map((d: any): Doctor => ({
      id: d.id,
      name: d.name,
      title: d.title ?? '',
      specialty: specialtyLabel(d.specialty),
      hospitalName: row.name,
      hospitalId: row.slug ?? row.id,
      profileImage: d.profile_image ?? undefined,
      isOwner: d.is_owner ?? false,
      bio: d.bio ?? undefined,
      careers: d.careers ?? [],
      // 자격증 '이름'만 공개 화면에 보인다 — 예전 신청이 넣어 둔 서류 이미지 URL(0033 이 서버 전용 표로 옮김)은 걸러낸다
      certifications: ((d.certifications ?? []) as unknown[]).filter(
        (cert): cert is string => typeof cert === 'string' && !/^\s*https?:\/\//i.test(cert)
      ),
    })),
    rating: Number(row.rating ?? 0),
    reviewCount: row.review_count ?? 0,
  };
}

export function normalizeProduct(row: any): Product {
  return {
    id: row.id,
    title: row.title,
    bookingMethods: getBookingMethods(row.hospitals?.booking_methods),
    hospitalName: row.hospitals?.name ?? row.hospital_name ?? '',
    hospitalId: row.hospitals?.id ?? row.hospital_id ?? '',
    location: row.location ?? row.hospitals?.location ?? '',
    price: row.price,
    originalPrice: row.original_price ?? undefined,
    discount: row.discount ?? undefined,
    rating: Number(row.rating ?? 0),
    reviewCount: row.review_count ?? 0,
    likeCount: row.like_count ?? 0,
    imageUrl: resolveProductImageUrl(row.image_url, row.id),
    detailImageUrl: normalizeProductImageUrl(row.detail_image_url) ?? extractProductDetailImageUrl(row.tags),
    imageUrls: imageList(row.image_urls),
    detailImageUrls: imageList(row.detail_image_urls),
    description: typeof row.description === 'string' ? row.description : undefined,
    tags: getVisibleProductTags(row.tags),
    category: toCategoryCode(row.category) ?? row.category ?? '',
    subCategory: specialtyLabel(row.sub_category),
    options: Array.isArray(row.options) ? row.options : row.product_options
      ? row.product_options
          .sort((a: any, b: any) => a.sort_order - b.sort_order)
          .map((o: any) => ({ id: o.id, name: o.name, price: o.price }))
      : undefined,
  };
}

function imageList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.map((v) => (typeof v === 'string' ? normalizeProductImageUrl(v) : null)).filter((v): v is string => Boolean(v));
  return list.length ? list : undefined;
}

export function normalizeReview(row: any): Review {
  return {
    id: row.id,
    authorName: row.author?.name ?? '익명',
    authorId: row.author_id,
    createdAt: row.created_at,
    date: row.created_at
      ? new Date(row.created_at).toLocaleDateString('ko-KR', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })
      : '',
    rating: Number(row.rating ?? 0),
    content: row.content,
    beforeImage: normalizeOptionalImage(row.before_image),
    afterImage: normalizeOptionalImage(row.after_image),
    treatmentName: row.treatment_name ?? '',
    totalCost: row.total_cost ?? 0,
    treatmentDate: row.treatment_date ?? '',
    productId: row.product_id ?? undefined,
    hospitalId: row.hospital_id ?? undefined,
    doctorId: row.doctor_id ?? undefined,
    doctorName: row.doctor?.name ?? undefined,
  };
}

export function normalizeCategory(row: any) {
  return {
    id: toCategoryCode(row.id) ?? row.id,
    name: categoryName(row.name, row.id),
    icon: row.icon ?? '',
    popular: row.popular ?? false,
  };
}
