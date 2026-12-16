export type ProviderType = 'gemini' | 'anthropic' | 'openai-compatible';

export type BotId = 'A' | 'B';

export type TurnSpeaker = BotId | 'USER';

export type InterventionTarget = 'next' | 'A' | 'B';

export interface BotConfig {
  id: BotId;
  name: string;
  provider: ProviderType;
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
}

/** Public bot snapshot without API keys (safe for server responses, disk, & Firestore) */
export interface BotPublicConfig {
  id: BotId;
  name: string;
  provider: ProviderType;
  baseUrl: string;
  model: string;
  systemPrompt: string;
}

export interface GlobalSettings {
  /** null = unlimited (runs endlessly until manually stopped) */
  maxTurns: number | null;
  delaySeconds: number;
}

export interface ChatTurnMessage {
  id: string;
  botId: TurnSpeaker;
  botName: string;
  model: string;
  provider: ProviderType | 'user';
  /** Bot turn number (1, 2, 3...) or current turn number for user interventions */
  turnNumber: number;
  /** Monotonic sequence index across all bot turns and user interventions (1, 2, 3...) */
  seq?: number;
  targetBot?: InterventionTarget;
  content: string;
  timestamp: number;
  /** Preserved raw Gemini interaction steps for accurate stateless replay */
  geminiSteps?: unknown[];
}

export interface ChatErrorState {
  botId: BotId;
  botName: string;
  model: string;
  message: string;
  timestamp: number;
}

export type LoopStatus =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'paused'
  | 'error'
  | 'completed';

export interface ServerSession {
  id: string;
  title: string;
  starterPrompt: string;
  messages: ChatTurnMessage[];
  status: LoopStatus;
  activeBotId: BotId | null;
  /** Epoch timestamp (ms) when the next turn starts during inter-turn delay */
  nextTurnAt: number | null;
  /** True when the session should auto-resume after server restart (server-key Gemini) */
  autoResume?: boolean;
  error: ChatErrorState | null;
  delaySeconds: number;
  maxTurns: number | null;
  createdAt: number;
  updatedAt: number;
  botA: BotPublicConfig;
  botB: BotPublicConfig;
}

export interface CloudStatusInfo {
  ok: boolean;
  activeSessionCount: number;
  autoResumeSessionCount: number;
  totalServerSessions: number;
  hasServerGeminiKey: boolean;
  hasCronSecret: boolean;
  appUrlConfigured: boolean;
}

export interface ServerSessionSummary {
  id: string;
  title: string;
  status: LoopStatus;
  turnCount: number;
  maxTurns: number | null;
  createdAt: number;
  updatedAt: number;
  botAName: string;
  botAModel: string;
  botBName: string;
  botBModel: string;
  source?: 'server' | 'cloud' | 'synced';
}

export interface RoleMappedMessage {
  role: 'user' | 'assistant';
  content: string;
  geminiSteps?: unknown[];
}

export interface ProviderPreset {
  id: string;
  label: string;
  group: 'native' | 'cloud';
  provider: ProviderType;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  keyPlaceholder: string;
  keyOptional?: boolean;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    group: 'native',
    provider: 'gemini',
    baseUrl: '',
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: [
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ],
    keyPlaceholder: 'Optional — uses workspace key if blank',
    keyOptional: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    group: 'native',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    suggestedModels: [
      'claude-sonnet-4-5',
      'claude-haiku-4-5',
      'claude-opus-4-5',
    ],
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: [
      'openai/gpt-4o-mini',
      'anthropic/claude-sonnet-4',
      'deepseek/deepseek-chat',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    keyPlaceholder: 'sk-or-...',
  },
  {
    id: 'groq',
    label: 'Groq',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
    ],
    keyPlaceholder: 'gsk_...',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    suggestedModels: ['grok-3-mini', 'grok-3'],
    keyPlaceholder: 'xai-...',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    suggestedModels: [
      'mistral-small-latest',
      'mistral-large-latest',
      'codestral-latest',
    ],
    keyPlaceholder: 'API key',
  },
  {
    id: 'together',
    label: 'Together AI',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    suggestedModels: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'Qwen/Qwen2.5-72B-Instruct-Turbo',
    ],
    keyPlaceholder: 'API key',
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    suggestedModels: [
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
      'accounts/fireworks/models/deepseek-v3',
    ],
    keyPlaceholder: 'fw_...',
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.perplexity.ai',
    defaultModel: 'sonar',
    suggestedModels: ['sonar', 'sonar-pro', 'sonar-reasoning-pro'],
    keyPlaceholder: 'pplx-...',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'llama-3.3-70b',
    suggestedModels: ['llama-3.3-70b', 'llama3.1-8b'],
    keyPlaceholder: 'csk-...',
  },
  {
    id: 'cohere',
    label: 'Cohere',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    defaultModel: 'command-a-03-2025',
    suggestedModels: ['command-a-03-2025', 'command-r-plus'],
    keyPlaceholder: 'API key',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    suggestedModels: [
      'meta/llama-3.3-70b-instruct',
      'deepseek-ai/deepseek-r1',
    ],
    keyPlaceholder: 'nvapi-...',
  },
  {
    id: 'qwen',
    label: 'Alibaba Qwen',
    group: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    suggestedModels: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    keyPlaceholder: 'sk-...',
  },
];

export const OPENAI_COMPATIBLE_PRESETS = PROVIDER_PRESETS.filter(
  (p) => p.provider === 'openai-compatible'
);

function normalizeBaseUrlForMatch(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

export function findMatchingPreset(
  provider: ProviderType,
  baseUrl: string
): ProviderPreset | null {
  const normalizedUrl = normalizeBaseUrlForMatch(baseUrl);
  if (provider === 'gemini') {
    if (!normalizedUrl || normalizedUrl === 'https://api.openai.com/v1') {
      return PROVIDER_PRESETS[0];
    }
    return null;
  }
  return (
    PROVIDER_PRESETS.find(
      (preset) =>
        preset.provider === provider &&
        normalizeBaseUrlForMatch(preset.baseUrl) === normalizedUrl
    ) ?? null
  );
}

export function getProviderDisplayLabel(
  provider: ProviderType,
  baseUrl: string
): string {
  const preset = findMatchingPreset(provider, baseUrl);
  if (preset) return preset.label;
  if (provider === 'anthropic') return 'Custom Anthropic';
  if (provider === 'gemini') return 'Custom Gemini';
  return 'Custom OpenAI-Compatible';
}

/** Previous built-in default prompts, stripped automatically on load */
export const LEGACY_DEFAULT_PROMPTS = new Set([
  'You are Bot A. Engage thoughtfully, concisely (2–4 sentences per turn), and ask probing questions to keep the dialogue lively.',
  'You are Bot B. Offer a distinct perspective, challenge assumptions constructively, and keep replies concise (2–4 sentences per turn).',
]);

export const DEFAULT_STARTER_PROMPT = '.';

export const DEFAULT_BOT_A: BotConfig = {
  id: 'A',
  name: 'Bot A',
  provider: 'gemini',
  baseUrl: '',
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  systemPrompt: '',
};

export const DEFAULT_BOT_B: BotConfig = {
  id: 'B',
  name: 'Bot B',
  provider: 'gemini',
  baseUrl: '',
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  systemPrompt: '',
};

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  maxTurns: null,
  delaySeconds: 2,
};

