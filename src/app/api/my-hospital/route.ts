import { parseHospitalPaymentSettings, paymentSettingsFromRow } from '@/lib/hospital-payment-settings';
import { isBookingMethods } from '@/lib/booking-methods';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from 'next/server';
import { attachScheduleHistory, SCHEDULE_TITLE_PATTERN } from '@/lib/db/reservation-history';
import { cancelExpiredPendingReservations, completePastConfirmedReservations } from '@/lib/db/reservation-status';
import { extractProductDetailImageUrl, getVisibleProductTags, normalizeProductImageUrl } from '@/lib/images';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { geocodeAddress } from '@/lib/naver-geocode';
import { getOwnedHospital, hospitalKeys } from '@/lib/owned-hospital';

export const dynamic = 'force-dynamic';

function approvalStatusFromLegacyStatus(status?: string | null) {
  if (status === 'paused') return 'pending_create';
  if (status === 'removed') return 'rejected';
  return 'approved';
}

function normalizeProductRow(product: any) {
  if (!product) return null;
  const visibleTags = getVisibleProductTags(product.tags);
  const approvalStatus = product.approval_status ?? approvalStatusFromLegacyStatus(product.status);
  const pendingChanges = product.pending_changes
    ? {
        ...product.pending_changes,
        ...(Array.isArray(product.pending_changes.tags)
          ? { tags: getVisibleProductTags(product.pending_changes.tags) }
          : {}),
        ...(product.pending_changes.image_url
          ? { image_url: normalizeProductImageUrl(product.pending_changes.image_url) ?? product.pending_changes.image_url }
          : {}),
        ...(product.pending_changes.detail_image_url || Array.isArray(product.pending_changes.tags)
          ? {
              detail_image_url:
                normalizeProductImageUrl(product.pending_changes.detail_image_url)
                ?? extractProductDetailImageUrl(product.pending_changes.tags)
                ?? product.pending_changes.detail_image_url,
            }
          : {}),
      }
    : product.pending_changes;
  return {
    ...product,
    image_url: normalizeProductImageUrl(product.image_url) ?? null,
    detail_image_url: normalizeProductImageUrl(product.detail_image_url) ?? extractProductDetailImageUrl(product.tags) ?? null,
    tags: visibleTags,
    approval_status: approvalStatus,
    pending_changes: pendingChanges,
  };
}

// submitted_documents 는 아래 GET 에서 응답 전에 뺀다
const hospitalSelect = `
  *,
  doctors (*),
  operating_hours (*)
`;

// 상품·리뷰·예약은 이 병원의 id(와 옛 슬러그)로만 찾는다 — 이름이 같은 다른 병원 것이 섞이지 않게
async function collectHospitalIdsByName(_admin: Awaited<ReturnType<typeof createAdminClient>>, hospital: any) {
  return hospitalKeys(hospital);
}

async function fetchHospitalProducts(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  hospital: any,
  selectColumns: string
) {
  let baseResult: any = null;
  let firstErrorResult: any = null;
  let hasSuccessfulQuery = false;
  const merged = new Map<string, any>();
  const keys = await collectHospitalIdsByName(admin, hospital);
  for (const key of keys) {
    const result = await admin
      .from('products')
      .select(selectColumns)
      .eq('hospital_id', key)
      .neq('status', 'removed')
      .order('created_at', { ascending: false });

    if (result.error) {
      if (!firstErrorResult) firstErrorResult = result;
      continue;
    }

    hasSuccessfulQuery = true;
    if (!baseResult) baseResult = result;
    for (const product of (result.data ?? []) as any[]) {
      if (product?.id) merged.set(product.id, product);
    }
  }

  if (!hasSuccessfulQuery && firstErrorResult) return firstErrorResult;

  return {
    ...(baseResult ?? { error: null }),
    data: Array.from(merged.values()).sort((a, b) => (
      new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
    )),
    error: null,
  };
}

