import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildRoleMappedHistory,
  countBotTurns,
  deriveSessionTitle,
  getNextBotId,
} from '@/lib/conversation';
import { invokeLlm, LlmCallError } from '@/lib/llm-client';
import type {
  BotConfig,
  BotPublicConfig,
  ChatTurnMessage,
  CloudStatusInfo,
  InterventionTarget,
  ServerSession,
  ServerSessionSummary,
} from '@/lib/types';

const SESSIONS_DIR = path.join(os.tmpdir(), 'relay-sessions');
const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{4,128}$/;
const MAX_STORED_SESSIONS = 50;

interface ActiveRunnerHandle {
  token: number;
  abortController: AbortController | null;
  delayTimer: ReturnType<typeof setTimeout> | null;
  apiKeyA: string;
  apiKeyB: string;
}

type SessionListener = (session: ServerSession | null) => void;

export interface StartSessionInput {
  sessionId?: string;
  starterPrompt: string;
  initialMessages?: ChatTurnMessage[];
  botA: BotConfig;
  botB: BotConfig;
  delaySeconds: number;
  maxTurns: number | null;
}

export interface InterveneInput {
  content: string;
  targetBot: InterventionTarget;
  botA: BotConfig;
  botB: BotConfig;
  delaySeconds: number;
  maxTurns: number | null;
  /** 'auto' = continue/resume endless loop; 'step' = run 1 turn; 'inject' = stay paused */
  mode: 'auto' | 'step' | 'inject';
}

function toPublicBot(bot: BotConfig): BotPublicConfig {
  return {
    id: bot.id,
    name: bot.name.trim() || (bot.id === 'A' ? 'Bot A' : 'Bot B'),
    provider: bot.provider,
    baseUrl: bot.provider === 'openai-compatible' ? bot.baseUrl.trim() : '',
    model: bot.model.trim(),
    systemPrompt: bot.systemPrompt.trim(),
  };
}

function toBootBotConfig(bot: BotPublicConfig): BotConfig {
  return {
    id: bot.id,
    name: bot.name,
    provider: bot.provider,
    baseUrl: bot.baseUrl,
    apiKey: '',
    model: bot.model,
    systemPrompt: bot.systemPrompt,
  };
}

function hasServerGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function canAutoResumeOnServer(session: ServerSession): boolean {
  return (
    session.botA.provider === 'gemini' &&
    session.botB.provider === 'gemini' &&
    hasServerGeminiKey()
  );
}

function isValidSessionId(id: string): boolean {
  return SESSION_ID_PATTERN.test(id);
}

function resolveSessionPath(id: string): string {
  if (!isValidSessionId(id)) {
    throw new Error('Invalid session identifier.');
  }
  const resolved = path.resolve(SESSIONS_DIR, `${id}.json`);
  if (!resolved.startsWith(SESSIONS_DIR + path.sep)) {
    throw new Error('Session path out of bounds.');
  }
  return resolved;
}

function ensureSessionsDir(): void {
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  } catch {
    // Ignore mkdir errors if already exists
  }
}

class RelaySessionManager {
  private sessions = new Map<string, ServerSession>();
  private runners = new Map<string, ActiveRunnerHandle>();
  private listeners = new Map<string, Set<SessionListener>>();
  private initialized = false;

  private init(): void {
    if (this.initialized) return;
    this.initialized = true;
    ensureSessionsDir();

    const sessionsToResume: ServerSession[] = [];
    try {
      const files = fs.readdirSync(SESSIONS_DIR);
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const id = file.slice(0, -5);
        if (!isValidSessionId(id)) continue;
        try {
          const filePath = resolveSessionPath(id);
          const raw = fs.readFileSync(filePath, 'utf8');
          const parsed = JSON.parse(raw) as ServerSession;
          if (parsed && typeof parsed.id === 'string' && Array.isArray(parsed.messages)) {
            const wasContinuous =
              Boolean(parsed.autoResume) ||
              parsed.status === 'running' ||
              parsed.status === 'waiting';

            if (wasContinuous && canAutoResumeOnServer(parsed)) {
              parsed.status = 'waiting';
              parsed.activeBotId = null;
              parsed.nextTurnAt = Date.now() + 1000;
              parsed.autoResume = true;
              sessionsToResume.push(parsed);
            } else if (parsed.status === 'running' || parsed.status === 'waiting') {
              parsed.status = parsed.messages.length > 0 ? 'paused' : 'idle';
              parsed.activeBotId = null;
              parsed.nextTurnAt = null;
              parsed.autoResume = false;
            }
            this.sessions.set(parsed.id, parsed);
          }
        } catch {
          // Skip malformed session files
        }
      }
    } catch {
      // Ignore initial read error
    }

