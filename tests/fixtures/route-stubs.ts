/** 서버 API 테스트에서 DB·로그인·알림을 대신하는 가짜. tests/reservation-routes.test.ts 가 쓴다. */
export type Row = Record<string, unknown>;

export const state = {
  user: 'customer',
  manager: false,
  /** 로그인한 사람이 관리자인지, 관리자 계정들 */
  isAdmin: false,
  admins: [] as string[],
  noticeFails: false,
  /** 예약 표에 있는 예약. 여러 건이 필요한 테스트만 more 에 더 넣는다 */
  row: {} as Row,
  more: [] as Row[],
  notices: [] as Row[],
  reviews: 0,
};

const others = (table: string): Row | null => {
  if (table === 'hospitals') return { owner_id: 'owner', name: '테스트병원' };
  if (table === 'products') return { hospital_id: state.row.hospital_id, title: '시술' };
  if (table === 'profiles') return { is_admin: state.isAdmin, name: '고객' };
  return null;
};

/** 'id, hospital:hospitals (name)' → ['id', 'hospital']. 진짜 DB처럼 고른 칸만 돌려줘야 빠뜨린 칸이 테스트에서 드러난다 */
const columnsOf = (list: string) => list.replace(/\([^)]*\)/g, '').split(',').map((column) => column.trim().split(':')[0].trim());

function from(table: string) {
  let patch: Row | null = null;
  let columns = ['*'];
  const filters: ((row: Row) => boolean)[] = [];
  const profiles: Row[] = [...state.admins.map((id) => ({ id, is_admin: true })), { id: 'customer', is_admin: false }];
  const table_rows = () => (table === 'reservations' ? [state.row, ...state.more] : table === 'profiles' ? profiles : []);
  const matching = () => table_rows().filter((row) => filters.every((filter) => filter(row)));
  const pick = (row: Row): Row => (columns.includes('*') ? { ...row } : Object.fromEntries(columns.filter((column) => column in row).map((column) => [column, row[column]])));
  const run = () => {
    const rows = matching();
    if (patch) rows.forEach((row) => Object.assign(row, patch));
    return rows.map(pick);
  };
  const where = (filter: (row: Row) => boolean) => {
    filters.push(filter);
    return query;
  };
  const query = {
    select: (list = '*') => {
      columns = columnsOf(list);
      return query;
    },
    insert: async () => ({ error: null }),
    limit: () => query,
    order: () => query,
    lt: (column: string, value: string) => where((row) => String(row[column] ?? '') < value),
    gt: (column: string, value: number) => where((row) => (row[column] as number) > value),
    gte: (column: string, value: string) => where((row) => String(row[column] ?? '') >= value),
    eq: (column: string, value: unknown) => where((row) => row[column] === value),
    neq: (column: string, value: unknown) => where((row) => row[column] !== value),
    is: (column: string, value: unknown) => where((row) => (row[column] ?? null) === value),
    in: (column: string, values: unknown[]) => where((row) => values.includes(row[column])),
    update: (next: Row) => {
      patch = next;
      return query;
    },
    maybeSingle: async () => ({ data: table === 'reservations' ? (run()[0] ?? null) : others(table), error: null }),
    then: (done: (value: { data: Row[]; error: null; count: number }) => unknown) => {
      const rows = run();
      return Promise.resolve({ data: rows, error: null, count: rows.length } as const).then(done);
    },
  };
  return query;
}

const client = {
  from,
  auth: { getClaims: async () => ({data:{claims:{sub:state.user,aal:'aal1',session_id:'test-session'}}}), getUser: async () => ({ data: { user: { id: state.user } } }) },
  storage: { from: () => ({ upload: async () => ({ error: null }), list: async () => ({ data: [] }), remove: async () => ({}) }) },
  rpc: async () => {
    state.reviews += 1;
    return { data: { id: 'review' }, error: null };
  },
};

// 'next/server' — after 는 요청 밖에서 부르면 던진다
export { NextResponse } from 'next/server';
export const after = (task: () => unknown) => void task();
// '@/lib/supabase/server'
export const createClient = async () => client;
export const createAdminClient = async () => client;
// '@/lib/owned-hospital'
export const canManageHospital = async () => state.manager;
// '@/lib/db/reservation-status'
export const cancelExpiredPendingReservations = async () => [];
export const completePastConfirmedReservations = async () => [];
export const reconcileCancelledPayments = async () => 0;
// '@/lib/realtime/server'
export const broadcastReservationChange = async () => {};
// '@/lib/push/delivery'
export const writeNotifications = async (notices: Row | Row[], upsert?: { onConflict: string; ignoreDuplicates: boolean }) => {
  if (state.noticeFails) return { data: null, error: { message: '저장 실패' } };
  // 같은 번호가 이미 있으면 그냥 넣기는 전체가 실패하고, 중복 무시로 넣으면 새것만 들어간다
  const added: Row[] = [];
  for (const notice of [notices].flat()) {
    const repeated = Boolean(notice.id) && [...state.notices, ...added].some((old) => old.id === notice.id);
    if (repeated && !upsert?.ignoreDuplicates) return { data: null, error: { message: 'duplicate key' } };
    if (!repeated) added.push(notice);
  }
  state.notices.push(...added);
  return { data: added, error: null };
};
export const flushNativePush = async () => {};
// '@/lib/identity'
export const identityRequiredResponse = async () => null;
