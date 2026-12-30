import { writeNotifications } from '@/lib/push/delivery';
import { NextResponse, type NextRequest } from 'next/server';
import {
  buildScheduleChangeContent,
  formatScheduleDate,
  getScheduleHistoryForReservation,
} from '@/lib/db/reservation-history';
import { cancelExpiredPendingReservations, completePastConfirmedReservations } from '@/lib/db/reservation-status';
import { normalizeProductImageUrl } from '@/lib/images';
import { broadcastReservationChange } from '@/lib/realtime/server';
import { verifiedSession, auditEvent, denial } from '@/lib/admin-security';
import { createAdminClient, createClient } from '@/lib/supabase/server';
// 병원 대표 또는 병원장이 수락한 소속 의사만 — 가입 신청(pending)만 한 계정은 고객 연락처를 볼 수 없다
import { canManageHospital } from '@/lib/owned-hospital';
import { cancelTossPayment, fetchTossPayment, isApproved, isPaymentFor } from '@/lib/toss-server';
import { TOSS_DEPOSIT_GUIDE, cancelledMessage } from '@/lib/refund-guide';
import { PARTIAL_REASON, isRefundLimit, notifyRefundBlocked, notifyRefundDone } from '@/lib/refund-retry';
import { matchValue, settleApprovedPayment } from '@/lib/payment-settle';
import { unpaidBlockReason } from '@/lib/payment-state';
import { customerCancelBlockReason } from '@/lib/reservation-cancel';
import { isHospitalVisitAvailable, parseHospitalSchedule } from '@/lib/hospital-schedule';

export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set(['pending', 'confirmed', 'completed', 'cancelled']);

type ReservationProduct = {
  id: string;
  title: string | null;
  image_url: string | null;
  price: number | null;
};

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-/i.test(value);
}

function hasField(body: Record<string, unknown>, field: string) {
  return Object.prototype.hasOwnProperty.call(body, field);
}