    if (sessionsToResume.length > 0) {
      setTimeout(() => {
        for (const s of sessionsToResume) {
          if (!this.runners.has(s.id) && s.autoResume) {
            this.startLoop(
              s.id,
              toBootBotConfig(s.botA),
              toBootBotConfig(s.botB),
              s.delaySeconds,
              s.maxTurns,
              true
            );
          }
        }
      }, 1000);
    }
  }

  private persistSession(session: ServerSession): void {
    ensureSessionsDir();
    try {
      const filePath = resolveSessionPath(session.id);
      const tmpPath = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(session), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      // Ignore non-fatal disk persistence errors
    }
  }

  private removeSessionFile(id: string): void {
    try {
      const filePath = resolveSessionPath(id);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore unlink errors
    }
  }

  private emitSession(id: string, session: ServerSession | null): void {
    const subs = this.listeners.get(id);
    if (subs) {
      for (const fn of subs) {
        try {
          fn(session);
        } catch {
          // Ignore subscriber errors
        }
      }
    }
  }

  public subscribe(id: string, listener: SessionListener): () => void {
    this.init();
    let set = this.listeners.get(id);
    if (!set) {
      set = new Set();
      this.listeners.set(id, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.listeners.delete(id);
      }
    };
  }

  public listSessions(): ServerSessionSummary[] {
    this.init();
    return Array.from(this.sessions.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_STORED_SESSIONS)
      .map((s) => ({
        id: s.id,
        title: s.title,
        status: s.status,
        turnCount: countBotTurns(s.messages),
        maxTurns: s.maxTurns,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        botAName: s.botA.name,
        botAModel: s.botA.model,
        botBName: s.botB.name,
        botBModel: s.botB.model,
        source: 'server' as const,
      }));
  }

  public getSession(id: string): ServerSession | null {
    this.init();
    if (!isValidSessionId(id)) return null;
    return this.sessions.get(id) ?? null;
  }

  public createSession(
    input: StartSessionInput,
    mode: 'create' | 'auto' | 'step'
  ): ServerSession {
    this.init();
    const id =
      input.sessionId && isValidSessionId(input.sessionId)
        ? input.sessionId
        : crypto.randomUUID();
    const now = Date.now();
    const starterPrompt = input.starterPrompt.trim() || '.';
    const initialMessages = Array.isArray(input.initialMessages)
      ? input.initialMessages
      : [];

    const existing = this.sessions.get(id);
    if (existing) {
      // Rehydrate existing session messages if the client provided newer cloud history
      if (initialMessages.length > existing.messages.length) {
        existing.messages = initialMessages;
      }
      if (mode === 'auto' || mode === 'step') {
        this.startLoop(
          id,
          input.botA,
          input.botB,
          input.delaySeconds,
          input.maxTurns,
          mode === 'auto'
        );
      }
      return this.sessions.get(id) ?? existing;
    }

    const session: ServerSession = {
      id,
      title: deriveSessionTitle(starterPrompt),
      starterPrompt,
      messages: initialMessages,
      status: initialMessages.length > 0 ? 'paused' : 'idle',
      activeBotId: null,
      nextTurnAt: null,
      error: null,
      delaySeconds: Math.max(0, Math.min(300, Number(input.delaySeconds) || 0)),
      maxTurns:
        typeof input.maxTurns === 'number' && input.maxTurns >= 1
          ? Math.floor(input.maxTurns)
          : null,
      createdAt: now,
      updatedAt: now,
      botA: toPublicBot(input.botA),
      botB: toPublicBot(input.botB),
    };

    this.sessions.set(id, session);
    this.persistSession(session);
    this.emitSession(id, session);

    if (mode === 'auto' || mode === 'step') {
      this.startLoop(
        id,
        input.botA,
        input.botB,
        session.delaySeconds,
        session.maxTurns,
        mode === 'auto'
      );
    }

    return this.sessions.get(id) ?? session;
  }

  public startLoop(
    id: string,
    botA: BotConfig,
    botB: BotConfig,
    delaySeconds: number,
    maxTurns: number | null,
    continuous: boolean
  ): ServerSession | null {
    this.init();
    const session = this.sessions.get(id);
    if (!session) return null;

    this.stopLoopInternal(id, false);

    session.botA = toPublicBot(botA);
    session.botB = toPublicBot(botB);
    session.delaySeconds = Math.max(0, Math.min(300, Number(delaySeconds) || 0));
    session.maxTurns =
      typeof maxTurns === 'number' && maxTurns >= 1 ? Math.floor(maxTurns) : null;
    session.autoResume = continuous;
    session.error = null;
    session.nextTurnAt = null;
    session.updatedAt = Date.now();

    const prevHandle = this.runners.get(id);
    const token = (prevHandle?.token ?? 0) + 1;
    const handle: ActiveRunnerHandle = {
      token,
      abortController: null,
      delayTimer: null,
      apiKeyA: botA.apiKey.trim(),
      apiKeyB: botB.apiKey.trim(),
    };
    this.runners.set(id, handle);

    void this.runBackgroundLoop(id, token, continuous);
    return session;
  }

  /**
   * Injects a mid-conversation user direction into an active or paused session.
   * Immediately interrupts any active wait/in-flight generation and redirects
   * the dialogue when mode is 'auto' or 'step'.
   */
  public interveneSession(id: string, input: InterveneInput): ServerSession | null {
    this.init();
    const session = this.sessions.get(id);
    if (!session) return null;

    const content = input.content.trim().slice(0, 60_000);
    if (!content) return session;

    const wasActive = session.status === 'running' || session.status === 'waiting';

    // Stop current wait or in-flight API call cleanly so the new direction takes effect immediately
    this.stopLoopInternal(id, false);

    const botTurnCount = countBotTurns(session.messages);
    const nextSeq = session.messages.length + 1;
    const interventionMsg: ChatTurnMessage = {
      id: `${Date.now()}-${nextSeq}-USER`,
      botId: 'USER',
      botName: 'You',
      model: 'Direction',
      provider: 'user',
      turnNumber: botTurnCount,
      seq: nextSeq,
      targetBot: input.targetBot,
      content,
      timestamp: Date.now(),
    };

    session.messages = [...session.messages, interventionMsg];
    session.botA = toPublicBot(input.botA);
    session.botB = toPublicBot(input.botB);
    session.delaySeconds = Math.max(0, Math.min(300, Number(input.delaySeconds) || 0));
    session.maxTurns =
      typeof input.maxTurns === 'number' && input.maxTurns >= 1
        ? Math.floor(input.maxTurns)
        : null;
    session.error = null;
    session.activeBotId = null;
    session.nextTurnAt = null;
    session.updatedAt = Date.now();

    if (input.mode === 'inject' && !wasActive) {
      session.status = 'paused';
      this.persistSession(session);
      this.emitSession(id, session);
      return session;
    }

    const continuous = input.mode === 'auto' || (input.mode === 'inject' && wasActive);
    this.persistSession(session);
    this.emitSession(id, session);

    this.startLoop(
      id,
      input.botA,
      input.botB,
      session.delaySeconds,
      session.maxTurns,
      continuous
    );

    return this.sessions.get(id) ?? session;
  }

  public stopLoop(id: string): ServerSession | null {
    this.init();
    return this.stopLoopInternal(id, true);
  }

  private stopLoopInternal(id: string, markPaused: boolean): ServerSession | null {
    const handle = this.runners.get(id);
    if (handle) {
      handle.token += 1;
      if (handle.delayTimer) {
        clearTimeout(handle.delayTimer);
        handle.delayTimer = null;
      }
      if (handle.abortController) {
        handle.abortController.abort();
        handle.abortController = null;
      }
      handle.apiKeyA = '';
      handle.apiKeyB = '';
      this.runners.delete(id);
    }

    const session = this.sessions.get(id);
    if (!session) return null;

    if (markPaused) {
      session.activeBotId = null;
      session.nextTurnAt = null;
      session.autoResume = false;
      session.status = session.messages.length > 0 ? 'paused' : 'idle';
      session.updatedAt = Date.now();
      this.persistSession(session);
      this.emitSession(id, session);
    }
    return session;
  }

  public getCloudStatus(): CloudStatusInfo {
    this.init();
    let activeSessionCount = 0;
    let autoResumeSessionCount = 0;
    for (const s of this.sessions.values()) {
      if (s.status === 'running' || s.status === 'waiting') {
        activeSessionCount += 1;
      }
      if (s.autoResume) {
        autoResumeSessionCount += 1;
      }
    }
    return {
      ok: true,
      activeSessionCount,
      autoResumeSessionCount,
      totalServerSessions: this.sessions.size,
      hasServerGeminiKey: hasServerGeminiKey(),
      hasCronSecret: Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.trim()),
      appUrlConfigured: Boolean(process.env.APP_URL && process.env.APP_URL.trim()),
    };
  }

  /**
   * Called by Cloud Scheduler / cron keep-alive pings (/api/cloud/tick).
   * Resumes auto-running sessions after container restarts, recovers any
   * timers throttled by Cloud Run request-only CPU, and holds the request
   * briefly while active turns complete.
   */
  public async tickCloudSessions(options?: {
    holdMs?: number;
  }): Promise<{ activeCount: number; resumedCount: number; checkedAt: number }> {
    this.init();
    const now = Date.now();
    let resumedCount = 0;

    for (const [id, session] of this.sessions.entries()) {
      const shouldBeActive =
        Boolean(session.autoResume) ||
        session.status === 'running' ||
        session.status === 'waiting';
      if (!shouldBeActive) continue;

      const handle = this.runners.get(id);
      if (!handle) {
        if (canAutoResumeOnServer(session)) {
          this.startLoop(
            id,
            toBootBotConfig(session.botA),
            toBootBotConfig(session.botB),
            session.delaySeconds,
            session.maxTurns,
            true
          );
          resumedCount += 1;
        } else {
          session.status = session.messages.length > 0 ? 'paused' : 'idle';
          session.activeBotId = null;
          session.nextTurnAt = null;
          session.autoResume = false;
          session.updatedAt = Date.now();
          this.persistSession(session);
          this.emitSession(id, session);
        }
        continue;
      }

      // Recover stalled timers if Cloud Run CPU throttling delayed setTimeout > 8s
      if (
        session.status === 'waiting' &&
        session.nextTurnAt !== null &&
        now - session.nextTurnAt > 8_000
      ) {
        const botAConfig = { ...toBootBotConfig(session.botA), apiKey: handle.apiKeyA };
        const botBConfig = { ...toBootBotConfig(session.botB), apiKey: handle.apiKeyB };
        this.startLoop(
          id,
          botAConfig,
          botBConfig,
          session.delaySeconds,
          session.maxTurns,
          true
        );
        resumedCount += 1;
      }
    }

    const holdMs = Math.max(0, Math.min(20_000, options?.holdMs ?? 6_000));
    if (holdMs > 0 && this.runners.size > 0) {
      await new Promise((resolve) => setTimeout(resolve, holdMs));
    }

    let activeCount = 0;
    for (const s of this.sessions.values()) {
      if (s.status === 'running' || s.status === 'waiting') {
        activeCount += 1;
      }
    }

    return { activeCount, resumedCount, checkedAt: Date.now() };
  }

  public deleteSession(id: string): boolean {
    this.init();
    if (!isValidSessionId(id)) return false;
    this.stopLoopInternal(id, false);
    const existed = this.sessions.delete(id);
    this.removeSessionFile(id);
    this.emitSession(id, null);
    return existed;
  }

  private isTokenActive(id: string, token: number): boolean {
    const current = this.runners.get(id);
    return Boolean(current && current.token === token && this.sessions.has(id));
  }

  private waitDelay(id: string, token: number, seconds: number): Promise<boolean> {
    if (seconds <= 0) return Promise.resolve(true);

    return new Promise((resolve) => {
      const session = this.sessions.get(id);
      const handle = this.runners.get(id);
      if (!session || !handle || handle.token !== token) {
        resolve(false);
        return;
      }

      session.status = 'waiting';
      session.activeBotId = null;
      session.nextTurnAt = Date.now() + seconds * 1000;
      session.updatedAt = Date.now();
      this.emitSession(id, session);

      handle.delayTimer = setTimeout(() => {
        if (handle.delayTimer) {
          clearTimeout(handle.delayTimer);
          handle.delayTimer = null;
        }
        const latest = this.sessions.get(id);
        if (latest) {
          latest.nextTurnAt = null;
        }
        resolve(this.isTokenActive(id, token));
      }, seconds * 1000);
    });
  }

  private async runBackgroundLoop(
    id: string,
    token: number,
    continuous: boolean
  ): Promise<void> {
    while (this.isTokenActive(id, token)) {
      const session = this.sessions.get(id);
      const handle = this.runners.get(id);
      if (!session || !handle) return;

      const currentBotTurns = countBotTurns(session.messages);

      if (
        continuous &&
        session.maxTurns !== null &&
        currentBotTurns >= session.maxTurns
      ) {
        session.status = 'completed';
        session.activeBotId = null;
        session.nextTurnAt = null;
        session.autoResume = false;
        session.updatedAt = Date.now();
        this.persistSession(session);
        this.emitSession(id, session);
        this.stopLoopInternal(id, false);
        return;
      }

      const nextBotId = getNextBotId(session.messages);
      const bot = nextBotId === 'A' ? session.botA : session.botB;
      const apiKey = nextBotId === 'A' ? handle.apiKeyA : handle.apiKeyB;

      session.status = 'running';
      session.activeBotId = nextBotId;
      session.nextTurnAt = null;
      session.error = null;
      session.updatedAt = Date.now();
      this.emitSession(id, session);

      const history = buildRoleMappedHistory(
        nextBotId,
        session.starterPrompt,
        session.messages
      );

      const controller = new AbortController();
      handle.abortController = controller;

      try {
        const result = await invokeLlm({
          provider: bot.provider,
          model: bot.model,
          baseUrl: bot.provider === 'openai-compatible' ? bot.baseUrl : undefined,
          apiKey,
          systemPrompt: bot.systemPrompt,
          messages: history,
          signal: controller.signal,
        });

        if (!this.isTokenActive(id, token)) {
          return;
        }

        const nextTurnNumber = currentBotTurns + 1;
        const nextSeq = session.messages.length + 1;
        const newMessage: ChatTurnMessage = {
          id: `${Date.now()}-${nextSeq}-${nextBotId}`,
          botId: nextBotId,
          botName: bot.name,
          model: bot.model,
          provider: bot.provider,
          content: result.content,
          turnNumber: nextTurnNumber,
          seq: nextSeq,
          timestamp: Date.now(),
          geminiSteps: result.geminiSteps,
        };

        session.messages = [...session.messages, newMessage];
        session.activeBotId = null;
        session.updatedAt = Date.now();

        if (!continuous) {
          session.status =
            session.maxTurns !== null && nextTurnNumber >= session.maxTurns
              ? 'completed'
              : 'paused';
          session.autoResume = false;
          this.persistSession(session);
          this.emitSession(id, session);
          this.stopLoopInternal(id, false);
          return;
        }

        if (session.maxTurns !== null && nextTurnNumber >= session.maxTurns) {
          session.status = 'completed';
          session.autoResume = false;
          this.persistSession(session);
          this.emitSession(id, session);
          this.stopLoopInternal(id, false);
          return;
        }

        this.persistSession(session);
        this.emitSession(id, session);

        const shouldContinue = await this.waitDelay(id, token, session.delaySeconds);
        if (!shouldContinue) {
          return;
        }
      } catch (err: unknown) {
        if (!this.isTokenActive(id, token) || controller.signal.aborted) {
          return;
        }
        const message =
          err instanceof LlmCallError || err instanceof Error
            ? err.message
            : 'API call failed.';

        session.status = 'error';
        session.activeBotId = null;
        session.nextTurnAt = null;
        session.autoResume = false;
        session.error = {
          botId: nextBotId,
          botName: bot.name,
          model: bot.model || 'unset',
          message,
          timestamp: Date.now(),
        };
        session.updatedAt = Date.now();
        this.persistSession(session);
        this.emitSession(id, session);
        this.stopLoopInternal(id, false);
        return;
      } finally {
        if (handle.abortController === controller) {
          handle.abortController = null;
        }
      }
    }
  }
}

const globalForRelay = globalThis as typeof globalThis & {
  __relaySessionManager?: RelaySessionManager;
};

export const relayManager: RelaySessionManager =
  globalForRelay.__relaySessionManager ??
  (globalForRelay.__relaySessionManager = new RelaySessionManager());
