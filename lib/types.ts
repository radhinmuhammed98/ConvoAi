export type ProviderType = 'gemini' | 'openai-compatible';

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

export interface OpenAIPreset {
  id: string;
  label: string;
  baseUrl: string;
  suggestedModel: string;
}

export const OPENAI_COMPATIBLE_PRESETS: OpenAIPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    suggestedModel: 'gpt-4o-mini',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    suggestedModel: 'openai/gpt-4o-mini',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    suggestedModel: 'llama-3.3-70b-versatile',
  },
];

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
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  systemPrompt: '',
};

export const DEFAULT_BOT_B: BotConfig = {
  id: 'B',
  name: 'Bot B',
  provider: 'gemini',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  systemPrompt: '',
};

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  maxTurns: null,
  delaySeconds: 2,
};
