import { GoogleGenAI } from '@google/genai';
import { validateAndBuildChatEndpoint } from '@/lib/url-guard';
import type { ProviderType, RoleMappedMessage } from '@/lib/types';

export interface LlmCallRequest {
  provider: ProviderType;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  systemPrompt?: string;
  messages: RoleMappedMessage[];
  signal?: AbortSignal;
}

export interface LlmCallResult {
  content: string;
  geminiSteps?: unknown[];
}

export class LlmCallError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'LlmCallError';
    this.status = status;
  }
}

const MAX_CONTEXT_MESSAGES = 80;
const MAX_CONTENT_LENGTH = 60_000;
const MAX_SYSTEM_PROMPT_LENGTH = 20_000;

export function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[redacted-key]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[redacted-key]')
    .replace(/gsk_[0-9A-Za-z\-_]{16,}/g, '[redacted-key]')
    .slice(0, 600);
}

/**
 * Keeps the most recent window of messages while ensuring the sequence
 * always starts with a "user" turn and strictly alternates user/assistant.
 * This lets endless conversations run indefinitely without exceeding token limits.
 */
function trimContextWindow(messages: RoleMappedMessage[]): RoleMappedMessage[] {
  if (messages.length <= MAX_CONTEXT_MESSAGES) {
    return messages;
  }
  let sliced = messages.slice(-MAX_CONTEXT_MESSAGES);
  while (sliced.length > 1 && sliced[0].role !== 'user') {
    sliced = sliced.slice(1);
  }
  return sliced;
}

