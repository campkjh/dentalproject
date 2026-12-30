import { writeNotifications } from '@/lib/push/delivery';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { reviewInput } from '@/lib/review-input';
import { isReviewableReservation } from '@/lib/review-eligible';
import { identityRequiredResponse } from '@/lib/identity';

export const dynamic = 'force-dynamic';

async function resolveHospitalId(sb: any, hospitalIdOrSlug: string | null) {
  if (!hospitalIdOrSlug) return null;
  if (/^[0-9a-f]{8}-/.test(hospitalIdOrSlug)) return hospitalIdOrSlug;
  const { data } = await sb.from('hospitals').select('id').eq('slug', hospitalIdOrSlug).maybeSingle();
  return data?.id ?? null;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = reviewInput.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || '리뷰 내용을 확인해주세요.' }, { status: 400 });
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  const blocked = await identityRequiredResponse(user.id, '후기를 쓸');
  if (blocked) return blocked;

  const hospitalId = await resolveHospitalId(sb, body.hospitalId ?? null);
  const productId = body.productId && /^[0-9a-f]{8}-/.test(body.productId) ? body.productId : null;
  const reservationId = body.reservationId && /^[0-9a-f]{8}-/.test(body.reservationId) ? body.reservationId : null;
  const doctorId = body.doctorId && /^[0-9a-f]{8}-/.test(body.doctorId) ? body.doctorId : null;
  const treatmentDate = parsed.data.treatmentDate || null;
  let treatmentName = typeof body.treatmentName === 'string' ? body.treatmentName : null;
  if (productId) {
    const { data: product } = await sb.from('products').select('hospital_id, title').eq('id', productId).maybeSingle();
    if (!product || product.hospital_id !== hospitalId) return NextResponse.json({ error: '병원과 시술 정보가 일치하지 않습니다.' }, { status: 400 });
    treatmentName = product.title;
  }
  if (doctorId) {
    const { data: doctor } = await sb.from('doctors').select('hospital_id').eq('id', doctorId).maybeSingle();
    if (!doctor || doctor.hospital_id !== hospitalId) return NextResponse.json({ error: '해당 병원의 의사를 선택해주세요.' }, { status: 400 });
  }

  if (!reservationId) return NextResponse.json({ error: '결제한 예약에서 후기를 작성해주세요.' }, { status: 403 });
  if (reservationId) {
    const { data: reservation } = await sb
      .from('reservations')
      .select('id, user_id, status, hospital_id, product_id, payment_status, visit_at')
      .eq('id', reservationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!reservation) {
      return NextResponse.json({ error: '예약 정보를 찾을 수 없습니다.' }, { status: 404 });
    }
    if (reservation.hospital_id !== hospitalId || reservation.product_id !== productId) return NextResponse.json({ error: '예약의 병원과 시술 정보가 일치하지 않습니다.' }, { status: 400 });
    if (!isReviewableReservation(reservation)) {
      return NextResponse.json({ error: '결제하고 방문까지 마친 예약만 후기를 작성할 수 있습니다.' }, { status: 400 });
    }
    const { data: duplicateByReservation } = await sb
      .from('reviews')
      .select('id')
      .eq('reservation_id', reservationId)
      .maybeSingle();
    if (duplicateByReservation) {
      return NextResponse.json({ error: '이미 작성된 후기입니다.' }, { status: 409 });
    }
  }

  if (productId || hospitalId) {
    let duplicateQuery = sb
      .from('reviews')
      .select('id')
      .eq('author_id', user.id)
      .limit(1);
    duplicateQuery = productId
      ? duplicateQuery.eq('product_id', productId)
      : duplicateQuery.eq('hospital_id', hospitalId);
    if (treatmentDate) duplicateQuery = duplicateQuery.eq('treatment_date', treatmentDate);
    const { data: duplicate } = await duplicateQuery.maybeSingle();
    if (duplicate) {
      return NextResponse.json({ error: '이미 작성된 후기입니다.' }, { status: 409 });
    }
  }

  const admin = await createAdminClient();
  const { data, error } = await admin.rpc('create_review_with_points', {
    p_author_id: user.id,
    p_review: {
      reservation_id: reservationId,
      hospital_id: hospitalId,
      product_id: productId,
      doctor_id: doctorId,
      rating: parsed.data.rating,
      content: parsed.data.content,
      treatment_name: treatmentName,
      treatment_date: treatmentDate,
      total_cost: parsed.data.totalCost,
      before_image: parsed.data.beforeImage || null,
      after_image: parsed.data.afterImage || null,
    },
  });
  if (error || !data?.id) {
    if (error?.code === '23505') return NextResponse.json({ error: '이미 작성된 후기입니다.' }, { status: 409 });
    console.error('Review and point transaction failed:', error?.code ?? 'missing_result');
    return NextResponse.json({ error: '리뷰 등록과 포인트 적립을 완료하지 못했어요. 잠시 후 다시 시도해주세요.' }, { status: 500 });
  }
  const { data: profile } = await sb.from('profiles').select('name').eq('id', user.id).maybeSingle();

  // Notifications are best effort after the review + reward commit succeeded.
  try {
    // Notify reviewer
    await writeNotifications({
      user_id: user.id,
      type: 'info',
      title: '후기 작성 포인트 적립',
      content: '소중한 후기 감사합니다! 500P가 적립되었어요.',
      link: '/mypage/points',
    });

    // Notify hospital owner of new review
    if (hospitalId) {
      const { data: hospitalRow } = await sb
        .from('hospitals')
        .select('owner_id, name')
        .eq('id', hospitalId)
        .maybeSingle();
      if (hospitalRow?.owner_id) {
        await writeNotifications({
          user_id: hospitalRow.owner_id,
          type: 'important',
          title: '새 후기가 등록되었습니다',
          content: `${profile?.name ?? '회원'}님이 ${hospitalRow.name}에 후기를 남겼습니다.`,
          link: `/hospital/manage`,
        });
      }
    }

  } catch { console.error('Review saved, but notification delivery failed'); }

  return NextResponse.json(data);
}
