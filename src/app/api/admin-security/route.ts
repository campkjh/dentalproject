import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { auditEvent, denial, isOwner, verifiedSession } from '@/lib/admin-security';

export const dynamic = 'force-dynamic';
async function principal() {
  const sb = await createClient();
  const {
    data: { user },
    error,
  } = await sb.auth.getUser();
  if (error || !user) return null;
  const { data } = await sb.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  return data?.is_admin ? { sb, user } : null;
}
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  const who = await principal();
  if (!who) return denial(403);
  const { sb, user } = who;
  const session = await verifiedSession(sb, user.id);
  if (!session) return NextResponse.json({ verified: false }, { headers });
  const admin = await createAdminClient();
  const sessionKey = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  if (!(await auditEvent(admin, user.id, 'login', sessionKey))) return denial(503);
  const owner = await isOwner(admin, user.id);
  if (!owner) return NextResponse.json({ verified: true, owner, alerts: [] }, { headers });
  const { data, error } = await admin
    .from('admin_security_events')
    .select('created_at,actor,alert')
    .not('alert', 'is', null)
    .gte('created_at', new Date(Date.now() - 86400000).toISOString())
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) return denial(503);
  return NextResponse.json(
    { verified: true, owner, alerts: data?.map((a) => ({ ...a, actor: a.actor.slice(0, 8) })) },
    { headers },
  );
}

export async function POST(req: Request) {
  if (req.headers.get('content-type') !== 'application/json') return denial(403);
  const who = await principal();
  if (!who) return denial(403);
  const admin = await createAdminClient();
  if (!(await auditEvent(admin, who.user.id, 'mfa.failed', 'verification'))) return denial(503);
  return NextResponse.json({ ok: true }, { headers });
}
