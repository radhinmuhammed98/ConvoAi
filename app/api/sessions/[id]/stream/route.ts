import { NextRequest } from 'next/server';
import { relayManager } from '@/lib/server-runner';
import type { ServerSession } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Strips raw internal Gemini steps before pushing SSE snapshots to the browser
 * to keep live updates lightweight even over hundreds of turns.
 */
function toStreamPayload(session: ServerSession) {
  return {
    ...session,
    messages: session.messages.map((m) => ({
      id: m.id,
      botId: m.botId,
      botName: m.botName,
      model: m.model,
      provider: m.provider,
      content: m.content,
      turnNumber: m.turnNumber,
      seq: m.seq,
      ...(m.targetBot ? { targetBot: m.targetBot } : {}),
      timestamp: m.timestamp,
    })),
  };
}

export async function GET(req: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const initial = relayManager.getSession(id);
  if (!initial) {
    return new Response(JSON.stringify({ error: 'Session not found.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      sendEvent('session', toStreamPayload(initial));

      const unsubscribe = relayManager.subscribe(id, (updated) => {
        if (!updated) {
          sendEvent('deleted', { id });
          cleanup();
          return;
        }
        sendEvent('session', toStreamPayload(updated));
      });

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          cleanup();
        }
      }, 15_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      req.signal.addEventListener('abort', cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
