import { NextRequest, NextResponse } from 'next/server';
import { invokeLlm, LlmCallError } from '@/lib/llm-client';
import type { ProviderType, RoleMappedMessage } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_MESSAGES = 200;
const MAX_CONTENT_LENGTH = 60_000;
const MAX_SYSTEM_PROMPT_LENGTH = 20_000;

interface ChatProxyRequest {
  provider: ProviderType;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  systemPrompt?: string;
  messages: RoleMappedMessage[];
}

function validatePayload(body: unknown): ChatProxyRequest {
  if (!body || typeof body !== 'object') {
    throw new Error('Invalid request payload.');
  }

  const data = body as Record<string, unknown>;
  const provider = data.provider;
  if (
    provider !== 'gemini' &&
    provider !== 'anthropic' &&
    provider !== 'openai-compatible'
  ) {
    throw new Error(
      'Unsupported provider. Choose Google Gemini, Anthropic, or OpenAI-Compatible.'
    );
  }

  const model = typeof data.model === 'string' ? data.model.trim() : '';
  if (!model || model.length > 180) {
    throw new Error('A valid model name is required.');
  }

  const systemPrompt =
    typeof data.systemPrompt === 'string'
      ? data.systemPrompt.trim().slice(0, MAX_SYSTEM_PROMPT_LENGTH)
      : '';

  const baseUrl = typeof data.baseUrl === 'string' ? data.baseUrl.trim() : '';
  const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';

  if (!Array.isArray(data.messages) || data.messages.length === 0) {
    throw new Error('At least one conversation message is required.');
  }
  if (data.messages.length > MAX_MESSAGES) {
    throw new Error(
      `Conversation exceeded the maximum supported history of ${MAX_MESSAGES} messages.`
    );
  }

  const messages: RoleMappedMessage[] = data.messages.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new Error('Invalid message entry in conversation history.');
    }
    const m = item as Record<string, unknown>;
    if (m.role !== 'user' && m.role !== 'assistant') {
      throw new Error('Each message must have role "user" or "assistant".');
    }
    if (typeof m.content !== 'string' || !m.content.trim()) {
      throw new Error('Message content must be a non-empty string.');
    }
    return {
      role: m.role,
      content: m.content.slice(0, MAX_CONTENT_LENGTH),
      geminiSteps: Array.isArray(m.geminiSteps) ? m.geminiSteps : undefined,
    };
  });

  return {
    provider,
    model,
    baseUrl,
    apiKey,
    systemPrompt,
    messages,
  };
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  let payload: ChatProxyRequest;
  try {
    payload = validatePayload(body);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Invalid request.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    const result = await invokeLlm(payload);
    return NextResponse.json(result);
  } catch (err: unknown) {
    if (err instanceof LlmCallError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : 'LLM request failed.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
