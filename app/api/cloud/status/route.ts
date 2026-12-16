import { NextResponse } from 'next/server';
import { relayManager } from '@/lib/server-runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(relayManager.getCloudStatus());
}
