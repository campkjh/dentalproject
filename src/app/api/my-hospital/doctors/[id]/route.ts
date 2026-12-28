import { writeNotifications } from '@/lib/push/delivery';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from 'next/server';
import { isOwnBlobUrl } from '@/lib/blob-url';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { sanitizeCareers } from '@/lib/doctor-careers';
import { getOwnedHospital } from '@/lib/owned-hospital';
import { doctorAcceptedNotification } from '@/lib/doctor-membership-notification';

export const dynamic = 'force-dynamic';

type DoctorMembershipRow = {
  id: string;
  user_id?: string | null;
  hospital_id?: string | null;
  is_owner?: boolean | null;
  member_status?: 'pending' | 'active' | 'rejected' | 'left' | null;
  is_active?: boolean | null;
  profile_image?: string | null;
};

async function ownerHospitalId() {
  const owned = await getOwnedHospital({ ownerOnly: true });
  return owned.hospital?.id ?? null;
}

function isMissingDoctorColumn(error: { message?: string; details?: string | null; hint?: string | null } | null, column: string) {
  const text = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`.toLowerCase();
  return text.includes(column.toLowerCase()) || text.includes(`doctors.${column.toLowerCase()}`);
}

async function getDoctorMembership(sb: any, id: string): Promise<DoctorMembershipRow | null> {
  const full = await sb
    .from('doctors')
    .select('id, user_id, hospital_id, is_owner, member_status, is_active, profile_image')
    .eq('id', id)
    .maybeSingle();

  if (!full.error) return full.data ?? null;
  if (!isMissingDoctorColumn(full.error, 'member_status') && !isMissingDoctorColumn(full.error, 'is_active')) {
    return null;
  }

  const fallback = await sb
    .from('doctors')
    .select('id, user_id, hospital_id, is_owner, profile_image')
    .eq('id', id)
    .maybeSingle();

  return fallback.data ?? null;
}

async function updateDoctorMembership(
  admin: any,
  id: string,
  patch: Record<string, any>,
  fallbackPatch: Record<string, any>
) {
  if (Object.keys(patch).length) {
    const { error } = await admin.from('doctors').update(patch).eq('id', id);
    if (!error) return null;
    if (!isMissingDoctorColumn(error, 'member_status') && !isMissingDoctorColumn(error, 'is_active')) return error;
  }

  if (!Object.keys(fallbackPatch).length) return null;
  const { error: fallbackError } = await admin.from('doctors').update(fallbackPatch).eq('id', id);
  return fallbackError ?? null;
}

async function unlinkDoctorProfile(admin: any, doctor: DoctorMembershipRow) {
  if (!doctor.user_id) return;
  await admin
    .from('profiles')
    .update({ is_doctor: false, doctor_id: null })
    .eq('id', doctor.user_id);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const hospitalId = await ownerHospitalId();
  const doc = await getDoctorMembership(sb, id);
  const canManage = Boolean(hospitalId && doc?.hospital_id === hospitalId);
  const isSelf = Boolean(doc?.user_id && doc.user_id === user.id);
  if (!doc || (!canManage && !isSelf)) {
    return NextResponse.json({ error: '해당 의사를 찾을 수 없습니다.' }, { status: 404 });
  }

  const admin = await createAdminClient();

  if (body.action === 'accept') {
    if (!canManage) return NextResponse.json({ error: '병원장만 멤버 요청을 수락할 수 있습니다.' }, { status: 403 });
    // 자기 자신은 수락할 수 없다 — 원장 본인의 의사 권한은 관리자가 병원을 승인할 때만 켜진다(admin/hospitals/[id])
    if (doc.user_id === user.id) {
      return NextResponse.json({ error: '본인 계정은 직접 수락할 수 없습니다.' }, { status: 403 });
    }
    // 입점 심사가 끝나지 않은 병원은 의사 권한을 줄 수 없다(의사 권한은 본인인증 중복 명의 허용·의사 전용 기능과 연결됨)
    const { data: hospitalRow } = await admin.from('hospitals').select('status').eq('id', hospitalId).maybeSingle();
    if (hospitalRow?.status !== 'approved') {
      return NextResponse.json({ error: '입점 승인이 완료된 뒤에 의사를 수락할 수 있습니다.' }, { status: 403 });
    }
    const error = await updateDoctorMembership(
      admin,
      id,
      { member_status: 'active', is_active: true },
      {}
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (doc.user_id) {
      const { error: profileError } = await admin.from('profiles').update({ is_doctor: true, doctor_id: id }).eq('id', doc.user_id);
      if (profileError) return NextResponse.json({ error: '원장 권한 반영을 완료하지 못했어요. 수락을 다시 시도해주세요.' }, { status: 500 });
      const { data: hospital } = await admin.from('hospitals').select('name').eq('id', hospitalId).single();
      const { error: notifyError } = await writeNotifications(
        doctorAcceptedNotification(id, doc.user_id, hospital?.name || '소속 병원'),
        { onConflict: 'id', ignoreDuplicates: true }
      );
      if (notifyError) return NextResponse.json({ error: '원장 수락은 반영됐지만 쪽지를 보내지 못했어요. 수락을 다시 시도해주세요.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'reject') {
    if (!canManage) return NextResponse.json({ error: '병원장만 멤버 요청을 거절할 수 있습니다.' }, { status: 403 });
    const error = await updateDoctorMembership(
      admin,
      id,
      { member_status: 'rejected', is_active: false, hospital_id: null },
      { hospital_id: null }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await unlinkDoctorProfile(admin, doc);
    return NextResponse.json({ ok: true });
  }

  const patch: Record<string, any> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.title !== undefined) patch.title = body.title;
  if (body.specialty !== undefined) patch.specialty = body.specialty;
  if (body.bio !== undefined) patch.bio = body.bio;
  if (body.profileImage !== undefined) {
    // 병원장·고객 화면에 뜨는 사진이라 우리 저장소에 올린 것만 받는다. 수정 화면이 그대로 다시 보내는 기존 값은 통과
    if (body.profileImage && body.profileImage !== doc.profile_image && !isOwnBlobUrl(body.profileImage, ['doctor-profiles', 'images'])) {
      return NextResponse.json({ error: '프로필 사진을 다시 첨부해 주세요.' }, { status: 400 });
    }
    patch.profile_image = body.profileImage;
  }
  const careers = sanitizeCareers(body.careers);
  if (careers) patch.careers = careers;

  const { error } = await admin.from('doctors').update(patch).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const ownedHospitalId = await ownerHospitalId();

  const doc = await getDoctorMembership(sb, id);
  const canManage = Boolean(ownedHospitalId && doc?.hospital_id === ownedHospitalId);
  const isSelf = Boolean(doc?.user_id && doc.user_id === user.id);
  if (!doc || (!canManage && !isSelf)) {
    return NextResponse.json({ error: '해당 의사를 찾을 수 없습니다.' }, { status: 404 });
  }
  if (doc.is_owner) {
    return NextResponse.json({ error: '병원장은 탈퇴 처리할 수 없습니다.' }, { status: 400 });
  }

  const admin = await createAdminClient();
  // 수락된 적 없는 신청은 '나간 의사'로 남기지 않는다(나간 의사는 예전 후기의 이름 때문에 공개된다)
  const neverAccepted = doc.member_status === 'pending' || doc.member_status === 'rejected';
  const error = await updateDoctorMembership(
    admin,
    id,
    { member_status: neverAccepted ? 'rejected' : 'left', is_active: false, hospital_id: null },
    { hospital_id: null }
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await unlinkDoctorProfile(admin, doc);
  return NextResponse.json({ ok: true });
}
