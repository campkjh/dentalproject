/** 서버 API 테스트에서 DB·로그인·알림을 대신하는 가짜. tests/reservation-routes.test.ts 가 쓴다. */
export type Row = Record<string, unknown>;

export const state = {
  user: 'customer',
  manager: false,
  /** 예약 표에 있는 단 하나의 예약 */
  row: {} as Row,
  notices: [] as Row[],
  reviews: 0,
};

const others = (table: string): Row | null => {
  if (table === 'hospitals') return { owner_id: 'owner', name: '테스트병원' };
  if (table === 'products') return { hospital_id: state.row.hospital_id, title: '시술' };
  if (table === 'profiles') return { is_admin: false, name: '고객' };
  return null;
};

function from(table: string) {
  let patch: Row | null = null;
  const filters: ((row: Row) => boolean)[] = [];
  const matches = () => filters.every((filter) => filter(state.row));
  const where = (filter: (row: Row) => boolean) => {
    filters.push(filter);
    return query;
  };
  const query = {
    select: () => query,
    limit: () => query,
    eq: (column: string, value: unknown) => where((row) => row[column] === value),
    neq: (column: string, value: unknown) => where((row) => row[column] !== value),
    is: (column: string, value: unknown) => where((row) => (row[column] ?? null) === value),
    in: (column: string, values: unknown[]) => where((row) => values.includes(row[column])),
    update: (next: Row) => {
      patch = next;
      return query;
    },
    maybeSingle: async () => ({ data: table === 'reservations' ? (matches() ? { ...state.row } : null) : others(table), error: null }),
    then: (done: (value: { data: Row[]; error: null }) => unknown) => {
      const hit = table === 'reservations' && patch !== null && matches();
      if (hit) Object.assign(state.row, patch);
      return Promise.resolve({ data: hit ? [{ id: state.row.id }] : [], error: null }).then(done);
    },
  };
  return query;
}

const client = {
  from,
  auth: { getUser: async () => ({ data: { user: { id: state.user } } }) },
  rpc: async () => {
    state.reviews += 1;
    return { data: { id: 'review' }, error: null };
  },
};

// '@/lib/supabase/server'
export const createClient = async () => client;
export const createAdminClient = async () => client;
// '@/lib/owned-hospital'
export const canManageHospital = async () => state.manager;
// '@/lib/db/reservation-status'
export const cancelExpiredPendingReservations = async () => [];
export const completePastConfirmedReservations = async () => [];
// '@/lib/realtime/server'
export const broadcastReservationChange = async () => {};
// '@/lib/push/delivery'
export const writeNotifications = async (notices: Row | Row[]) => {
  state.notices.push(...[notices].flat());
};
// '@/lib/identity'
export const identityRequiredResponse = async () => null;
