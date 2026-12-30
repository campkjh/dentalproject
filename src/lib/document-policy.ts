export const DOC_BUCKET = 'mydoc-private-docs';
export const DOC_LIMIT = 25 * 1024 * 1024;
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const uploaded = new RegExp('^uploads/(' + uuid + ')/' + uuid + '[.](jpg|png|webp|pdf)$');
const migrated = /^legacy\/[a-f0-9]{64}\.(jpeg|jpg|png|webp|pdf|svg)$/;

export function ownUpload(path: unknown, userId: string): path is string {
  return typeof path === 'string' && uploaded.exec(path)?.[1] === userId;
}
export function documentLink(scope: 'doctor' | 'hospital', id: string, path: unknown) {
  if (typeof path !== 'string' || !(uploaded.test(path) || migrated.test(path))) return null;
  return '/api/documents?' + new URLSearchParams({ scope, id, file: path.split('/').pop()! });
}

export function detectFile(bytes: Uint8Array) {
  const at = (s: string, pos = 0) => [...s].every((c, i) => bytes[pos + i] === c.charCodeAt(0));
  if (at('%PDF-')) return 'pdf';
  if (at('\x89PNG\r\n\x1a\n')) return 'png';
  if (at('\xff\xd8\xff')) return 'jpg';
  if (at('RIFF') && at('WEBP', 8)) return 'webp';
  if (at('GIF87a') || at('GIF89a')) return 'gif';
  if (at('ftyp', 4)) {
    if (at('avif', 8) || at('avis', 8)) return 'avif';
    if (at('heic', 8) || at('heix', 8)) return 'heic';
    if (at('mif1', 8) || at('msf1', 8)) return 'heif';
  }
  return null;
}
