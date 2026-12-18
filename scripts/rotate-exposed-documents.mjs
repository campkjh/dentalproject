// 공개로 새어 나갔던 병원·의사 제출 서류(Vercel Blob 공개 URL)를 새 URL 로 옮기고 옛 blob 을 지운다.
//
// 왜: 0033 이전에는 anon 키(hospitals.submitted_documents, doctors.certifications)와 인증 없는 GET /api/upload?folder=hospital-docs 로
//     사업자등록증·개설신고증·의사 면허증·대표자 신분증 사본 URL 을 누구나 모을 수 있었다.
//     공개 blob URL 은 만료되지 않으므로, 이미 모아 간 URL 은 blob 자체를 지워야 무효가 된다.
//     새 URL 은 DB 의 서버 전용 자리(hospitals.submitted_documents — 0033 으로 비공개, doctor_documents — 서버 전용 표)에만 저장된다.
//
// 순서: (1) 코드 배포(READY: /api/upload 잠금 포함) → (2) 0033 실행 → (3) 이 스크립트(먼저 확인만, 그다음 --apply).
//       (1)(2) 전에 돌리면 새 URL 도 다시 노출된다.
//
// 실행(.env.local 에 NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BLOB_READ_WRITE_TOKEN 필요):
//   node scripts/rotate-exposed-documents.mjs                          # 확인만 — 아무것도 바꾸지 않는다
//   node scripts/rotate-exposed-documents.mjs --apply                  # 복사 → DB 갱신 → 옛 blob 삭제
//   node scripts/rotate-exposed-documents.mjs --apply --delete-orphans # 위 + DB 어디에도 연결되지 않은 hospital-docs/ blob
//                                                                      #   (하루 넘게 지난 것 — 신청하다 만 서류 등)도 삭제
// 옛 blob 삭제는 되돌릴 수 없다. 복사와 DB 갱신이 모두 성공한 URL 만 지운다. 이미 내려받아 간 사본은 회수할 수 없다.
import { randomUUID } from 'node:crypto';
import { config } from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { del, list, put } from '@vercel/blob';

config({ path: '.env.local' });
config();

const APPLY = process.argv.includes('--apply');
const DELETE_ORPHANS = process.argv.includes('--delete-orphans');
const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;
const DOC_PREFIX = 'hospital-docs/';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceKey) {
  console.error('Supabase 환경변수(NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) 누락');
  process.exit(1);
}
if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('BLOB_READ_WRITE_TOKEN 누락(Vercel 프로젝트 > Storage > Blob 의 토큰)');
  process.exit(1);
}

const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function isBlobUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value.trim()).hostname.endsWith('.blob.vercel-storage.com');
  } catch {
    return false;
  }
}

function pathOf(value) {
  try {
    return new URL(value).pathname;
  } catch {
    return String(value);
  }
}

