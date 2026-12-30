import { adminGuard } from '@/lib/admin-security';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { adminProductsQuery, removeAdminProducts } from '@/lib/admin-product-management';

export const dynamic = 'force-dynamic';

function isMissingProductColumn(error: { message?: string; details?: string | null; hint?: string | null } | null, column: string) {
  const text = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`.toLowerCase();
  return text.includes(column.toLowerCase());
}

function isMissingApprovalColumn(error: { message?: string; details?: string | null; hint?: string | null } | null) {
  return isMissingProductColumn(error, 'approval_status') || isMissingProductColumn(error, 'pending_changes');
}

function withoutDetailImageColumn(patch: Record<string, any>) {
  if (!Object.hasOwn(patch, 'detail_image_url')) return patch;
  const { detail_image_url: _detailImageUrl, ...rest } = patch;
  return rest;
}

function approvalStatusFromLegacyStatus(status?: string | null) {
  if (status === 'paused') return 'pending_create';
  if (status === 'removed') return 'rejected';
  return 'approved';
}

async function requireAdmin() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };

  const { data: profile } = await sb.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (!profile?.is_admin) return { error: NextResponse.json({ error: '관리자 권한이 필요합니다.' }, { status: 403 }) };

  return { user };
}

export async function GET() {
  const denied = await adminGuard('products', 'GET');
  if (denied) return denied;

  const adminCheck = await requireAdmin();
  if (adminCheck.error) return adminCheck.error;

  const admin = await createAdminClient();
  const productsRes = await adminProductsQuery(admin,
      `id, title, category, price, original_price, discount, rating, review_count, status,
       approval_status, pending_changes, created_at,
       hospital:hospitals (name)`
    );
  let data: any[] | null = productsRes.data;
  let error = productsRes.error;
  let approvalColumnsAvailable = !productsRes.error;

  if (error) {
    const fallback = await adminProductsQuery(admin,
        `id, title, category, price, original_price, discount, rating, review_count, status, created_at,
         hospital:hospitals (name)`
      );
    data = fallback.data;
    error = fallback.error;
    approvalColumnsAvailable = false;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const products = (data ?? []).map((p: any) => ({
    id: p.id,
    name: p.title,
    hospital: p.hospital?.name ?? '-',
    category: p.category ?? '미분류',
    originalPrice: p.original_price ?? p.price ?? 0,
    discountPrice: p.price ?? 0,
    rating: Number(p.rating ?? 0),
    reviews: p.review_count ?? 0,
    status: p.status,
    approvalStatus: approvalColumnsAvailable
      ? p.approval_status ?? 'approved'
      : approvalStatusFromLegacyStatus(p.status),
    pendingChanges: p.pending_changes ?? null,
    createdAt: p.created_at ? new Date(p.created_at).toISOString().slice(0, 10) : '',
  }));

  return NextResponse.json({ products });
}

export async function DELETE(req: NextRequest) {
  const denied = await adminGuard('products', 'DELETE');
  if (denied) return denied;

  const adminCheck = await requireAdmin();
  if (adminCheck.error) return adminCheck.error;

  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids)
    ? [...new Set(body.ids.filter((v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())))] as string[]
    : typeof body.id === 'string'
      ? [body.id]
      : [];
  if (!ids.length) return NextResponse.json({ error: '삭제할 상품 ID가 필요합니다.' }, { status: 400 });

  const admin = await createAdminClient();
  const { data, error } = await removeAdminProducts(admin, ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  revalidatePath('/api/catalog');
  return NextResponse.json({ ok: true, count: data?.length ?? 0, deletedIds: (data ?? []).map(product => product.id) });
}

export async function PATCH(req: NextRequest) {
  const denied = await adminGuard('products', 'PATCH');
  if (denied) return denied;

  const adminCheck = await requireAdmin();
  if (adminCheck.error) return adminCheck.error;

  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  const idsRaw: unknown = body.ids;
  const ids: string[] = Array.isArray(idsRaw)
    ? idsRaw.filter((v): v is string => typeof v === 'string')
    : id
      ? [id]
      : [];
  const action = ['approve', 'reject', 'deactivate', 'activate'].includes(body.action) ? body.action : null;
  if (!ids.length || !action) {
    return NextResponse.json({ error: '상품 ID와 처리 액션이 필요합니다.' }, { status: 400 });
  }

  const admin = await createAdminClient();

  if (action === 'deactivate' || action === 'activate') {
    const nextStatus = action === 'deactivate' ? 'paused' : 'active';
    const { error } = await admin.from('products').update({ status: nextStatus }).in('id', ids).neq('status', 'removed');
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    revalidatePath('/api/catalog');
    return NextResponse.json({ ok: true, count: ids.length });
  }

  if (ids.length > 1) {
    return NextResponse.json({ error: '승인/반려는 한 번에 한 건씩 처리해야 합니다.' }, { status: 400 });
  }

  let { data: product, error: findError } = await admin
    .from('products')
    .select('id, status, approval_status, pending_changes')
    .eq('id', ids[0])
    .neq('status', 'removed')
    .maybeSingle();
  let approvalColumnsAvailable = !findError;

  if (findError && isMissingApprovalColumn(findError)) {
    const fallback = await admin
      .from('products')
      .select('id, status')
      .eq('id', ids[0])
      .neq('status', 'removed')
      .maybeSingle();
    product = fallback.data as typeof product;
    findError = fallback.error;
    approvalColumnsAvailable = false;
  }

  if (findError) return NextResponse.json({ error: findError.message }, { status: 400 });
  if (!product) return NextResponse.json({ error: '상품을 찾을 수 없습니다.' }, { status: 404 });

  const approvalStatus = approvalColumnsAvailable
    ? product.approval_status ?? 'approved'
    : approvalStatusFromLegacyStatus(product.status);
  if (!approvalStatus.startsWith('pending_')) {
    return NextResponse.json({ error: '승인 대기 중인 상품이 아닙니다.' }, { status: 400 });
  }

  if (!approvalColumnsAvailable) {
    const legacyPatch = action === 'approve' ? { status: 'active' } : { status: 'removed' };
    const { error } = await admin.from('products').update(legacyPatch).eq('id', ids[0]).neq('status', 'removed');
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    revalidatePath('/api/catalog');
    return NextResponse.json({ ok: true });
  }

  if (action === 'reject') {
    const { error } = await admin
      .from('products')
      .update({
        approval_status: 'rejected',
        pending_changes: null,
        ...(approvalStatus === 'pending_create' ? { status: 'paused' } : {}),
      })
      .eq('id', ids[0]).neq('status', 'removed');
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  let patch: Record<string, any> = { approval_status: 'approved', pending_changes: null };
  if (approvalStatus === 'pending_create') {
    patch.status = 'active';
  }
  if (approvalStatus === 'pending_update') {
    Object.assign(patch, product.pending_changes ?? {});
  }
  if (approvalStatus === 'pending_delete') {
    patch.status = 'removed';
  }

  let { error } = await admin.from('products').update(patch).eq('id', ids[0]).neq('status', 'removed');
  if (error && (isMissingProductColumn(error, 'image_urls') || isMissingProductColumn(error, 'detail_image_urls'))) {
    const { image_urls: _imageUrls, detail_image_urls: _detailImageUrls, ...rest } = patch;
    patch = rest;
    const retry = await admin.from('products').update(patch).eq('id', ids[0]).neq('status', 'removed');
    error = retry.error;
  }
  if (error && isMissingProductColumn(error, 'detail_image_url')) {
    const retry = await admin.from('products').update(withoutDetailImageColumn(patch)).eq('id', ids[0]).neq('status', 'removed');
    error = retry.error;
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  // 승인 즉시 고객 홈·검색(카탈로그 5분 캐시)에 보이게
  revalidatePath('/api/catalog');
  return NextResponse.json({ ok: true });
}
