import test from 'node:test';
import assert from 'node:assert/strict';
import { detectFile, ownUpload, documentLink } from '../src/lib/document-policy';
import { paymentLabel } from '../src/lib/payment-state';
import { checkRefunds } from '../src/lib/transaction-checks';
import { guardedWithdrawal } from '../src/lib/withdrawal';

const uid = 'f27cc208-6935-4412-b7dc-514380712257';
test('documents are private paths scoped to a single uploader', () => {
  const path = 'uploads/' + uid + '/' + uid + '.pdf';
  assert(ownUpload(path, uid));
  assert(!ownUpload(path, crypto.randomUUID()));
  assert(!ownUpload('https://example.org/file.jpg', uid));
  assert.equal(documentLink('doctor', uid, 'https://example.org/file.jpg'), null);
  assert(documentLink('doctor', uid, path)?.startsWith('/api/documents?'));
  assert.equal(detectFile(Buffer.from('%PDF-1.7')), 'pdf');
  assert.equal(detectFile(Buffer.from('<svg/>')), null);
});
test('a cancelled reservation does not imply a successful refund', () => {
  assert.equal(
    paymentLabel({ status: 'cancelled', payment_status: 'paid', payment_method: '카드' }),
    '환불 확인 중',
  );
  assert.equal(
    paymentLabel({ status: 'cancelled', payment_status: 'canceled', payment_method: '카드' }),
    '결제취소',
  );
});
test('account deletion stops before writes if the customer has a transaction or lookup fails', async () => {
  for (const mode of ['reservation', 'points', 'failed']) {
    const admin = {
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          single: async () => ({ data: { points: 0 } }),
          limit: async () => ({
            error: mode === 'failed' ? {} : null,
            data: table === (mode === 'reservation' ? 'reservations' : 'point_history') ? [{ id: 1 }] : [],
          }),
        };
        return q;
      },
    };
    const response = await guardedWithdrawal(admin as never, uid, uid);
    assert.equal(response.status, mode === 'failed' ? 503 : 409);
  }
});
test('reconciliation leaves paid rows alone without matching provider proof', async () => {
  const q = {
    select: () => q,
    eq: () => q,
    gt: () => q,
    order: () => q,
    limit: async () => ({ data: [{ payment_key: null }] }),
  };
  assert.deepEqual(await checkRefunds({ from: () => q } as never), { confirmed: 0, pending: 1 });
});
