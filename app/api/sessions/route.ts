import { NextRequest, NextResponse } from 'next/server';
import { relayManager } from '@/lib/server-runner';
import {
  validateBotConfigInput,
  validateDelaySeconds,
  validateMaxTurns,
} from '@/lib/session-validation';
import type { ChatTurnMessage } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function validateInitialMessages(raw: unknown): ChatTurnMessage[] {
  if (!Array.isArray(raw)) return [];
  const valid: ChatTurnMessage[] = [];
  for (let i = 0; i < Math.min(raw.length, 1000); i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const botId =
      m.botId === 'A' || m.botId === 'B' || m.botId === 'USER' ? m.botId : null;
    if (!botId) continue;
    const content = typeof m.content === 'string' ? m.content.slice(0, 60_000) : '';
    if (!content.trim()) continue;
    valid.push({
      id: typeof m.id === 'string' && m.id ? m.id.slice(0, 128) : `restored-${i + 1}`,
      botId,
      botName: typeof m.botName === 'string' ? m.botName.slice(0, 60) : 'Bot',
      model: typeof m.model === 'string' ? m.model.slice(0, 180) : '',
      provider:
        m.provider === 'openai-compatible' ||
        m.provider === 'anthropic' ||
        m.provider === 'user'
          ? m.provider
          : 'gemini',
      turnNumber: typeof m.turnNumber === 'number' ? m.turnNumber : 0,
      seq: typeof m.seq === 'number' ? m.seq : i + 1,
      targetBot:
        m.targetBot === 'A' || m.targetBot === 'B' || m.targetBot === 'next'
          ? m.targetBot
          : undefined,
      content,
      timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
    });
  }
  return valid;
}

export async function GET() {
  const sessions = relayManager.listSessions();
  return NextResponse.json({ sessions });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const data = body as Record<string, unknown>;
  const mode =
    data.mode === 'auto' || data.mode === 'step' || data.mode === 'create'
      ? data.mode
      : 'auto';

  const starterPrompt =
    typeof data.starterPrompt === 'string' && data.starterPrompt.trim().length > 0
      ? data.starterPrompt.trim().slice(0, 60_000)
      : '.';

  const sessionId =
    typeof data.sessionId === 'string' && data.sessionId.trim()
      ? data.sessionId.trim()
      : undefined;

  try {
    const botA = validateBotConfigInput(data.botA, 'A');
    const botB = validateBotConfigInput(data.botB, 'B');
    const delaySeconds = validateDelaySeconds(data.delaySeconds);
    const maxTurns = validateMaxTurns(data.maxTurns);
    const initialMessages = validateInitialMessages(data.initialMessages);

    const session = relayManager.createSession(
      {
        sessionId,
        starterPrompt,
        initialMessages,
        botA,
        botB,
        delaySeconds,
        maxTurns,
      },
      mode
    );

    return NextResponse.json({ session }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Invalid session configuration.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
