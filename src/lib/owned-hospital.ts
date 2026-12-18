/* eslint-disable @typescript-eslint/no-explicit-any */
// 의사·병원 관리자 API 공통 — 지금 로그인한 사람의 병원 찾기(병원 주인 → 소속 의사 순)와 상품의 hospital_id 후보(옛 슬러그 포함)
import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

const LEGACY_HOSPITAL_SLUG_BY_NAME: Record<string, string> = {
  '레브치과의원': 'h1',
  '아이디치과': 'h2',
  '화이트드림치과': 'h3',
  '서울스마일치과': 'h4',
};

export function hospitalKeys(hospital: any) {
  return Array.from(new Set([
    typeof hospital?.id === 'string' ? hospital.id.trim() : '',
    typeof hospital?.slug === 'string' ? hospital.slug.trim() : '',
    typeof hospital?.name === 'string' ? LEGACY_HOSPITAL_SLUG_BY_NAME[hospital.name.trim()] : '',
  ].filter(Boolean)));
}

const OWNED_HOSPITAL_COLUMNS = 'id, slug, name, category, status';

function isMissingMembershipColumn(error: { message?: string; details?: string | null; hint?: string | null } | null) {
  const text = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`.toLowerCase();
  return text.includes('member_status') || text.includes('is_active');
}

/**
 * 이 사용자가 '수락된' 소속 의사로 있는 병원 id 목록 — member_status='active' 이고 is_active 인 doctors 행만 센다.
 * 의사 가입 신청(/api/hospital-applications registerType=doctor)은 아무 승인 병원에나 pending 행을 만들 수 있으므로,
 * 행이 있다는 것만으로 병원 관리 권한(예약 고객 연락처·상품 수정 등)을 주면 안 된다.
 * member_status·is_active 컬럼이 없는 DB(0009 이전)에서는 신청과 소속을 구분할 수 없으므로 소속 의사 권한을 주지 않는다(fail-closed).
 */
export async function activeMemberHospitalIds(admin: any, userId: string): Promise<string[]> {
  const { data, error } = await admin
    .from('doctors')
    .select('hospital_id')
    .eq('user_id', userId)
    .eq('member_status', 'active')
    .eq('is_active', true)
    .not('hospital_id', 'is', null);
  if (error) {
    if (isMissingMembershipColumn(error)) {
      console.error('[owned-hospital] doctors.member_status/is_active 없음(0009 미적용) — 소속 의사 권한을 주지 않습니다');
    } else {
      console.error('[owned-hospital] 소속 확인 실패', error.message ?? '');
    }
    return [];
  }
  return Array.from(new Set(((data ?? []) as { hospital_id?: string | null }[])
    .map((row) => row.hospital_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)));
}

/** 이 병원의 대표(hospitals.owner_id)이거나 수락된 소속 의사인지 */
export async function canManageHospital(admin: any, userId: string, hospitalId: string | null | undefined) {
  if (!hospitalId) return false;
  const { data: ownedHospital } = await admin
    .from('hospitals')
    .select('id')
    .eq('id', hospitalId)
    .eq('owner_id', userId)
    .maybeSingle();
  if (ownedHospital) return true;
  return (await activeMemberHospitalIds(admin, userId)).includes(hospitalId);
}

/**
 * 지금 로그인한 사람의 병원. 서버 권한(admin)으로 찾아서 심사 중(pending) 병원도 찾는다.
 * 병원을 두 번 신청해 두 곳이 있어도 최근 것 하나만 쓴다(maybeSingle 이 여러 줄에서 실패하지 않게).
 * ownerOnly — 병원 정보 수정처럼 대표만 할 수 있는 일은 소속 의사로 찾지 않는다.
 * 소속 의사는 병원장이 수락한(member_status='active', is_active) 경우만 — 가입 신청만 한 계정은 찾지 않는다.
 */
export async function getOwnedHospital({ ownerOnly = false }: { ownerOnly?: boolean } = {}) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };

  const admin = await createAdminClient();
  const { data: owned } = await admin
    .from('hospitals')
    .select(OWNED_HOSPITAL_COLUMNS)
    .eq('owner_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1);

  if (owned?.[0]) return { hospital: owned[0] as any, user };

  if (!ownerOnly) {
    const [doctorHospitalId] = await activeMemberHospitalIds(admin, user.id);
    if (doctorHospitalId) {
      const { data: doctorHospital } = await admin
        .from('hospitals')
        .select(OWNED_HOSPITAL_COLUMNS)
        .eq('id', doctorHospitalId)
        .maybeSingle();
      if (doctorHospital) return { hospital: doctorHospital as any, user };
    }
  }

  return { error: NextResponse.json({ error: '병원을 찾을 수 없습니다.' }, { status: 404 }) };
}
