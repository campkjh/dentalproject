import assert from 'node:assert/strict';
import test from 'node:test';
import { safeNextPath } from '../src/components/auth/kakao-login';
import { safeNextPath as identityNextPath } from '../src/lib/identity-shared';
import { CUSTOMER_RESERVATION_SELECT } from '../src/lib/db/reservations';

const OUTSIDE = ['//evil.com', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', '\t//evil.com', '/\r//evil.com', '/.//evil.com', '/x/..//evil.com', '/%2e//evil.com', '/%2E%2e//evil.com', '@evil.com', '.evil.com', 'https://evil.com', 'javascript:alert(1)'];

test('로그인 뒤 다른 사이트로 넘어가는 주소는 받지 않는다', () => {
  for (const next of OUTSIDE) {
    assert.equal(safeNextPath(next), null, JSON.stringify(next));
    assert.equal(identityNextPath(next), '/', JSON.stringify(next));
    assert.equal(new URL(`https://my-doc.co.kr${identityNextPath(next)}`).origin, 'https://my-doc.co.kr');
  }
});

test('같은 사이트 경로는 그대로, 로그인 화면으로 되돌아가는 주소는 막는다', () => {
  for (const next of ['/', '/partner', '/booking?productId=1&x=%2F', '/verify-identity?next=%2F', '/login-help', '/a//b', '/hospital/detail/%EB%B3%91%EC%9B%90?tab=1#x', '/search?q=../..//x']) assert.equal(safeNextPath(next), next);
  for (const next of ['/login', '/login?next=/', '/login/x', '', null, undefined]) assert.equal(safeNextPath(next), null);
});

test('고객에게 주는 예약에는 병원 메모가 없다', () => {
  assert.doesNotMatch(CUSTOMER_RESERVATION_SELECT, /\bmemo\b|\*/);
});
