import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { verifiedSession, auditEvent, isOwner } from '../src/lib/admin-security';

test('all admin route handlers authorize before their first operation', () => {
  const base = 'src/app/api/admin/';
  const routes = readdirSync(base, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('route.ts'));
  assert(routes.length >= 20);
  for (const f of routes) {
    const body = readFileSync(base + f, 'utf8');
    const methods = [...body.matchAll(/export async function (GET|POST|PUT|DELETE|PATCH)\([^)]*\)\s*\{/g)];
    assert(methods.length > 0);
    for (const m of methods) {
      const first = body.slice(m.index! + m[0].length).trimStart();
      assert(first.startsWith("const denied = await adminGuard('" + f.slice(0, -9) + "', '" + m[1] + "');"), f);
      assert.match(first, /^const denied = [^;]+;\s*if \(denied\) return denied;/);
    }
  }
});
test('accepts a standard authenticated admin session while rejecting invalid claims', async () => {
  for (const [sub, aal, sid, error, expected] of [
    ['a', 'aal1', 'session', null, 'session'],
    ['a', null, 'session', null, null],
    ['b', 'aal1', 'session', null, null],
    ['a', 'aal1', '', null, null],
    ['a', 'aal1', 'session', true, null],
    ['b', 'aal2', 'session', null, null],
    ['a', 'aal2', '', null, null],
    ['a', 'aal2', 'session', true, null],
    ['a', 'aal2', 'session', null, 'session'],
  ]) {
    const sb = { auth: { getClaims: async () => ({ data: { claims: { sub, aal, session_id: sid } }, error }) } };
    assert.equal(await verifiedSession(sb as never, 'a'), expected);
  }
});
test('failed logging and owner lookup do not authorize access', async () => {
  const sb = {
    from: () => ({
      insert: () => ({ error: { code: '42501' } }),
      select: () => ({ eq: () => ({ maybeSingle: () => ({ error: true, data: null }) }) }),
    }),
  };
  assert.equal(await auditEvent(sb as never, 'a', 'admin.read', 'payments'), false);
  assert.equal(await isOwner(sb as never, 'a'), false);
});
