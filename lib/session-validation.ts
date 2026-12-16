import type { BotConfig, BotId } from '@/lib/types';

export function validateBotConfigInput(raw: unknown, id: BotId): BotConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid configuration for Bot ${id}.`);
  }
  const obj = raw as Record<string, unknown>;
  const provider = obj.provider;
  if (
    provider !== 'gemini' &&
    provider !== 'anthropic' &&
    provider !== 'openai-compatible'
  ) {
    throw new Error(`Unsupported provider for Bot ${id}.`);
  }
  const model = typeof obj.model === 'string' ? obj.model.trim() : '';
  if (!model || model.length > 180) {
    throw new Error(`A valid model name is required for Bot ${id}.`);
  }
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 60)
      : id === 'A'
        ? 'Bot A'
        : 'Bot B';
  const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim().slice(0, 500) : '';
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim().slice(0, 500) : '';
  const systemPrompt =
    typeof obj.systemPrompt === 'string' ? obj.systemPrompt.trim().slice(0, 20_000) : '';

  return {
    id,
    name,
    provider,
    baseUrl,
    apiKey,
    model,
    systemPrompt,
  };
}

export function validateMaxTurns(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(100_000, Math.floor(num));
}

export function validateDelaySeconds(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 2;
  return Math.min(300, Math.round(num * 10) / 10);
}