async function fetchHospitalProductsWithFallback(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  hospital: any
) {
  const selectors = [
    `id, title, location, price, original_price, discount, rating, review_count, image_url, tags, options,
       detail_image_url, image_urls, detail_image_urls, description, category, sub_category, status, approval_status, pending_changes, created_at`,
    `id, title, location, price, original_price, discount, rating, review_count, image_url, tags,
       detail_image_url, description, category, sub_category, status, approval_status, pending_changes, created_at`,
    `id, title, location, price, original_price, discount, rating, review_count, image_url, tags,
       detail_image_url, category, sub_category, status, approval_status, pending_changes, created_at`,
    'id, title, location, price, original_price, discount, rating, review_count, image_url, tags, category, sub_category, status, approval_status, pending_changes, created_at',
    'id, title, location, price, original_price, discount, rating, review_count, image_url, tags, detail_image_url, category, sub_category, status, created_at',
    'id, title, location, price, original_price, discount, rating, review_count, image_url, tags, category, sub_category, status, created_at',
  ];

  let lastResult: any = { data: [], error: null };
  for (const selector of selectors) {
    const result = await fetchHospitalProducts(admin, hospital, selector);
    lastResult = result;
    if (!result.error) return result;
  }
  return lastResult;
}

async function attachReservationRelations(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  reservations: any[],
  products: any[]
) {
  const userIds = Array.from(new Set(reservations.map((row) => row.user_id).filter(Boolean)));
  const doctorIds = Array.from(new Set(reservations.map((row) => row.doctor_id).filter(Boolean)));
  const productIds = Array.from(new Set(reservations.map((row) => row.product_id).filter(Boolean)));

  const [usersRes, doctorsRes, linkedProductsRes] = await Promise.all([
    userIds.length
      ? admin.from('profiles').select('id, name, phone, profile_image').in('id', userIds)
      : Promise.resolve({ data: [] }),
    doctorIds.length
      ? admin.from('doctors').select('id, name, title, profile_image').in('id', doctorIds)
      : Promise.resolve({ data: [] }),
    productIds.length
      ? admin.from('products').select('id, title, image_url, price').in('id', productIds)
      : Promise.resolve({ data: [] }),
  ]);

  const userById = new Map(((usersRes.data ?? []) as any[]).map((row) => [row.id, row]));
  const doctorById = new Map(((doctorsRes.data ?? []) as any[]).map((row) => [row.id, row]));
  const productById = new Map([
    ...products.map((product) => [product.id, product] as const),
    ...((linkedProductsRes.data ?? []) as any[]).map((product) => [product.id, product] as const),
  ]);
  const fallbackProduct = products.find((product) => product.image_url) ?? products[0] ?? null;

  return reservations.map((reservation) => {
    const linkedProduct = productById.get(reservation.product_id) ?? fallbackProduct;
    return {
      ...reservation,
      user: userById.get(reservation.user_id) ?? null,
      doctor: doctorById.get(reservation.doctor_id) ?? null,
      product: linkedProduct
        ? {
            id: linkedProduct.id,
            title: linkedProduct.title,
            image_url: normalizeProductImageUrl(linkedProduct.image_url) ?? null,
            price: linkedProduct.price ?? null,
          }
        : null,
    };
  });
}

async function fetchHospitalRows(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  table: string,
  hospital: any,
  selectColumns: string,
  options: {
    orderBy?: string;
    ascending?: boolean;
    limit?: number;
    notNull?: string;
    from?: [column: string, value: string];
    statuses?: string[];
  } = {}
) {
  let baseResult: any = null;
  let firstErrorResult: any = null;
  let hasSuccessfulQuery = false;
  const merged = new Map<string, any>();
  const keys = await collectHospitalIdsByName(admin, hospital);
  for (const key of keys) {
    let query = admin
      .from(table)
      .select(selectColumns)
      .eq('hospital_id', key);

    if (options.notNull) query = query.not(options.notNull, 'is', null);
    if (options.from) query = query.gte(options.from[0], options.from[1]);
    if (options.statuses) query = query.in('status', options.statuses);
    if (options.orderBy) query = query.order(options.orderBy, { ascending: options.ascending ?? false });
    if (options.limit) query = query.limit(options.limit);

    const result = await query;
    if (result.error) {
      if (!firstErrorResult) firstErrorResult = result;
      continue;
    }

    hasSuccessfulQuery = true;
    if (!baseResult) baseResult = result;
    for (const row of (result.data ?? []) as any[]) {
      if (row?.id) merged.set(row.id, row);
    }
  }

  if (!hasSuccessfulQuery && firstErrorResult) return firstErrorResult;

  return {
    ...(baseResult ?? { error: null }),
    data: Array.from(merged.values()),
    error: null,
  };
}

