import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 후기에 작성자 이름을 붙인다. 회원 표는 본인 행만 직접 읽을 수 있어서(0034) 이름만 서버 권한으로 가져온다.
 * admin 은 서버 권한 클라이언트여야 하고, rows 는 이미 볼 수 있는지 확인한 행이어야 한다.
 */
export async function withAuthorNames<T extends { author_id: string }>(admin: SupabaseClient, rows: T[]) {
  const ids = [...new Set(rows.map((row) => row.author_id))];
  const { data } = ids.length ? await admin.from('profiles').select('id, name').in('id', ids) : { data: [] };
  const names = new Map((data ?? []).map((profile) => [profile.id as string, profile.name as string]));
  return rows.map((row) => ({ ...row, author: { name: names.get(row.author_id) } }));
}