async function callGemini(req: LlmCallRequest): Promise<LlmCallResult> {
  const effectiveApiKey =
    (req.apiKey && req.apiKey.trim()) || process.env.GEMINI_API_KEY?.trim() || '';
  if (!effectiveApiKey) {
    throw new LlmCallError(
      'No Gemini API key available. Enter an API key for this bot in the configuration panel, or configure GEMINI_API_KEY in workspace secrets.',
      400
    );
  }

  const ai = new GoogleGenAI({
    apiKey: effectiveApiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const windowed = trimContextWindow(req.messages);
  const systemPrompt = req.systemPrompt?.trim().slice(0, MAX_SYSTEM_PROMPT_LENGTH) || '';

  const input =
    windowed.length === 1 && windowed[0].role === 'user'
      ? windowed[0].content.slice(0, MAX_CONTENT_LENGTH)
      : windowed.flatMap((msg) => {
          if (msg.role === 'user') {
            return [
              {
                type: 'user_input' as const,
                content: [
                  { type: 'text' as const, text: msg.content.slice(0, MAX_CONTENT_LENGTH) },
                ],
              },
            ];
          }
          if (msg.geminiSteps && msg.geminiSteps.length > 0) {
            return msg.geminiSteps as Array<Record<string, unknown>>;
          }
          return [
            {
              type: 'model_output' as const,
              content: [
                { type: 'text' as const, text: msg.content.slice(0, MAX_CONTENT_LENGTH) },
              ],
            },
          ];
        });

  try {
    const interaction = await ai.interactions.create(
      {
        model: req.model,
        input: input as Parameters<typeof ai.interactions.create>[0]['input'],
        ...(systemPrompt ? { system_instruction: systemPrompt } : {}),
        store: false,
      },
      req.signal ? { signal: req.signal } : undefined
    );

    let text = interaction.output_text?.trim() ?? '';

    if (!text && Array.isArray(interaction.steps)) {
      text = interaction.steps
        .filter((step) => step.type === 'model_output')
        .flatMap((step) => ('content' in step && Array.isArray(step.content) ? step.content : []))
        .filter(
          (block): block is { type: 'text'; text: string } =>
            typeof block === 'object' &&
            block !== null &&
            'type' in block &&
            block.type === 'text' &&
            'text' in block &&
            typeof block.text === 'string'
        )
        .map((block) => block.text)
        .join('')
        .trim();
    }

    if (!text) {
      throw new LlmCallError(`Model "${req.model}" returned an empty response.`, 502);
    }

    return {
      content: text,
      geminiSteps: interaction.steps ?? [],
    };
  } catch (err: unknown) {
    if (err instanceof LlmCallError) throw err;
    if (req.signal?.aborted) {
      throw new LlmCallError('Request stopped by user.', 499);
    }
    const rawMsg = err instanceof Error ? err.message : 'Gemini API request failed.';
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 502;
    throw new LlmCallError(
      `Gemini error: ${sanitizeErrorMessage(rawMsg)}`,
      status >= 400 && status < 600 ? status : 502
    );
  }
}

async function callOpenAICompatible(req: LlmCallRequest): Promise<LlmCallResult> {
  const apiKey = req.apiKey?.trim() || '';
  if (!apiKey) {
    throw new LlmCallError('API key is required for OpenAI-compatible endpoints.', 400);
  }

  let validated: { endpointUrl: string; hostname: string };
  try {
    validated = await validateAndBuildChatEndpoint(req.baseUrl || '');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Invalid Base URL.';
    throw new LlmCallError(message, 400);
  }

  const windowed = trimContextWindow(req.messages);
  const systemPrompt = req.systemPrompt?.trim().slice(0, MAX_SYSTEM_PROMPT_LENGTH) || '';

  const openAIMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  if (systemPrompt) {
    openAIMessages.push({ role: 'system', content: systemPrompt });
  }
  for (const msg of windowed) {
    openAIMessages.push({
      role: msg.role,
      content: msg.content.slice(0, MAX_CONTENT_LENGTH),
    });
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (validated.hostname === 'openrouter.ai' || validated.hostname.endsWith('.openrouter.ai')) {
    headers['X-Title'] = 'Relay Dual-LLM Chat';
    if (process.env.APP_URL) {
      headers['HTTP-Referer'] = process.env.APP_URL;
    }
  }

  const timeoutSignal = AbortSignal.timeout(45_000);
  const combinedSignal = req.signal
    ? AbortSignal.any([req.signal, timeoutSignal])
    : timeoutSignal;

  try {
    const upstream = await fetch(validated.endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: req.model,
        messages: openAIMessages,
      }),
      redirect: 'error',
      signal: combinedSignal,
    });

    const rawText = await upstream.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    if (!upstream.ok) {
      let detail = `HTTP ${upstream.status} ${upstream.statusText}`;
      if (
        parsed &&
        typeof parsed.error === 'object' &&
        parsed.error !== null &&
        'message' in parsed.error
      ) {
        const errMessage = (parsed.error as { message?: unknown }).message;
        if (typeof errMessage === 'string' && errMessage.trim()) {
          detail = errMessage.trim();
        }
      } else if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
        detail = parsed.message.trim();
      } else if (rawText.trim()) {
        detail = rawText.trim().slice(0, 240);
      }

      throw new LlmCallError(
        sanitizeErrorMessage(detail),
        upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
      );
    }

    const choices = parsed?.choices;
    const firstChoice = Array.isArray(choices)
      ? (choices[0] as Record<string, unknown> | undefined)
      : undefined;
    const messageObj = firstChoice?.message as Record<string, unknown> | undefined;
    const rawContent = messageObj?.content;

    let content = '';
    if (typeof rawContent === 'string') {
      content = rawContent.trim();
    } else if (Array.isArray(rawContent)) {
      content = rawContent
        .map((part) =>
          typeof part === 'object' &&
          part !== null &&
          'text' in part &&
          typeof part.text === 'string'
            ? part.text
            : ''
        )
        .join('')
        .trim();
    }

    if (!content) {
      throw new LlmCallError(
        `Provider returned an empty message for model "${req.model}".`,
        502
      );
    }

    return { content };
  } catch (err: unknown) {
    if (err instanceof LlmCallError) throw err;
    if (req.signal?.aborted) {
      throw new LlmCallError('Request stopped by user.', 499);
    }
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new LlmCallError(
        'Request timed out after 45 seconds waiting for the LLM provider.',
        504
      );
    }
    const rawMsg =
      err instanceof Error ? err.message : 'Failed to connect to the provider endpoint.';
    throw new LlmCallError(sanitizeErrorMessage(rawMsg), 502);
  }
}

export async function invokeLlm(req: LlmCallRequest): Promise<LlmCallResult> {
  if (req.provider === 'gemini') {
    return callGemini(req);
  }
  return callOpenAICompatible(req);
}
