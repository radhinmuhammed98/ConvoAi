import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { relayManager } from '@/lib/server-runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAuthorized(req: NextRequest): boolean {
  const configured = process.env.CRON_SECRET?.trim();
  if (!configured) return true;

  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const altHeader = (req.headers.get('x-cron-secret') || '').trim();
  const candidate = bearer || altHeader;
  if (!candidate) return false;

  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleTick(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const holdParam = req.nextUrl.searchParams.get('holdMs');
  const parsedHold =
    holdParam !== null && Number.isFinite(Number(holdParam))
      ? Math.max(0, Math.min(20_000, Number(holdParam)))
      : 6_000;

  const result = await relayManager.tickCloudSessions({ holdMs: parsedHold });
  return NextResponse.json({ ok: true, ...result });
}

export async function GET(req: NextRequest) {
  return handleTick(req);
}

export async function POST(req: NextRequest) {
  return handleTick(req);
}
