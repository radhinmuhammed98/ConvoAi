'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Download,
  FileJson,
  FileText,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Server,
} from 'lucide-react';
import CloudStatusModal from '@/components/CloudStatusModal';
import ConfigSidebar, { type SidebarView } from '@/components/ConfigSidebar';
import ChatStream from '@/components/ChatStream';
import ControlDock from '@/components/ControlDock';
import { useFirebaseAuth } from '@/components/FirebaseProvider';
import {
  buildSafeExportFilename,
  countBotTurns,
  exportTranscriptJson,
  exportTranscriptMarkdown,
  triggerFileDownload,
} from '@/lib/conversation';
import {
  deleteSessionFromFirestore,
  listSessionsFromFirestore,
  loadSessionFromFirestore,
  loadWorkspaceFromFirestore,
  saveWorkspaceToFirestore,
  syncSessionToFirestore,
} from '@/lib/firestore-sync';
import {
  DEFAULT_BOT_A,
  DEFAULT_BOT_B,
  DEFAULT_GLOBAL_SETTINGS,
  DEFAULT_STARTER_PROMPT,
  LEGACY_DEFAULT_PROMPTS,
  type BotConfig,
  type BotId,
  type ChatErrorState,
  type ChatTurnMessage,
  type GlobalSettings,
  type InterventionTarget,
  type LoopStatus,
  type ServerSession,
  type ServerSessionSummary,
} from '@/lib/types';

const STORAGE_KEY_BOT_A = 'relay_bot_a_v1';
const STORAGE_KEY_BOT_B = 'relay_bot_b_v1';
const STORAGE_KEY_SETTINGS = 'relay_global_settings_v2';
const STORAGE_KEY_ACTIVE_SESSION = 'relay_active_session_id_v1';

function safeReadLocalStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<T>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

function safeWriteLocalStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function stripLegacySystemPrompt(bot: BotConfig): BotConfig {
  if (LEGACY_DEFAULT_PROMPTS.has(bot.systemPrompt.trim())) {
    return { ...bot, systemPrompt: '' };
  }
  return bot;
}