function extensionOf(value) {
  const last = pathOf(value).split('/').pop() ?? '';
  const ext = last.includes('.') ? last.split('.').pop() : '';
  return (ext ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
}

async function readAll(table, columns) {
  const rows = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await sb.from(table).select(columns).order('id').range(from, from + pageSize - 1);
    if (error) throw new Error(`${table} 읽기 실패: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function listDocumentBlobs() {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: DOC_PREFIX, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return blobs;
}

async function deleteInChunks(urls) {
  for (let i = 0; i < urls.length; i += 100) {
    await del(urls.slice(i, i + 100));
  }
}

async function main() {
  // 0033 이 먼저 돌아야 한다 — doctor_documents 표가 있고 doctors.certifications 에 URL 이 없어야 한다
  const probe = await sb.from('doctor_documents').select('id').limit(1);
  if (probe.error) {
    console.error('doctor_documents 표를 읽지 못했습니다 — 0033 을 먼저 실행하세요:', probe.error.message);
    process.exit(1);
  }
  const doctors = await readAll('doctors', 'id, certifications');
  const leftover = doctors.filter((d) => (d.certifications ?? []).some((c) => typeof c === 'string' && /^\s*https?:\/\//i.test(c)));
  if (leftover.length > 0) {
    console.error(`doctors.certifications 에 서류 URL 이 ${leftover.length}행 남아 있습니다 — 0033 을 먼저(다시) 실행하세요.`);
    process.exit(1);
  }

  const hospitals = (await readAll('hospitals', 'id, name, submitted_documents'))
    .filter((h) => h.submitted_documents && typeof h.submitted_documents === 'object' && !Array.isArray(h.submitted_documents));
  const doctorDocs = await readAll('doctor_documents', 'id, doctor_id, kind, url');

  const oldUrls = new Set();
  for (const h of hospitals) {
    for (const value of Object.values(h.submitted_documents)) {
      if (isBlobUrl(value)) oldUrls.add(value.trim());
    }
  }
  for (const d of doctorDocs) {
    if (isBlobUrl(d.url)) oldUrls.add(d.url.trim());
  }

  console.log(`서류가 있는 병원 ${hospitals.length}곳, 의사 서류 ${doctorDocs.length}건 — 새 URL 로 옮길 blob ${oldUrls.size}개`);
  for (const u of oldUrls) console.log(`  - ${pathOf(u)}`);

  const moved = new Map(); // 옛 URL → 새 URL
  const deleted = new Set();

  if (APPLY) {
    // 1) 복사
    for (const oldUrl of oldUrls) {
      try {
        const res = await fetch(oldUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = Buffer.from(await res.arrayBuffer());
        const contentType = res.headers.get('content-type') || undefined;
        const blob = await put(`${DOC_PREFIX}${randomUUID()}.${extensionOf(oldUrl)}`, body, {
          access: 'public',
          addRandomSuffix: true,
          contentType,
        });
        moved.set(oldUrl, blob.url);
      } catch (error) {
        console.error(`! 복사 실패(그대로 둠): ${pathOf(oldUrl)} — ${error instanceof Error ? error.message : error}`);
      }
    }

    // 2) DB 갱신 — 갱신에 실패한 행이 가리키는 옛 URL 은 지우지 않는다
    const keep = new Set();
    for (const h of hospitals) {
      let changed = false;
      const next = {};
      for (const [title, value] of Object.entries(h.submitted_documents)) {
        const key = typeof value === 'string' ? value.trim() : value;
        if (typeof key === 'string' && moved.has(key)) {
          next[title] = moved.get(key);
          changed = true;
        } else {
          next[title] = value;
        }
      }
      if (!changed) continue;
      const { error } = await sb.from('hospitals').update({ submitted_documents: next }).eq('id', h.id);
      if (error) {
        console.error(`! 병원 ${h.name ?? h.id} 서류 갱신 실패: ${error.message}`);
        for (const value of Object.values(h.submitted_documents)) if (typeof value === 'string') keep.add(value.trim());
      }
    }
    for (const d of doctorDocs) {
      const key = typeof d.url === 'string' ? d.url.trim() : '';
      if (!moved.has(key)) continue;
      const { error } = await sb.from('doctor_documents').update({ url: moved.get(key) }).eq('id', d.id);
      if (error) {
        console.error(`! 의사 서류 ${d.id} 갱신 실패: ${error.message}`);
        keep.add(key);
      }
    }

    // 3) 옛 blob 삭제
    const deletable = [...moved.keys()].filter((u) => !keep.has(u));
    await deleteInChunks(deletable);
    for (const u of deletable) deleted.add(u);
    console.log(`옮김 ${moved.size}개, 옛 blob 삭제 ${deletable.length}개, 남겨 둠 ${oldUrls.size - deletable.length}개`);
  }

  // 4) DB 어디에도 연결되지 않은 서류 blob(신청하다 만 서류 등) — 예전 GET /api/upload 로 목록이 공개돼 있었다
  const referenced = new Set([...moved.values(), ...[...oldUrls].filter((u) => !deleted.has(u))]);
  const now = Date.now();
  const orphans = (await listDocumentBlobs()).filter((b) => (
    !referenced.has(b.url)
    && !deleted.has(b.url)
    && now - new Date(b.uploadedAt).getTime() >= ORPHAN_MIN_AGE_MS
  ));
  console.log(`DB 에 연결되지 않은 ${DOC_PREFIX} blob(하루 넘게 지난 것) ${orphans.length}개`);
  for (const b of orphans) console.log(`  - ${b.pathname} (${new Date(b.uploadedAt).toISOString()})`);
  if (APPLY && DELETE_ORPHANS && orphans.length > 0) {
    await deleteInChunks(orphans.map((b) => b.url));
    console.log(`연결되지 않은 서류 blob ${orphans.length}개 삭제`);
  } else if (orphans.length > 0) {
    console.log('  → 지우려면 --apply --delete-orphans 로 다시 실행하세요.');
  }

  if (!APPLY) console.log('\n확인만 했습니다. 실제로 옮기고 지우려면 --apply 를 붙여 다시 실행하세요.');
  console.log('\n참고: 이미 내려받아 간 사본은 회수할 수 없습니다. 대표자 신분증 사본(주민등록번호)이 포함돼 있으므로');
  console.log('      개인정보 유출 통지·신고 의무(개인정보 보호법 제34조) 해당 여부를 운영 책임자가 확인하세요.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
