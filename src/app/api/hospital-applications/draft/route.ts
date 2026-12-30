import { createClient, createAdminClient } from '@/lib/supabase/server';
import { DOC_BUCKET } from '@/lib/document-policy';

const headers = { 'Cache-Control': 'private, no-store' };
async function draft() {
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  if (!user) return null;
  return { store: (await createAdminClient()).storage.from(DOC_BUCKET), path: 'drafts/' + user.id };
}
export async function GET() {
  const target = await draft();
  if (!target) return new Response(null, { status: 401 });
  const { store, path } = target;
  const { data } = await store.download(path);
  if (!data) return Response.json(null, { headers });
  const value = JSON.parse(await data.text());
  if (!(value.savedAt > Date.now() - 86400000)) return Response.json(null, { headers });
  return Response.json(value, { headers });
}
export async function PUT(req: Request) {
  const target = await draft();
  if (!target) return new Response(null, { status: 401 });
  const text = await req.text();
  if (text.length > 32768) return new Response(null, { status: 413 });
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Number.isInteger(value.step) ||
    value.step < 1 ||
    value.step > 10
  )
    return new Response(null, { status: 400 });
  const keys = [
    'step',
    'selectedSpecialty',
    'selectedTreatments',
    'registerType',
    'hospitalSearch',
    'targetHospital',
    'agreements',
    'hospitalInfo',
    'operatingHours',
    'doctorInfo',
    'documents',
  ];
  const payload = Object.fromEntries(keys.map((k) => [k, value[k]]));
  const { store, path } = target;
  const { error } = await store.upload(
    path,
    Buffer.from(JSON.stringify({ ...payload, savedAt: Date.now() })),
    { upsert: true, contentType: 'application/octet-stream' },
  );
  return new Response(null, { status: error ? 503 : 204 });
}
export async function DELETE() {
  const target = await draft();
  if (!target) return new Response(null, { status: 401 });
  const { error } = await target.store.remove([target.path]);
  return new Response(null, { status: error ? 503 : 204 });
}