function mergeSessionLists(
  serverList: ServerSessionSummary[],
  cloudList: ServerSessionSummary[]
): ServerSessionSummary[] {
  const map = new Map<string, ServerSessionSummary>();

  for (const c of cloudList) {
    map.set(c.id, { ...c, source: 'cloud' });
  }

  for (const s of serverList) {
    const existing = map.get(s.id);
    if (!existing) {
      map.set(s.id, { ...s, source: 'server' });
    } else {
      const serverIsLive = s.status === 'running' || s.status === 'waiting';
      const useServer = serverIsLive || s.turnCount >= existing.turnCount;
      map.set(s.id, {
        ...(useServer ? s : existing),
        turnCount: Math.max(s.turnCount, existing.turnCount),
        updatedAt: Math.max(s.updatedAt, existing.updatedAt),
        source: 'synced',
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export default function RelayWorkspace() {
  const {
    user,
    authReady,
    authBusy,
    authError,
    signInWithGoogle,
    signOutUser,
    clearAuthError,
  } = useFirebaseAuth();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarView, setSidebarView] = useState<SidebarView>('config');
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);

  const [botA, setBotA] = useState<BotConfig>(DEFAULT_BOT_A);
  const [botB, setBotB] = useState<BotConfig>(DEFAULT_BOT_B);
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);

  const [sessions, setSessions] = useState<ServerSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSessionOnServer, setActiveSessionOnServer] = useState(false);

  const [starterPrompt, setStarterPrompt] = useState(DEFAULT_STARTER_PROMPT);
  const [messages, setMessages] = useState<ChatTurnMessage[]>([]);
  const [status, setStatus] = useState<LoopStatus>('idle');
  const [activeBotId, setActiveBotId] = useState<BotId | null>(null);
  const [nextTurnAt, setNextTurnAt] = useState<number | null>(null);
  const [waitCountdown, setWaitCountdown] = useState<number | null>(null);
  const [error, setError] = useState<ChatErrorState | null>(null);

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const syncedMsgIdsBySessionRef = useRef<Map<string, Set<string>>>(new Map());
  const syncInFlightRef = useRef<Map<string, boolean>>(new Map());
  const pendingSyncRef = useRef<Map<string, { uid: string; session: ServerSession }>>(new Map());
  const workspaceLoadedForUidRef = useRef<string | null>(null);
  const userRef = useRef(user);
  const activeSessionIdRef = useRef(activeSessionId);
  const activeSessionOnServerRef = useRef(activeSessionOnServer);
  const serverSessionsCacheRef = useRef<ServerSessionSummary[]>([]);
  const cloudSessionsCacheRef = useRef<ServerSessionSummary[]>([]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  useEffect(() => {
    activeSessionOnServerRef.current = activeSessionOnServer;
  }, [activeSessionOnServer]);

  const getSyncedSet = useCallback((sessionId: string): Set<string> => {
    let set = syncedMsgIdsBySessionRef.current.get(sessionId);
    if (!set) {
      set = new Set();
      syncedMsgIdsBySessionRef.current.set(sessionId, set);
    }
    return set;
  }, []);

  const syncToCloudIfSignedIn = useCallback(
    async (session: ServerSession, explicitUid?: string) => {
      const uid = explicitUid ?? userRef.current?.uid;
      if (!uid) return;

      pendingSyncRef.current.set(session.id, { uid, session });
      if (syncInFlightRef.current.get(session.id)) {
        return;
      }

      syncInFlightRef.current.set(session.id, true);
      try {
        while (pendingSyncRef.current.has(session.id)) {
          const next = pendingSyncRef.current.get(session.id)!;
          pendingSyncRef.current.delete(session.id);
          await syncSessionToFirestore(
            next.uid,
            next.session,
            getSyncedSet(next.session.id)
          );
          setDbError(null);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Database sync failed.';
        setDbError(msg);
      } finally {
        syncInFlightRef.current.set(session.id, false);
      }
    },
    [getSyncedSet]
  );

  const applySessionState = useCallback(
    (session: ServerSession, isOnServer: boolean) => {
      setActiveSessionId(session.id);
      setActiveSessionOnServer(isOnServer);
      setStarterPrompt(session.starterPrompt);
      setMessages(session.messages);
      setStatus(session.status);
      setActiveBotId(session.activeBotId);
      setNextTurnAt(session.nextTurnAt);
      setError(session.error);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(STORAGE_KEY_ACTIVE_SESSION, session.id);
        } catch {
          // ignore
        }
      }
    },
    []
  );

  const refreshSessionsList = useCallback(
    async (explicitUid?: string | null): Promise<ServerSessionSummary[]> => {
      let serverList: ServerSessionSummary[] = [];
      try {
        const res = await fetch('/api/sessions', { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { sessions?: ServerSessionSummary[] };
          serverList = Array.isArray(data.sessions) ? data.sessions : [];
        }
      } catch {
        serverList = serverSessionsCacheRef.current;
      }
      serverSessionsCacheRef.current = serverList;

      const uid =
        explicitUid === undefined ? userRef.current?.uid : explicitUid;
      let cloudList: ServerSessionSummary[] = [];
      if (uid) {
        try {
          cloudList = await listSessionsFromFirestore(uid);
          cloudSessionsCacheRef.current = cloudList;
          setDbError(null);
        } catch (err: unknown) {
          const msg =
            err instanceof Error ? err.message : 'Failed to list cloud sessions.';
          setDbError(msg);
          cloudList = cloudSessionsCacheRef.current;
        }
      } else {
        cloudSessionsCacheRef.current = [];
      }

      const merged = mergeSessionLists(serverList, cloudList);
      setSessions(merged);
      return merged;
    },
    []
  );

  // Close Export dropdown on outside click or Escape
  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  // Hydrate local preferences & reconnect to active server session on mount
  useEffect(() => {
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      const savedBotA = stripLegacySystemPrompt(
        safeReadLocalStorage(STORAGE_KEY_BOT_A, DEFAULT_BOT_A)
      );
      const savedBotB = stripLegacySystemPrompt(
        safeReadLocalStorage(STORAGE_KEY_BOT_B, DEFAULT_BOT_B)
      );
      const savedSettings = safeReadLocalStorage(
        STORAGE_KEY_SETTINGS,
        DEFAULT_GLOBAL_SETTINGS
      );

      if (cancelled) return;
      setBotA(savedBotA);
      setBotB(savedBotB);
      setSettings(savedSettings);

      if (window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
      setHydrated(true);

      const list = await refreshSessionsList();
      if (cancelled || list.length === 0) return;

      let preferredId: string | null = null;
      try {
        preferredId = window.localStorage.getItem(STORAGE_KEY_ACTIVE_SESSION);
      } catch {
        preferredId = null;
      }

      const liveSession = list.find(
        (s) => s.status === 'running' || s.status === 'waiting'
      );
      const targetSummary =
        liveSession || list.find((s) => s.id === preferredId) || null;

      if (targetSummary && !cancelled) {
        try {
          const res = await fetch(
            `/api/sessions/${encodeURIComponent(targetSummary.id)}`,
            { cache: 'no-store' }
          );
          if (res.ok && !cancelled) {
            const data = (await res.json()) as { session?: ServerSession };
            if (data.session) {
              applySessionState(data.session, true);
              return;
            }
          }
        } catch {
          // ignore
        }
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [applySessionState, refreshSessionsList]);

  // Load workspace config & sessions from Firestore when user signs in
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !hydrated) return;
    if (!uid) {
      workspaceLoadedForUidRef.current = null;
      const timer = window.setTimeout(() => {
        void refreshSessionsList(null);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    const loadCloud = async () => {
      try {
        const cloudWs = await loadWorkspaceFromFirestore(uid);
        if (cancelled) return;
        if (cloudWs) {
          setBotA((prev) => ({ ...cloudWs.botA, apiKey: prev.apiKey }));
          setBotB((prev) => ({ ...cloudWs.botB, apiKey: prev.apiKey }));
          setSettings(cloudWs.settings);
        }
        workspaceLoadedForUidRef.current = uid;
      } catch (err: unknown) {
        if (!cancelled) {
          setDbError(
            err instanceof Error ? err.message : 'Failed to load workspace.'
          );
        }
      }

      const currentSid = activeSessionIdRef.current;
      if (currentSid && activeSessionOnServerRef.current) {
        const currentServerRes = await fetch(
          `/api/sessions/${encodeURIComponent(currentSid)}`,
          { cache: 'no-store' }
        ).catch(() => null);
        if (currentServerRes && currentServerRes.ok && !cancelled) {
          const data = (await currentServerRes.json()) as {
            session?: ServerSession;
          };
          if (data.session) {
            await syncToCloudIfSignedIn(data.session, uid);
          }
        }
      }

      const merged = await refreshSessionsList(uid);
      if (cancelled) return;

      // Also sync any local server sessions not yet backed up to Firestore
      for (const s of serverSessionsCacheRef.current) {
        if (s.source !== 'cloud' && s.id !== currentSid) {
          const srvRes = await fetch(
            `/api/sessions/${encodeURIComponent(s.id)}`,
            { cache: 'no-store' }
          ).catch(() => null);
          if (srvRes && srvRes.ok && !cancelled) {
            const payload = (await srvRes.json()) as { session?: ServerSession };
            if (payload.session) {
              await syncToCloudIfSignedIn(payload.session, uid);
            }
          }
        }
      }

      const finalMerged = await refreshSessionsList(uid);
      if (cancelled) return;

      // If no session is active yet, open the most recent live or preferred session
      if (!activeSessionIdRef.current && finalMerged.length > 0) {
        let preferredId: string | null = null;
        try {
          preferredId = window.localStorage.getItem(STORAGE_KEY_ACTIVE_SESSION);
        } catch {
          preferredId = null;
        }
        const live = finalMerged.find(
          (s) => s.status === 'running' || s.status === 'waiting'
        );
        const pick =
          live || finalMerged.find((s) => s.id === preferredId) || null;
        if (pick) {
          const serverRes = await fetch(
            `/api/sessions/${encodeURIComponent(pick.id)}`,
            { cache: 'no-store' }
          ).catch(() => null);
          if (serverRes && serverRes.ok && !cancelled) {
            const data = (await serverRes.json()) as { session?: ServerSession };
            if (data.session) {
              applySessionState(data.session, true);
              void syncToCloudIfSignedIn(data.session, uid);
              return;
            }
          }
          if (!cancelled) {
            const cloudSession = await loadSessionFromFirestore(
              uid,
              pick.id
            ).catch(() => null);
            if (cloudSession && !cancelled) {
              for (const m of cloudSession.messages) {
                getSyncedSet(cloudSession.id).add(m.id);
              }
              applySessionState(cloudSession, false);
            }
          }
        }
      }
    };

    void loadCloud();
    return () => {
      cancelled = true;
    };
  }, [
    applySessionState,
    authReady,
    getSyncedSet,
    hydrated,
    refreshSessionsList,
    syncToCloudIfSignedIn,
    uid,
  ]);

  // Persist bot configs & global settings to browser localStorage (including API keys locally)
  useEffect(() => {
    if (!hydrated) return;
    safeWriteLocalStorage(STORAGE_KEY_BOT_A, botA);
  }, [botA, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    safeWriteLocalStorage(STORAGE_KEY_BOT_B, botB);
  }, [botB, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    safeWriteLocalStorage(STORAGE_KEY_SETTINGS, settings);
  }, [settings, hydrated]);

  // Debounced sync of non-secret workspace settings to Firestore
  useEffect(() => {
    if (!authReady || !uid || !hydrated) return;
    if (workspaceLoadedForUidRef.current !== uid) return;

    const timer = window.setTimeout(() => {
      void saveWorkspaceToFirestore(uid, botA, botB, settings).catch((err) => {
        setDbError(err instanceof Error ? err.message : 'Workspace save failed.');
      });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [authReady, botA, botB, hydrated, settings, uid]);

  // Subscribe to live Server-Sent Events when activeSessionOnServer is true.
  // Also syncs every received server snapshot (including turns generated while tab was closed) to Firestore!
  useEffect(() => {
    if (!activeSessionId || !activeSessionOnServer) return;

    const es = new EventSource(
      `/api/sessions/${encodeURIComponent(activeSessionId)}/stream`
    );

    const handleSessionEvent = (event: MessageEvent) => {
      try {
        const updated = JSON.parse(event.data) as ServerSession;
        applySessionState(updated, true);

        const botTurns = countBotTurns(updated.messages);
        setSessions((prev) => {
          const summary: ServerSessionSummary = {
            id: updated.id,
            title: updated.title,
            status: updated.status,
            turnCount: botTurns,
            maxTurns: updated.maxTurns,
            createdAt: updated.createdAt,
            updatedAt: updated.updatedAt,
            botAName: updated.botA.name,
            botAModel: updated.botA.model,
            botBName: updated.botB.name,
            botBModel: updated.botB.model,
            source: userRef.current ? 'synced' : 'server',
          };
          const filtered = prev.filter((s) => s.id !== updated.id);
          return [summary, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
        });

        // Persist new messages and state transitions to Firestore
        void syncToCloudIfSignedIn(updated);
      } catch {
        // Ignore malformed SSE event
      }
    };

    const handleDeletedEvent = () => {
      setActiveSessionId(null);
      setActiveSessionOnServer(false);
      setMessages([]);
      setStarterPrompt(DEFAULT_STARTER_PROMPT);
      setStatus('idle');
      setActiveBotId(null);
      setNextTurnAt(null);
      setError(null);
      void refreshSessionsList();
    };

    es.addEventListener('session', handleSessionEvent as EventListener);
    es.addEventListener('deleted', handleDeletedEvent as EventListener);

    return () => {
      es.removeEventListener('session', handleSessionEvent as EventListener);
      es.removeEventListener('deleted', handleDeletedEvent as EventListener);
      es.close();
    };
  }, [
    activeSessionId,
    activeSessionOnServer,
    applySessionState,
    refreshSessionsList,
    syncToCloudIfSignedIn,
  ]);

  // Smooth local countdown ticker derived from server's nextTurnAt timestamp
  useEffect(() => {
    if (status !== 'waiting' || !nextTurnAt) {
      const clearTimer = window.setTimeout(() => setWaitCountdown(null), 0);
      return () => window.clearTimeout(clearTimer);
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, (nextTurnAt - Date.now()) / 1000);
      setWaitCountdown(remaining);
    };

    const initialTimer = window.setTimeout(updateRemaining, 0);
    const interval = window.setInterval(updateRemaining, 100);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [status, nextTurnAt]);

  const updateBot = useCallback((botId: BotId, patch: Partial<BotConfig>) => {
    if (botId === 'A') {
      setBotA((prev) => ({ ...prev, ...patch }));
    } else {
      setBotB((prev) => ({ ...prev, ...patch }));
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<GlobalSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetDefaults = useCallback(() => {
    setBotA(DEFAULT_BOT_A);
    setBotB(DEFAULT_BOT_B);
    setSettings(DEFAULT_GLOBAL_SETTINGS);
  }, []);

  /**
   * Ensures the current session exists on the server runner (rehydrating from
   * Firestore history if needed) before controlling or intervening.
   */
  const ensureServerSession = useCallback(
    async (
      mode: 'create' | 'auto' | 'step',
      maxTurnsOverride?: number | null
    ): Promise<ServerSession | null> => {
      const prompt = starterPrompt.trim() || DEFAULT_STARTER_PROMPT;
      const effectiveMaxTurns =
        maxTurnsOverride !== undefined ? maxTurnsOverride : settings.maxTurns;

      if (!activeSessionId || !activeSessionOnServer) {
        const res = await fetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: activeSessionId ?? undefined,
            starterPrompt: prompt,
            initialMessages: messages,
            botA,
            botB,
            delaySeconds: settings.delaySeconds,
            maxTurns: effectiveMaxTurns,
            mode,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          session?: ServerSession;
          error?: string;
        };
        if (!res.ok || !data.session) {
          throw new Error(data.error || 'Failed to start session on server.');
        }
        applySessionState(data.session, true);
        void syncToCloudIfSignedIn(data.session);
        void refreshSessionsList();
        return data.session;
      }

      return null;
    },
    [
      activeSessionId,
      activeSessionOnServer,
      applySessionState,
      botA,
      botB,
      messages,
      refreshSessionsList,
      settings.delaySeconds,
      settings.maxTurns,
      starterPrompt,
      syncToCloudIfSignedIn,
    ]
  );

  const startOrControlSession = useCallback(
    async (mode: 'auto' | 'step', maxTurnsOverride?: number | null) => {
      setBusy(true);
      setError(null);
      const effectiveMaxTurns =
        maxTurnsOverride !== undefined ? maxTurnsOverride : settings.maxTurns;

      try {
        if (!activeSessionId || !activeSessionOnServer) {
          await ensureServerSession(mode, effectiveMaxTurns);
          return;
        }

        const res = await fetch(
          `/api/sessions/${encodeURIComponent(activeSessionId)}/control`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: mode === 'auto' ? 'resume' : 'step',
              botA,
              botB,
              delaySeconds: settings.delaySeconds,
              maxTurns: effectiveMaxTurns,
            }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          session?: ServerSession;
          error?: string;
        };
        if (!res.ok || !data.session) {
          throw new Error(data.error || 'Failed to control session on server.');
        }
        applySessionState(data.session, true);
        void syncToCloudIfSignedIn(data.session);
      } catch (err: unknown) {
        const nextSpeaker = messages.length % 2 === 0 ? 'A' : 'B';
        setError({
          botId: nextSpeaker,
          botName:
            nextSpeaker === 'A' ? botA.name || 'Bot A' : botB.name || 'Bot B',
          model: nextSpeaker === 'A' ? botA.model : botB.model,
          message:
            err instanceof Error
              ? err.message
              : 'Network error contacting server.',
          timestamp: Date.now(),
        });
        setStatus('error');
      } finally {
        setBusy(false);
      }
    },
    [
      activeSessionId,
      activeSessionOnServer,
      applySessionState,
      botA,
      botB,
      ensureServerSession,
      messages.length,
      settings.delaySeconds,
      settings.maxTurns,
      syncToCloudIfSignedIn,
    ]
  );

  const handleIntervene = useCallback(
    async (content: string, targetBot: InterventionTarget): Promise<boolean> => {
      setBusy(true);
      setError(null);

      try {
        let sid = activeSessionId;
        if (!sid || !activeSessionOnServer) {
          const created = await ensureServerSession('create');
          if (!created) return false;
          sid = created.id;
        }

        const reachedCap =
          settings.maxTurns !== null &&
          countBotTurns(messages) >= settings.maxTurns;

        const res = await fetch(
          `/api/sessions/${encodeURIComponent(sid)}/control`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'intervene',
              content,
              targetBot,
              mode: reachedCap ? 'step' : 'auto',
              botA,
              botB,
              delaySeconds: settings.delaySeconds,
              maxTurns: settings.maxTurns,
            }),
          }
        );

        const data = (await res.json().catch(() => ({}))) as {
          session?: ServerSession;
          error?: string;
        };
        if (!res.ok || !data.session) {
          throw new Error(data.error || 'Failed to redirect conversation.');
        }

        applySessionState(data.session, true);
        void syncToCloudIfSignedIn(data.session);
        return true;
      } catch (err: unknown) {
        setError({
          botId: 'A',
          botName: botA.name || 'Bot A',
          model: botA.model || 'unset',
          message:
            err instanceof Error
              ? err.message
              : 'Failed to send mid-conversation direction.',
          timestamp: Date.now(),
        });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [
      activeSessionId,
      activeSessionOnServer,
      applySessionState,
      botA,
      botB,
      ensureServerSession,
      messages,
      settings.delaySeconds,
      settings.maxTurns,
      syncToCloudIfSignedIn,
    ]
  );

  const handleStart = useCallback(() => {
    void startOrControlSession('auto');
  }, [startOrControlSession]);

  const handleResume = useCallback(() => {
    void startOrControlSession('auto');
  }, [startOrControlSession]);

  const handleResumeUnlimited = useCallback(() => {
    setSettings((prev) => ({ ...prev, maxTurns: null }));
    void startOrControlSession('auto', null);
  }, [startOrControlSession]);

  const handleStep = useCallback(() => {
    void startOrControlSession('step');
  }, [startOrControlSession]);

  const handleStop = useCallback(async () => {
    if (!activeSessionId) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(activeSessionId)}/control`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'stop' }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { session?: ServerSession };
        if (data.session) {
          applySessionState(data.session, true);
          void syncToCloudIfSignedIn(data.session);
        }
      }
      void refreshSessionsList();
    } finally {
      setBusy(false);
    }
  }, [
    activeSessionId,
    applySessionState,
    refreshSessionsList,
    syncToCloudIfSignedIn,
  ]);

  const handleNewSession = useCallback(() => {
    setActiveSessionId(null);
    setActiveSessionOnServer(false);
    setMessages([]);
    setStarterPrompt(DEFAULT_STARTER_PROMPT);
    setError(null);
    setStatus('idle');
    setActiveBotId(null);
    setNextTurnAt(null);
    setExportMenuOpen(false);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(STORAGE_KEY_ACTIVE_SESSION);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleClear = useCallback(async () => {
    setBusy(true);
    try {
      if (activeSessionId) {
        await fetch(`/api/sessions/${encodeURIComponent(activeSessionId)}`, {
          method: 'DELETE',
        }).catch(() => {});

        if (uid) {
          await deleteSessionFromFirestore(uid, activeSessionId).catch((err) => {
            setDbError(
              err instanceof Error ? err.message : 'Failed to delete from database.'
            );
          });
        }
      }
      setActiveSessionId(null);
      setActiveSessionOnServer(false);
      setMessages([]);
      setStarterPrompt(DEFAULT_STARTER_PROMPT);
      setError(null);
      setStatus('idle');
      setActiveBotId(null);
      setNextTurnAt(null);
      setExportMenuOpen(false);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(STORAGE_KEY_ACTIVE_SESSION);
        } catch {
          // ignore
        }
      }
      void refreshSessionsList();
    } finally {
      setBusy(false);
    }
  }, [activeSessionId, refreshSessionsList, uid]);

  const handleSelectSession = useCallback(
    async (sessionId: string) => {
      setExportMenuOpen(false);
      try {
        const serverRes = await fetch(
          `/api/sessions/${encodeURIComponent(sessionId)}`,
          { cache: 'no-store' }
        );
        if (serverRes.ok) {
          const data = (await serverRes.json()) as { session?: ServerSession };
          if (data.session) {
            applySessionState(data.session, true);
            void syncToCloudIfSignedIn(data.session);
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              setSidebarOpen(false);
            }
            return;
          }
        }

        if (uid) {
          const cloudSession = await loadSessionFromFirestore(uid, sessionId);
          if (cloudSession) {
            for (const m of cloudSession.messages) {
              getSyncedSet(cloudSession.id).add(m.id);
            }
            applySessionState(cloudSession, false);
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              setSidebarOpen(false);
            }
          }
        }
      } catch (err: unknown) {
        setDbError(
          err instanceof Error ? err.message : 'Failed to open session.'
        );
      }
    },
    [applySessionState, getSyncedSet, syncToCloudIfSignedIn, uid]
  );

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      }).catch(() => {});

      if (uid) {
        await deleteSessionFromFirestore(uid, sessionId).catch((err) => {
          setDbError(
            err instanceof Error ? err.message : 'Failed to delete session.'
          );
        });
      }

      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setActiveSessionOnServer(false);
        setMessages([]);
        setStarterPrompt(DEFAULT_STARTER_PROMPT);
        setError(null);
        setStatus('idle');
        setActiveBotId(null);
        setNextTurnAt(null);
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.removeItem(STORAGE_KEY_ACTIVE_SESSION);
          } catch {
            // ignore
          }
        }
      }
      void refreshSessionsList();
    },
    [activeSessionId, refreshSessionsList, uid]
  );

  const handleExportMarkdown = useCallback(() => {
    if (messages.length === 0) return;
    const md = exportTranscriptMarkdown(starterPrompt, messages, botA, botB);
    const filename = buildSafeExportFilename(starterPrompt, 'md');
    triggerFileDownload(filename, md, 'text/markdown;charset=utf-8');
    setExportMenuOpen(false);
  }, [messages, starterPrompt, botA, botB]);

  const handleExportJson = useCallback(() => {
    if (messages.length === 0) return;
    const json = exportTranscriptJson(
      activeSessionId || 'unsaved',
      starterPrompt,
      messages,
      botA,
      botB
    );
    const filename = buildSafeExportFilename(starterPrompt, 'json');
    triggerFileDownload(filename, json, 'application/json;charset=utf-8');
    setExportMenuOpen(false);
  }, [activeSessionId, messages, starterPrompt, botA, botB]);

  const handleCopyTranscript = useCallback(async () => {
    if (messages.length === 0) return;
    const md = exportTranscriptMarkdown(starterPrompt, messages, botA, botB);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedFeedback(true);
      setExportMenuOpen(false);
      window.setTimeout(() => setCopiedFeedback(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }, [messages, starterPrompt, botA, botB]);

  const hasConversation =
    Boolean(activeSessionId) || messages.length > 0 || status !== 'idle' || error !== null;
  const isRunningOnServer = status === 'running' || status === 'waiting';
  const botTurnCount = countBotTurns(messages);
  const modelsConfigured = Boolean(botA.model.trim() && botB.model.trim());

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#141413] text-[#F5F5F7]">
      {/* Collapsible Sidebar (Models + Sessions) */}
      <ConfigSidebar
        isOpen={sidebarOpen}
        view={sidebarView}
        onViewChange={setSidebarView}
        onClose={() => setSidebarOpen(false)}
        botA={botA}
        botB={botB}
        settings={settings}
        sessions={sessions}
        activeSessionId={activeSessionId}
        isSignedIn={Boolean(user)}
        onSignIn={() => void signInWithGoogle()}
        onUpdateBot={updateBot}
        onUpdateSettings={updateSettings}
        onResetDefaults={resetDefaults}
        onNewSession={handleNewSession}
        onSelectSession={(id) => void handleSelectSession(id)}
        onDeleteSession={(id) => void handleDeleteSession(id)}
      />

      {/* Main Live Chat Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Single-Row Top Bar with Apple-style Subtle Frosted Surface */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#161615]/85 px-3 backdrop-blur-xl sm:px-6">
          {/* Left Zone: Sidebar Toggle + Brand Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#8E8E93] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </button>
            <span className="text-[17px] font-semibold tracking-[-0.02em] text-[#F5F5F7] whitespace-nowrap shrink-0">
              Relay
            </span>
          </div>

          {/* Center Zone: Unboxed Turn & Live Status Metadata */}
          <div className="hidden min-w-0 items-center gap-4 text-xs text-[#8E8E93] md:flex">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium text-[#8AB4F8]">
                {botA.name || 'Bot A'}
              </span>
              <span aria-hidden="true" className="text-[#56565B]">
                /
              </span>
              <span className="truncate font-medium text-[#E59866]">
                {botB.name || 'Bot B'}
              </span>
            </span>
            <span className="font-mono tabular-nums text-[#B4B4B9] whitespace-nowrap shrink-0">
              {settings.maxTurns !== null
                ? `Turn ${botTurnCount} of ${settings.maxTurns}`
                : `Turn ${botTurnCount}`}
            </span>
            {isRunningOnServer ? (
              <span className="font-medium text-[#7DD3A8] whitespace-nowrap shrink-0">
                Running in cloud
              </span>
            ) : (
              <span className="font-mono tabular-nums text-[#6E6E73] whitespace-nowrap shrink-0">
                {settings.delaySeconds}s delay
              </span>
            )}
          </div>

          {/* Right Zone: Cloud Runner, Auth / Sync, New Session & Export Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="font-mono text-xs tabular-nums text-[#8E8E93] md:hidden whitespace-nowrap">
              {settings.maxTurns !== null
                ? `${botTurnCount}/${settings.maxTurns}`
                : `${botTurnCount}t`}
            </span>

            <button
              type="button"
              onClick={() => setCloudModalOpen(true)}
              aria-label="Always-on cloud runner"
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60 ${
                isRunningOnServer
                  ? 'border-[#7DD3A8]/30 bg-[#15241D] text-[#7DD3A8] hover:bg-[#192D24]'
                  : 'border-white/[0.08] bg-transparent text-[#B4B4B9] hover:border-white/[0.15] hover:bg-white/[0.05] hover:text-[#F5F5F7]'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">24/7 Cloud</span>
            </button>

            {authReady && (
              user ? (
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  disabled={authBusy}
                  title={`Signed in as ${user.email || 'Google user'} — click to sign out`}
                  aria-label="Account and sign out"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-transparent px-2.5 sm:px-3 text-xs font-medium text-[#B4B4B9] transition-colors hover:border-white/[0.15] hover:bg-white/[0.05] hover:text-[#F5F5F7] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                >
                  <Cloud className="h-3.5 w-3.5 text-[#7DD3A8]" />
                  <span className="hidden max-w-[120px] truncate lg:inline">
                    {user.email || 'Saved'}
                  </span>
                  <LogOut className="h-3.5 w-3.5 text-[#6E6E73]" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  disabled={authBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#8AB4F8]/25 bg-[#1B2330] px-2.5 sm:px-3 text-xs font-medium text-[#A8C7FA] transition-colors hover:bg-[#222C3D] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign in</span>
                </button>
              )
            )}

            {hasConversation && (
              <button
                type="button"
                onClick={handleNewSession}
                aria-label="New session"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-transparent px-2.5 sm:px-3 text-xs font-medium text-[#B4B4B9] transition-colors hover:border-white/[0.15] hover:bg-white/[0.05] hover:text-[#F5F5F7] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New session</span>
              </button>
            )}

            {messages.length > 0 && (
              <div ref={exportMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={exportMenuOpen}
                  aria-label="Export conversation"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#22211F] px-2.5 sm:px-3 text-xs font-medium text-[#F5F5F7] transition-colors hover:border-white/[0.18] hover:bg-[#2B2927] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                >
                  {copiedFeedback ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#7DD3A8]" />
                      <span className="hidden sm:inline">Copied</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5 text-[#8E8E93]" />
                      <span className="hidden sm:inline">Export</span>
                      <ChevronDown className="h-3.5 w-3.5 text-[#6E6E73]" />
                    </>
                  )}
                </button>

                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export conversation"
                    className="absolute right-0 top-11 z-50 w-52 rounded-xl border border-white/[0.1] bg-[#1C1B1A] p-1.5 shadow-2xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportMarkdown}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#F5F5F7] transition-colors hover:bg-white/[0.06] whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#8E8E93]" />
                      <span>Download Markdown (.md)</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportJson}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#F5F5F7] transition-colors hover:bg-white/[0.06] whitespace-nowrap"
                    >
                      <FileJson className="h-3.5 w-3.5 text-[#8E8E93]" />
                      <span>Download JSON (.json)</span>
                    </button>
                    <div className="my-1 border-t border-white/[0.07]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleCopyTranscript}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#F5F5F7] transition-colors hover:bg-white/[0.06] whitespace-nowrap"
                    >
                      <Copy className="h-3.5 w-3.5 text-[#8E8E93]" />
                      <span>Copy Markdown</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Auth or DB notice banner (only if an error occurs) */}
        {(authError || dbError) && (
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#F28B82]/25 bg-[#261918] px-4 py-2 text-xs text-[#FCDAD7] sm:px-6">
            <span className="truncate">{authError || dbError}</span>
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setDbError(null);
              }}
              className="shrink-0 text-[#F28B82] underline underline-offset-4 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Live Chat Stream */}
        <ChatStream
          sessionKey={activeSessionId || 'new'}
          botA={botA}
          botB={botB}
          starterPrompt={starterPrompt}
          messages={messages}
          status={status}
          activeBotId={activeBotId}
          waitCountdown={waitCountdown}
          maxTurns={settings.maxTurns}
          error={error}
          sessions={sessions}
          isSignedIn={Boolean(user)}
          onSelectSession={(id) => void handleSelectSession(id)}
          onSignIn={() => void signInWithGoogle()}
          onRetryTurn={handleStep}
          onOpenConfig={() => {
            setSidebarView('config');
            setSidebarOpen(true);
          }}
        />

        {/* Bottom Starter / Intervention Input & Loop Controls */}
        <ControlDock
          starterPrompt={starterPrompt}
          onStarterPromptChange={setStarterPrompt}
          botAName={botA.name}
          botBName={botB.name}
          modelsConfigured={modelsConfigured}
          status={status}
          hasConversation={hasConversation}
          turnCount={botTurnCount}
          maxTurns={settings.maxTurns}
          busy={busy}
          onStart={handleStart}
          onStop={() => void handleStop()}
          onResume={handleResume}
          onResumeUnlimited={handleResumeUnlimited}
          onStep={handleStep}
          onClear={() => void handleClear()}
          onOpenConfig={() => {
            setSidebarView('config');
            setSidebarOpen(true);
          }}
          onIntervene={handleIntervene}
        />
      </div>

      <CloudStatusModal
        isOpen={cloudModalOpen}
        onClose={() => setCloudModalOpen(false)}
      />
    </div>
  );
}
