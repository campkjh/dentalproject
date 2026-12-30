import { createAdminClient } from './supabase/server';
import { DOC_BUCKET, DOC_LIMIT, detectFile, ownUpload } from './document-policy';

type Admin = Awaited<ReturnType<typeof createAdminClient>>;
export async function verifiedDocuments(admin: Admin, uid: string, paths: string[]) {
  const verified = new Set<string>();
  const store = admin.storage.from(DOC_BUCKET);
  for (const path of new Set(paths)) {
    if (!ownUpload(path, uid)) continue;
    const { data, error } = await store.download(path);
    if (!error && data && data.size > 0 && data.size <= DOC_LIMIT) {
      const ext = detectFile(new Uint8Array(await data.slice(0, 16).arrayBuffer()));
      if (ext && path.endsWith('.' + ext)) verified.add(path);
    }
  }
  return verified;
}
export async function recordAccess(admin: Admin, actor: string, action: string, subject: string) {
  const time = new Date().toISOString();
  const entry = JSON.stringify({ time, actor, action, subject });
  const { error } = await admin.storage
    .from(DOC_BUCKET)
    .upload('audit/' + time.slice(0, 10) + '/' + crypto.randomUUID(), Buffer.from(entry), {
      contentType: 'application/octet-stream',
    });
  return !error;
}
