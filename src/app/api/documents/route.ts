import { verifiedSession, auditEvent } from '@/lib/admin-security';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { DOC_BUCKET, DOC_LIMIT, documentLink, detectFile } from '@/lib/document-policy';
import { recordAccess } from '@/lib/private-documents';

const formats = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
const deny = (status: number) =>
  new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request: Request) {
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  if (!user) return deny(401);
  const input = await request.json().catch(() => null);
  const ext = Object.entries(formats).find(([, mime]) => mime === input?.type)?.[0];
  if (!ext || !Number.isSafeInteger(input?.size) || input.size <= 0 || input.size > DOC_LIMIT)
    return deny(400);
  const store = (await createAdminClient()).storage.from(DOC_BUCKET);
  const { data: files, error } = await store.list('uploads/' + user.id, {
    limit: 51,
    sortBy: { column: 'created_at', order: 'desc' },
  });
  if (error) return deny(503);
  if (files.filter((f) => Date.parse(f.created_at ?? '') > Date.now() - 86400000).length >= 50)
    return deny(429);
  const path = 'uploads/' + user.id + '/' + crypto.randomUUID() + '.' + ext;
  const result = await store.createSignedUploadUrl(path, { upsert: false });
  if (result.error) return deny(503);
  return Response.json(
    { path, token: result.data.token },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function GET(request: Request) {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return deny(401);
  const q = new URL(request.url).searchParams;
  const id = q.get('id'),
    scope = q.get('scope'),
    file = q.get('file');
  if (!id || !file || (scope !== 'hospital' && scope !== 'doctor')) return deny(404);
  const admin = await createAdminClient();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (profile?.is_admin && !await verifiedSession(sb,user.id)) {
    await auditEvent(admin,user.id,'access.denied','document');
    return deny(403);
  }
  let paths: unknown[] = [];
  if (scope === 'hospital') {
    if (!profile?.is_admin) return deny(403);
    const { data } = await admin.from('hospitals').select('submitted_documents').eq('id', id).maybeSingle();
    paths = Object.values(data?.submitted_documents ?? {});
  } else {
    if (!profile?.is_admin) {
      const { data: d } = await admin.from('doctors').select('hospital_id').eq('id', id).maybeSingle();
      if (!d?.hospital_id) return deny(404);
      const { data: h } = await admin
        .from('hospitals')
        .select('id')
        .eq('id', d.hospital_id)
        .eq('owner_id', user.id)
        .maybeSingle();
      if (!h) return deny(404);
    }
    const { data } = await admin.from('doctor_documents').select('url').eq('doctor_id', id);
    paths = (data ?? []).map((d) => d.url);
  }
  const path = paths.find(
    (p) => typeof p === 'string' && documentLink(scope, id, p) && p.split('/').pop() === file,
  );
  if (typeof path !== 'string') return deny(404);
  if (!(await recordAccess(admin, user.id, 'document.read.' + scope, id))) return deny(503);
  const { data, error } = await admin.storage.from(DOC_BUCKET).download(path);
  if (error || !data) return deny(404);
  if (!await auditEvent(admin,user.id,'document.read',scope+'.'+id)) return deny(503);
  const ext = detectFile(new Uint8Array(await data.slice(0, 16).arrayBuffer()));
  const mime = ext && ext in formats ? formats[ext as keyof typeof formats] : 'application/octet-stream';
  return new Response(data.stream(), {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': mime,
      'Content-Disposition': mime.startsWith('image/')
        ? 'inline'
        : 'attachment; filename="document.' + (ext === 'pdf' ? 'pdf' : 'bin') + '"',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}
