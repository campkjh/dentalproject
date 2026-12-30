import { retired } from '@/lib/showcase';
import { after } from 'next/server';
import { flushNativePush } from '@/lib/push/delivery';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from 'next/server';
import { broadcastReservationChange } from '@/lib/realtime/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { identityRequiredResponse } from '@/lib/identity';
import { isHospitalVisitAvailable, parseHospitalSchedule } from '@/lib/hospital-schedule';
import { hideOwnReservations, reservationHideInput } from '@/lib/db/reservation-hide';

export const dynamic = 'force-dynamic';

function parseVisitAt(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

async function resolveHospitalId(sb: any, hospitalIdOrSlug: string) {
  if (/^[0-9a-f]{8}-/.test(hospitalIdOrSlug)) return hospitalIdOrSlug;
  const { data } = await sb.from('hospitals').select('id').eq('slug', hospitalIdOrSlug).maybeSingle();
  return data?.id ?? null;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if ([body?.productId, body?.hospitalId].some(id => typeof id === 'string' && id.startsWith('preview-'))) {
    return NextResponse.json({ error: '예시 상품은 예약할 수 없습니다.' }, { status: 400 });
  }
  if (!body || typeof body.hospitalId !== 'string' || !Number.isSafeInteger(body.amount) || body.amount < 0 || !Number.isSafeInteger(body.pointsUsed ?? 0)) return NextResponse.json({ error: '예약 금액을 확인해주세요.' }, { status: 400 });
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  // 본인인증(만 19세 이상)을 마치지 않은 고객은 예약할 수 없다 — 화면을 우회한 호출도 막는다
  const blocked = await identityRequiredResponse(user.id, '예약할');
  if (blocked) return blocked;

  const hospitalId = await resolveHospitalId(sb, body.hospitalId);
  if (!hospitalId) return NextResponse.json({ error: '병원을 찾을 수 없습니다.' }, { status: 404 });

  const productId = body.productId && /^[0-9a-f]{8}-/.test(body.productId) ? body.productId : null;
  if (productId && retired.has(productId.toLowerCase())) return NextResponse.json({error:'판매가 중지된 상품입니다.'},{status:409});
  const doctorId = body.doctorId && /^[0-9a-f]{8}-/.test(body.doctorId) ? body.doctorId : null;
  const visitAt = parseVisitAt(body.visitAt);
  if (!visitAt) {
    return NextResponse.json({ error: '예약 시간을 선택해주세요.' }, { status: 400 });
  }
  if (visitAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: '이미 지난 예약 시간입니다.' }, { status: 400 });
  }

  const admin = await createAdminClient();
  const { data: hours, error: hoursError } = await admin.from('operating_hours').select('day, start_time, end_time, is_closed').eq('hospital_id', hospitalId);
  if (hoursError) return NextResponse.json({ error: '병원 운영시간을 확인하지 못했습니다.' }, { status: 500 });
  if (!isHospitalVisitAvailable(visitAt, parseHospitalSchedule(hours ?? []))) return NextResponse.json({ error: '예약할 수 없는 시간입니다. 병원 운영시간 내 30분 단위로 다시 선택해주세요.' }, { status: 400 });

  const { data, error } = await admin.rpc('create_customer_booking', {
    p_user_id: user.id,
    p_booking: { hospital_id: hospitalId, product_id: productId, doctor_id: doctorId, visit_at: visitAt.toISOString(),
      amount: body.amount, customer_name: body.customerName ?? '', customer_phone: body.customerPhone ?? '',
      payment_type: body.paymentType ?? null, payment_method: body.paymentMethod ?? null,
      points_used: body.pointsUsed ?? 0, coupon_id: body.couponId ?? null, option_id: body.optionId ?? null },
  });
  if (error || !data?.id) return NextResponse.json({ error: error?.code === '22023' ? error.message : '예약 저장을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.' }, { status: 400 });
  after(async () => { await flushNativePush().catch(() => {}); });

  await broadcastReservationChange({
    event: 'INSERT',
    reservationId: data.id,
    hospitalId,
    userId: user.id,
  });

  return NextResponse.json(data);
}

/** 예약내역에서 지우기 — 목록에서 감추기만 하고 예약·결제 기록은 남긴다 */
export async function DELETE(req: NextRequest) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  const input = reservationHideInput.safeParse(await req.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: '삭제할 예약을 확인해주세요.' }, { status: 400 });
  const { data, error } = await hideOwnReservations(await createAdminClient(), user.id, input.data.ids);
  if (error) {
    console.error('[reservations] 예약내역 삭제 실패', { code: error.code });
    return NextResponse.json({ error: '예약내역을 삭제하지 못했어요.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, hiddenIds: (data ?? []).map((row: { id: string }) => row.id) }, { headers: { 'Cache-Control': 'no-store' } });
}
