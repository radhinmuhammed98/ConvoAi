import { NextRequest, NextResponse } from 'next/server';
import { relayManager } from '@/lib/server-runner';
import {
  validateBotConfigInput,
  validateDelaySeconds,
  validateMaxTurns,
} from '@/lib/session-validation';
import type { InterventionTarget } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, context: RouteContext) {
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid control payload.' }, { status: 400 });
  }

  const data = body as Record<string, unknown>;
  const action = data.action;

  if (action === 'stop') {
    const stopped = relayManager.stopLoop(id);
    if (!stopped) {
      return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
    }
    return NextResponse.json({ session: stopped });
  }

  if (action === 'intervene') {
    const content = typeof data.content === 'string' ? data.content.trim() : '';
    if (!content) {
      return NextResponse.json(
        { error: 'Please enter a direction or message to intervene.' },
        { status: 400 }
      );
    }

    const targetBot: InterventionTarget =
      data.targetBot === 'A' || data.targetBot === 'B' || data.targetBot === 'next'
        ? data.targetBot
        : 'next';

    const mode =
      data.mode === 'step' || data.mode === 'inject' || data.mode === 'auto'
        ? data.mode
        : 'auto';

    try {
      const botA = validateBotConfigInput(data.botA, 'A');
      const botB = validateBotConfigInput(data.botB, 'B');
      const delaySeconds = validateDelaySeconds(data.delaySeconds);
      const maxTurns = validateMaxTurns(data.maxTurns);

      const session = relayManager.interveneSession(id, {
        content,
        targetBot,
        botA,
        botB,
        delaySeconds,
        maxTurns,
        mode,
      });
      if (!session) {
        return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
      }
      return NextResponse.json({ session });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Invalid intervention payload.';
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  if (action === 'start' || action === 'resume' || action === 'step') {
    try {
      const botA = validateBotConfigInput(data.botA, 'A');
      const botB = validateBotConfigInput(data.botB, 'B');
      const delaySeconds = validateDelaySeconds(data.delaySeconds);
      const maxTurns = validateMaxTurns(data.maxTurns);

      const session = relayManager.startLoop(
        id,
        botA,
        botB,
        delaySeconds,
        maxTurns,
        action !== 'step'
      );
      if (!session) {
        return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
      }
      return NextResponse.json({ session });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Invalid bot configuration.';
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  return NextResponse.json(
    { error: 'Unsupported action. Expected start, resume, step, intervene, or stop.' },
    { status: 400 }
  );
}
