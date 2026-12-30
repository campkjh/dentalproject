import { adminGuard } from '@/lib/admin-security';
import { writeNotifications } from '@/lib/push/delivery';
import { revalidatePath } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

async function requireAdmin() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { sb, isAdmin: false };
  const { data: profile } = await sb.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  return { sb, isAdmin: !!profile?.is_admin };
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await adminGuard('hospitals/[id]', 'PATCH');
  if (denied) return denied;

  const { isAdmin } = await requireAdmin();
  if (!isAdmin) return NextResponse.json({ error: '관리자 권한이 필요합니다.' }, { status: 403 });

  const { id } = await params;
  const body = await req.json();
  const status = body.status;
  if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) {
    return NextResponse.json({ error: '잘못된 상태값' }, { status: 400 });
  }
  const admin = await createAdminClient();
  const { error } = await admin.from('hospitals').update({ status }).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const { data: hospital } = await admin
    .from('hospitals')
    .select('owner_id, name')
    .eq('id', id)
    .maybeSingle();

  if (hospital?.owner_id) {
    const { data: ownerDoctor } = await admin
      .from('doctors')
      .select('id')
      .eq('hospital_id', id)
      .eq('user_id', hospital.owner_id)
      .eq('is_owner', true)
      .maybeSingle();

    await admin
      .from('profiles')
      .update({
        is_doctor: status === 'approved',
        doctor_id: status === 'approved' ? ownerDoctor?.id ?? null : null,
      })
      .eq('id', hospital.owner_id);
  }

  // Notify owner of status change
  if (hospital?.owner_id) {
    const titleMap: Record<string, string> = {
      approved: '병원 등록이 승인되었습니다',
      rejected: '병원 등록 신청이 반려되었습니다',
      suspended: '병원이 일시 정지되었습니다',
      pending: '병원 상태가 검토 중으로 변경되었습니다',
    };
    const typeMap: Record<string, string> = {
      approved: 'important',
      rejected: 'important',
      suspended: 'important',
      pending: 'info',
    };
    await writeNotifications({
      user_id: hospital.owner_id,
      type: typeMap[status],
      title: titleMap[status],
      content: `${hospital.name}의 상태가 변경되었습니다.`,
      link: status === 'approved' ? '/partner' : '/mypage',
    });
  }

  // 승인·정지가 고객 화면(카탈로그 5분 캐시)에 바로 보이게
  revalidatePath('/api/catalog');
  return NextResponse.json({ ok: true });
}