function isMissingReservationColumn(error: { message?: string; details?: string | null; hint?: string | null } | null, column: string) {
  if (!error) return false;
  const text = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`.toLowerCase();
  return text.includes(`'${column.toLowerCase()}' column`) || text.includes(`reservations.${column.toLowerCase()}`);
}

function parseDateField(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

async function updateReservationWithSchemaFallback(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  id: string,
  patch: Record<string, unknown>,
  /** 읽었을 때와 상태가 같을 때만 바꾼다 — 그 사이 결제·취소가 끝난 예약을 덮어쓰지 않게 */
  expected?: { status: string | null; payment_status: string | null }
) {
  const nextPatch = { ...patch };
  const skippedColumns: string[] = [];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let query = admin.from('reservations').update(nextPatch).eq('id', id);
    if (expected) {
      query = matchValue(query, 'status', expected.status);
      query = matchValue(query, 'payment_status', expected.payment_status);
    }
    const { data, error } = await query.select('id');
    if (!error) return { error: null, skippedColumns, changed: Boolean(data?.length) };

    if ('memo' in nextPatch && isMissingReservationColumn(error, 'memo')) {
      delete nextPatch.memo;
      skippedColumns.push('memo');
      continue;
    }

    if ('updated_at' in nextPatch && isMissingReservationColumn(error, 'updated_at')) {
      delete nextPatch.updated_at;
      skippedColumns.push('updated_at');
      continue;
    }

    return { error, skippedColumns, changed: false };
  }

  return { error: null, skippedColumns, changed: true };
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const admin = await createAdminClient();
  await cancelExpiredPendingReservations(admin, { reservationId: id });
  const { data: reservation, error } = await admin
    .from('reservations')
    .select(`
      id, user_id, hospital_id, product_id, doctor_id, status, visit_at, reservation_at,
      cancel_at, cancel_reason, amount, customer_name, customer_phone, payment_type, payment_method, payment_status,
	      hospital:hospitals (id, slug, name, address, location, owner_id, logo_url, cover_images),
	      product:products (id, title, image_url, price),
	      doctor:doctors (id, name, title, profile_image),
      user:profiles!reservations_user_id_fkey (name, phone)
    `)
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!reservation) return NextResponse.json({ error: '예약을 찾을 수 없습니다.' }, { status: 404 });

  const row = reservation as {
    user_id: string;
    hospital_id: string;
  };
  const isPatientOwner = row.user_id === user.id;
  const isHospitalManager = await canManageHospital(admin, user.id, row.hospital_id);

  if (!isPatientOwner && !isHospitalManager) {
    return NextResponse.json({ error: '예약을 볼 권한이 없습니다.' }, { status: 403 });
  }

  const completed = await completePastConfirmedReservations(admin, { reservationId: id });
  const normalizedReservation = completed.length > 0
    ? { ...reservation, status: 'completed' }
    : reservation;
  const productSource = (normalizedReservation as { product?: ReservationProduct | ReservationProduct[] | null }).product;
  let product = Array.isArray(productSource)
    ? productSource[0] ?? null
    : productSource ?? null;
  if (!product) {
    const { data: fallbackProduct } = await admin
      .from('products')
      .select('id, title, image_url, price')
      .eq('hospital_id', row.hospital_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    product = fallbackProduct;
  }

  const scheduleHistory = await getScheduleHistoryForReservation(admin, id);

  return NextResponse.json({
    reservation: {
      ...normalizedReservation,
      product: product
        ? {
            ...product,
            image_url: normalizeProductImageUrl(product.image_url) ?? null,
          }
        : null,
      schedule_history: scheduleHistory,
    },
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = (await req.json()) as Record<string, unknown>;
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const admin = await createAdminClient();
  await cancelExpiredPendingReservations(admin, { reservationId: id });
  const { data: reservation, error: reservationError } = await admin
    .from('reservations')
    .select('id, user_id, hospital_id, status, visit_at, amount, order_id, payment_status, payment_key, payment_method')
    .eq('id', id)
    .maybeSingle();

  if (reservationError) {
    return NextResponse.json({ error: reservationError.message }, { status: 400 });
  }

  if (!reservation) {
    return NextResponse.json({ error: '예약을 찾을 수 없습니다.' }, { status: 404 });
  }

  const isPatientOwner = reservation.user_id === user.id;
  const isHospitalManager = await canManageHospital(admin, user.id, reservation.hospital_id);
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  const isPlatformAdmin = Boolean(profile?.is_admin && await verifiedSession(sb,user.id));
  if (isPlatformAdmin && !await auditEvent(admin,user.id,'reservation.change',id)) return denial(503);

  if (!isPatientOwner && !isHospitalManager && !isPlatformAdmin) {
    return NextResponse.json({ error: '예약을 변경할 권한이 없습니다.' }, { status: 403 });
  }

  const patch: Record<string, unknown> = {};
  const nextStatus = typeof body.status === 'string' ? body.status : null;

  if (nextStatus) {
    if (!VALID_STATUSES.has(nextStatus)) {
      return NextResponse.json({ error: '지원하지 않는 예약 상태입니다.' }, { status: 400 });
    }

    if (reservation.status === 'cancelled' && nextStatus !== 'cancelled') {
      return NextResponse.json({ error: '취소된 예약은 다시 변경할 수 없습니다.' }, { status: 400 });
    }

    if (!isHospitalManager && !isPlatformAdmin && nextStatus !== 'cancelled') {
      return NextResponse.json({ error: '고객은 예약 취소만 요청할 수 있습니다.' }, { status: 403 });
    }

    // 결제창을 닫아 자동으로 보내는 취소 — 다른 창에서 이미 결제를 마친 예약까지 취소·환불하지 않는다
    if (nextStatus === 'cancelled' && body.onlyIfUnpaid === true && ['paid', 'waiting_deposit'].includes(reservation.payment_status ?? '')) {
      return NextResponse.json({ code: 'ALREADY_PAID', error: '결제를 마친 예약이라 취소하지 않았어요.' }, { status: 409 });
    }

    if (!isHospitalManager && !isPlatformAdmin) {
      const blocked = customerCancelBlockReason(reservation);
      if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });
    }

    // 앱결제를 골랐어도 돈을 받기 전이면 확정·완료할 수 없다
    if (nextStatus === 'confirmed' || nextStatus === 'completed') {
      const unpaid = unpaidBlockReason(reservation);
      if (unpaid) return NextResponse.json({ error: unpaid }, { status: 409 });
    }

    patch.status = nextStatus;

    if (nextStatus === 'cancelled' && reservation.status === 'cancelled') {
      // 이미 취소된 예약의 환불만 다시 하는 것 — 처음 취소한 시각과 사유는 그대로 둔다
    } else if (nextStatus === 'cancelled') {
      patch.cancel_at = new Date().toISOString();
      patch.cancel_reason =
        typeof body.cancelReason === 'string' && body.cancelReason.trim()
          ? body.cancelReason.trim()
          : isPatientOwner
            ? '고객이 예약을 취소했습니다.'
            : '병원 사정으로 취소되었습니다.';
    } else {
      patch.cancel_at = null;
      patch.cancel_reason = null;
    }
  } else if (typeof body.cancelReason === 'string' && body.cancelReason.trim()) {
    patch.cancel_reason = body.cancelReason.trim();
  }

  if (hasField(body, 'doctorId')) {
    if (!isHospitalManager) {
      return NextResponse.json({ error: '담당의 지정 권한이 없습니다.' }, { status: 403 });
    }

    const doctorId = isUuid(body.doctorId) ? body.doctorId : null;

    if (doctorId) {
      const { data: doctor, error: doctorError } = await admin
        .from('doctors')
        .select('id, hospital_id')
        .eq('id', doctorId)
        .maybeSingle();

      if (doctorError) return NextResponse.json({ error: doctorError.message }, { status: 400 });
      if (!doctor || doctor.hospital_id !== reservation.hospital_id) {
        return NextResponse.json({ error: '해당 병원의 담당의만 지정할 수 있습니다.' }, { status: 400 });
      }
    }

    patch.doctor_id = doctorId;
  }

  if (hasField(body, 'memo')) {
    if (!isHospitalManager) {
      return NextResponse.json({ error: '메모 수정 권한이 없습니다.' }, { status: 403 });
    }

    patch.memo = typeof body.memo === 'string' && body.memo.trim()
      ? body.memo.trim()
      : null;
  }

  // 병원의 일정 변경 = 방문일시(visit_at)를 옮기는 것. reservation_at 은 고객이 예약한 시각이라 바꾸지 않는다.
  // 예전 화면은 reservationAt 으로 보내므로 visitAt 이 없으면 그 값을 새 방문일시로 받는다.
  if (hasField(body, 'visitAt') || hasField(body, 'reservationAt')) {
    if (!isHospitalManager) {
      return NextResponse.json({ error: '방문일시 변경 권한이 없습니다.' }, { status: 403 });
    }
    if (reservation.status !== 'pending' && reservation.status !== 'confirmed') {
      return NextResponse.json({ error: '취소되었거나 진료가 끝난 예약은 일정을 바꿀 수 없어요.' }, { status: 409 });
    }

    const nextVisitAt = parseDateField(hasField(body, 'visitAt') ? body.visitAt : body.reservationAt);
    if (!nextVisitAt) {
      return NextResponse.json({ error: '방문일시 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    patch.visit_at = nextVisitAt;
  }

  if (patch.visit_at) {
    const nextVisit = new Date(patch.visit_at as string);
    const { data: hours, error: hoursError } = await admin.from('operating_hours').select('day, start_time, end_time, is_closed').eq('hospital_id', reservation.hospital_id);
    if (hoursError) return NextResponse.json({ error: '병원 운영시간을 확인하지 못했습니다.' }, { status: 500 });
    if (nextVisit.getTime() <= Date.now() || !isHospitalVisitAvailable(nextVisit, parseHospitalSchedule(hours ?? []))) return NextResponse.json({ error: '병원 운영시간 내 예약 가능한 30분 단위로 선택해주세요.' }, { status: 400 });
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: true });
  }

  const previousSchedule: string | null = reservation.visit_at;
  const nextSchedule = patch.visit_at as string | undefined;
  // DB 값('+00:00')과 새 값('Z')은 글자가 달라 시각으로 비교한다
  const scheduleChanged = Boolean(
    nextSchedule && (!previousSchedule || new Date(nextSchedule).getTime() !== new Date(previousSchedule).getTime())
  );

  patch.updated_at = new Date().toISOString();

  // 결제된(또는 가상계좌 발급된) 예약을 취소하면 토스 결제도 함께 취소한다.
  // 토스 취소가 실패하면 예약도 취소하지 않는다(돈은 받고 예약만 취소되는 상황 방지). 취소 한도가 모자란 것만 예외다.
  let refundPending = false;
  let blockedReason: string | undefined;
  let charged = reservation.payment_status === 'paid' ? 'paid' : reservation.payment_status === 'waiting_deposit' ? 'waiting' : null;
  let chargedKey: string | null = reservation.payment_key;
  let chargedMethod: string | null = reservation.payment_method;
  if (nextStatus === 'cancelled' && reservation.status !== 'cancelled' && reservation.payment_status === 'ready' && reservation.order_id) {
    // 결제창을 열었던 예약 — 승인됐는데 아직 예약에 적히지 않았을 수 있어 토스에 주문번호로 확인한다
    const lookup = await fetchTossPayment({ orderId: reservation.order_id });
    if (!lookup.ok && !lookup.notFound) {
      return NextResponse.json({ error: '결제 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' }, { status: 503 });
    }
    if (lookup.ok && isApproved(lookup.payment) && isPaymentFor(lookup.payment, reservation)) {
      if (body.onlyIfUnpaid === true) {
        // 결제는 됐는데 예약에 아직 적히지 않았을 뿐이다 — 환불하지 않고 결제됨으로 적는다
        const settled = await settleApprovedPayment(admin, reservation, lookup.payment);
        if (settled === 'refunded') return NextResponse.json({ ok: true });
        return NextResponse.json({ code: 'ALREADY_PAID', error: '결제를 마친 예약이라 취소하지 않았어요.' }, { status: 409 });
      }
      charged = lookup.payment.status === 'DONE' ? 'paid' : 'waiting';
      chargedKey = lookup.payment.paymentKey ?? null;
      chargedMethod = lookup.payment.method ?? null;
      patch.payment_key = chargedKey;
      if (charged === 'paid') patch.paid_at = lookup.payment.approvedAt ?? new Date().toISOString();
    }
  }
  if (
    nextStatus === 'cancelled' &&
    // 취소됐는데 돈이 남아 있는 예약(환불필요)은 관리자가 다시 환불할 수 있다
    (reservation.status !== 'cancelled' || isPlatformAdmin) &&
    chargedKey &&
    charged
  ) {
    // 입금 완료된 무통장 결제는 환불받을 계좌 정보가 있어야 해서 자동 환불하지 않는다.
    if (charged === 'paid' && chargedMethod === '가상계좌') {
      return NextResponse.json(
        { error: '무통장입금 결제는 환불 계좌 확인이 필요해요. 고객센터로 환불을 요청해 주세요.' },
        { status: 409 }
      );
    }
    const cancel = await cancelTossPayment(
      chargedKey,
      (patch.cancel_reason as string | undefined) ?? '예약 취소'
    );
    if (cancel.ok) {
      patch.payment_status = 'canceled';
    } else {
      console.warn('[payments] 결제 취소 실패:', cancel.code, { reservationId: id });
      if (charged !== 'paid' || !isRefundLimit(cancel.code)) {
        return NextResponse.json({ error: `결제 취소에 실패했어요: ${cancel.message}` }, { status: 400 });
      }
      if (reservation.status === 'cancelled') {
        return NextResponse.json({ code: 'REFUND_LIMIT', error: `예약은 이미 취소됐고 환불만 남았어요. 토스 취소 한도가 부족해요. ${TOSS_DEPOSIT_GUIDE}` }, { status: 409 });
      }
      // 한도가 풀릴 때까지 취소까지 막지는 않는다. 예약은 취소하고 받은 돈이 남았다고 적으면(환불필요) 정기 작업이 이어서 환불한다
      refundPending = true;
      if (cancel.partial) blockedReason = PARTIAL_REASON;
      if (reservation.payment_status !== 'paid') {
        patch.payment_status = 'paid';
        if (chargedMethod) patch.payment_method = chargedMethod;
      }
    }
  }

  // 돈을 이미 돌려줬으면 그 사실을 반드시 남기고, 그 밖의 상태 변경은 읽은 뒤 바뀌지 않았을 때만 저장한다
  const refunded = patch.payment_status === 'canceled';
  const guarded = Boolean(nextStatus || patch.visit_at) && !refunded;
  const { error, skippedColumns, changed } = await updateReservationWithSchemaFallback(
    admin,
    id,
    patch,
    guarded ? { status: reservation.status, payment_status: reservation.payment_status } : undefined
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (guarded && !changed) {
    const { data: latest } = await admin.from('reservations').select('status, payment_status').eq('id', id).maybeSingle();
    if (nextStatus === 'cancelled' && latest?.status === 'cancelled') {
      return NextResponse.json({ ok: true, ...(latest.payment_status === 'paid' && reservation.amount ? { refundPending: true } : {}) });
    }
    return NextResponse.json({ error: '방금 예약이나 결제 상태가 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요.' }, { status: 409 });
  }

  const { data: hospitalRow } = await admin
    .from('hospitals')
    .select('owner_id, name')
    .eq('id', reservation.hospital_id)
    .maybeSingle();

  if (refundPending) {
    await notifyRefundBlocked(admin, { id, order_id: reservation.order_id, amount: reservation.amount, hospitalName: hospitalRow?.name }, blockedReason);
  }

  if (nextStatus && nextStatus === reservation.status) {
    // 상태가 그대로면 같은 알림을 다시 보내지 않는다. 취소된 뒤 남아 있던 환불을 끝낸 것이면 그것만 알린다
    if (refunded) await notifyRefundDone(reservation);
  } else if (nextStatus) {
    if (reservation.user_id) {
      const hospitalName = hospitalRow?.name ?? '병원';
      const titleMap: Record<string, string> = {
        confirmed: '예약이 확정되었습니다',
        cancelled: '예약이 취소되었습니다',
        completed: '시술이 완료되었습니다',
        pending: '예약이 검토 중입니다',
      };
      const typeMap: Record<string, string> = {
        confirmed: 'important',
        cancelled: 'important',
        completed: 'info',
        pending: 'info',
      };
      await writeNotifications({
        user_id: reservation.user_id,
        type: typeMap[nextStatus] ?? 'info',
        title: titleMap[nextStatus] ?? '예약 상태가 변경되었습니다',
        content: `${hospitalName}의 예약 상태가 변경되었습니다.${patch.cancel_reason ? '\n\n사유: ' + patch.cancel_reason : ''}${refundPending ? '\n\n' + cancelledMessage(true) : ''}`,
        link: `/reservations/${id}`,
      });
    }

    if (nextStatus === 'cancelled' && isPatientOwner && hospitalRow?.owner_id && hospitalRow.owner_id !== user.id) {
      await writeNotifications({
        user_id: hospitalRow.owner_id,
        type: 'important',
        title: '예약이 취소되었습니다',
        // 확정된 예약도 고객이 취소할 수 있어, 비게 된 시간을 병원이 바로 알 수 있게 적는다
        content: `${hospitalRow.name ?? '병원'} 예약이 고객 요청으로 취소되었습니다.${reservation.visit_at ? `\n\n방문 예정이던 시간: ${formatScheduleDate(reservation.visit_at)}` : ''}`,
        link: `/partner/reservations/${id}`,
      });
    }
  } else if (scheduleChanged && nextSchedule) {
    const hospitalName = hospitalRow?.name ?? '병원';
    const content = buildScheduleChangeContent(hospitalName, previousSchedule, nextSchedule);

    if (reservation.user_id) {
      await writeNotifications({
        user_id: reservation.user_id,
        type: 'important',
        title: '예약 스케줄이 변경되었습니다',
        content,
        link: `/reservations/${id}`,
      });
    }

    if (hospitalRow?.owner_id && hospitalRow.owner_id !== user.id) {
      await writeNotifications({
        user_id: hospitalRow.owner_id,
        type: 'info',
        title: '예약 스케줄 변경내역',
        content: `${formatScheduleDate(nextSchedule)} 예약으로 변경 처리되었습니다.`,
        link: `/partner/reservations/${id}`,
      });
    }
  }

  await broadcastReservationChange({
    event: 'UPDATE',
    reservationId: id,
    hospitalId: reservation.hospital_id,
    userId: reservation.user_id,
  });

  const scheduleHistory = scheduleChanged
    ? await getScheduleHistoryForReservation(admin, id)
    : undefined;

  // 이미 취소된 예약을 한 번 더 취소한 것이면, 환불이 아직 남아 있다는 사실도 그대로 알려 준다
  const stillOwed = nextStatus === 'cancelled' && !refunded && reservation.status === 'cancelled' && reservation.payment_status === 'paid' && Boolean(reservation.amount);
  return NextResponse.json({ ok: true, ...(refundPending || stillOwed ? { refundPending: true } : {}), scheduleHistory, skippedColumns });
}