export async function GET() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ hospital: null });

  const admin = await createAdminClient();
  const owned = await getOwnedHospital();
  let hospital: any = null;
  if (owned.hospital) {
    const { data } = await admin.from('hospitals').select(hospitalSelect).eq('id', owned.hospital.id).maybeSingle();
    if (data) {
      // 입점 서류(사업자등록증·면허증·대표자 신분증 사본 URL)는 관리자 화면(/api/admin/hospitals)에서만 본다 —
      // 병원 대시보드 응답에는 넣지 않는다(소속 의사도 이 API 를 쓴다). 운영 DB 마다 컬럼이 달라 '*' 로 읽고 여기서 뺀다.
      const { submitted_documents: _submittedDocuments, ...rest } = data as Record<string, any>;
      void _submittedDocuments;
      hospital = rest;
    }
  }

  if (!hospital) return NextResponse.json({ hospital: null });

  // 정산 계좌는 병원 소유자에게만 반환한다. 소속 의사 및 공개 병원 조회에는 포함하지 않는다.
  let paymentSettings = null;
  if (hospital.owner_id === user.id) {
    const { data, error } = await admin.from('hospital_payment_settings').select('*').eq('hospital_id', hospital.id).maybeSingle();
    if (error) return NextResponse.json({ error: '정산 설정을 불러오지 못했습니다.' }, { status: 500 });
    paymentSettings = paymentSettingsFromRow(data);
  }

  // Reviews + recent reservations
  await cancelExpiredPendingReservations(admin, { hospitalId: hospital.id });
  await completePastConfirmedReservations(admin, { hospitalId: hospital.id });

  const [productsRes, reviewsRes, reservationsRes, upcomingRes] = await Promise.all([
    fetchHospitalProductsWithFallback(admin, hospital),
    fetchHospitalRows(
      admin,
      'reviews',
      hospital,
        `id, author_id, rating, content, treatment_name, treatment_date, total_cost,
         before_image, after_image, created_at, hidden,
	         author:profiles!reviews_author_id_fkey (name, profile_image),
	         doctor:doctors (name, profile_image)`,
      { orderBy: 'created_at', ascending: false, limit: 50 }
    ),
    fetchHospitalRows(
      admin,
      'reservations',
      hospital,
        `id, user_id, hospital_id, product_id, doctor_id, status, visit_at, reservation_at,
         cancel_at, cancel_reason, amount, customer_name, customer_phone, payment_type,
         payment_method, payment_status, memo, created_at, updated_at`,
      { orderBy: 'reservation_at', ascending: false, limit: 100 }
    ),
    // 오래전에 받은 예약도 방문일이 남았으면 달력에 보여야 한다(위 100건은 예약한 순서라 밀려날 수 있다)
    fetchHospitalRows(
      admin,
      'reservations',
      hospital,
        `id, user_id, hospital_id, product_id, doctor_id, status, visit_at, reservation_at,
         cancel_at, cancel_reason, amount, customer_name, customer_phone, payment_type,
         payment_method, payment_status, memo, created_at, updated_at`,
      {
        orderBy: 'visit_at',
        ascending: true,
        limit: 100,
        from: ['visit_at', new Date().toISOString()],
        statuses: ['pending', 'confirmed'],
      }
    ),
  ]);

  let products: any[] = (productsRes.data ?? []).map(normalizeProductRow).filter(Boolean);
  if (reservationsRes.error) {
    const fallbackReservations = await fetchHospitalRows(
      admin,
      'reservations',
      hospital,
      `id, user_id, hospital_id, product_id, doctor_id, status, visit_at, reservation_at,
       cancel_at, cancel_reason, amount, customer_name, customer_phone, payment_type,
       payment_method, payment_status, created_at`,
      { orderBy: 'reservation_at', ascending: false, limit: 100 }
    );
    reservationsRes.data = fallbackReservations.data;
    reservationsRes.error = fallbackReservations.error;
  }

  if (upcomingRes.data?.length) {
    const byId = new Map([...(reservationsRes.data ?? []), ...upcomingRes.data].map((row: any) => [row.id, row]));
    reservationsRes.data = Array.from(byId.values());
  }

  const reservationCountByProduct = new Map<string, number>();
  for (const row of reservationsRes.data ?? []) {
    if (!row.product_id) continue;
    reservationCountByProduct.set(row.product_id, (reservationCountByProduct.get(row.product_id) ?? 0) + 1);
  }
  products = products.map((product) => ({
    ...product,
    reservation_count: reservationCountByProduct.get(product.id) ?? 0,
  }));

  const reservationRows = await attachReservationRelations(admin, reservationsRes.data ?? [], products);

  const reservationLinks = reservationRows.flatMap((reservation: any) => [
    `/reservations/${reservation.id}`,
    `/partner/reservations/${reservation.id}`,
  ]);
  // 링크가 많으면 조회 주소가 너무 길어지므로 예약 100건(링크 200개)씩 나눠 찾는다
  const linkChunks = Array.from({ length: Math.ceil(reservationLinks.length / 200) }, (_, i) => reservationLinks.slice(i * 200, (i + 1) * 200));
  const scheduleNotifications = (await Promise.all(linkChunks.map((links) => admin
    .from('notifications')
    .select('id, title, content, link, created_at')
    .in('link', links)
    .like('title', SCHEDULE_TITLE_PATTERN)
    .order('created_at', { ascending: false })
    .limit(300)
  ))).flatMap((result) => result.data ?? []);
  const reservationsWithHistory = attachScheduleHistory(reservationRows, scheduleNotifications);

  return NextResponse.json({
    hospital: { ...hospital, products, paymentSettings },
    reviews: reviewsRes.data ?? [],
    reservations: reservationsWithHistory,
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json();

  // 1) 유저 인증 + 소유 병원 확인 — 심사 중(pending) 병원은 공개 권한으로 안 보이므로 서버 권한으로 찾는다
  const { hospital, error: ownedError } = await getOwnedHospital({ ownerOnly: true });
  if (ownedError) return ownedError;

  if ('bookingMethods' in body && !isBookingMethods(body.bookingMethods)) {
    return NextResponse.json({ error: '예약방식을 한 개 이상 선택해 주세요.' }, { status: 400 });
  }

  if ('paymentSettings' in body || 'bookingMethods' in body) {
    const settings = parseHospitalPaymentSettings(body.paymentSettings);
    if (!settings || !isBookingMethods(body.bookingMethods)
      || body.bookingMethods.includes('앱결제') !== settings.appPaymentRequested) {
      return NextResponse.json({ error: '앱결제 신청 여부와 정산 계좌정보를 확인해 주세요.' }, { status: 400 });
    }
    const admin = await createAdminClient();
    const { error } = await admin.rpc('save_hospital_payment_settings', {
      p_hospital_id: hospital.id, p_methods: body.bookingMethods, p_settings: settings,
    });
    if (error) return NextResponse.json({ error: '예약방식과 정산 계좌 저장에 실패했습니다.' }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  // 3) admin client로 업데이트 (RLS 우회 — 소유 확인은 위에서 완료)
  const patch: Record<string, any> = {};
  if (typeof body.name === 'string') patch.name = body.name;
  if (typeof body.phone === 'string') patch.phone = body.phone;
  if (typeof body.address === 'string') patch.address = body.address;
  if (typeof body.addressDetail === 'string') patch.address_detail = body.addressDetail;
  if (typeof body.introduction === 'string') patch.introduction = body.introduction;
  if (typeof body.holidayNotice === 'string') patch.holiday_notice = body.holidayNotice;
  if (typeof body.imageUrl === 'string') patch.logo_url = body.imageUrl;
  if (Array.isArray(body.tags)) patch.tags = body.tags;
  if (Array.isArray(body.coverImages)) patch.cover_images = body.coverImages;

  // 좌표: 수동 입력 우선, 없으면 주소가 들어올 때 자동 geocoding
  if (typeof body.lat === 'number' && typeof body.lng === 'number') {
    patch.lat = body.lat;
    patch.lng = body.lng;
  } else if (typeof patch.address === 'string' && patch.address.trim()) {
    const coords = await geocodeAddress(patch.address);
    if (coords) {
      patch.lat = coords.lat;
      patch.lng = coords.lng;
    }
  }

  if (Object.keys(patch).length === 0) return NextResponse.json({ ok: true });

  const admin = await createAdminClient();
  const { error } = await admin.from('hospitals').update(patch).eq('id', hospital.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
