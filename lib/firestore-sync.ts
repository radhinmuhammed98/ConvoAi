'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { countBotTurns, deriveSessionTitle } from '@/lib/conversation';
import type {
  BotConfig,
  BotPublicConfig,
  ChatTurnMessage,
  GlobalSettings,
  LoopStatus,
  ProviderType,
  ServerSession,
  ServerSessionSummary,
} from '@/lib/types';

export interface CloudWorkspaceData {
  botA: Omit<BotConfig, 'apiKey'>;
  botB: Omit<BotConfig, 'apiKey'>;
  settings: GlobalSettings;
}

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export async function loadWorkspaceFromFirestore(
  uid: string
): Promise<CloudWorkspaceData | null> {
  const path = `workspaces/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'workspaces', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      botA: {
        id: 'A',
        name: typeof d.botAName === 'string' ? d.botAName : 'Bot A',
        provider:
          d.botAProvider === 'openai-compatible' ? 'openai-compatible' : 'gemini',
        baseUrl:
          typeof d.botABaseUrl === 'string'
            ? d.botABaseUrl
            : 'https://api.openai.com/v1',
        model:
          typeof d.botAModel === 'string'
            ? d.botAModel
            : 'gemini-3.5-flash-lite',
        systemPrompt:
          typeof d.botASystemPrompt === 'string' ? d.botASystemPrompt : '',
      },
      botB: {
        id: 'B',
        name: typeof d.botBName === 'string' ? d.botBName : 'Bot B',
        provider:
          d.botBProvider === 'openai-compatible' ? 'openai-compatible' : 'gemini',
        baseUrl:
          typeof d.botBBaseUrl === 'string'
            ? d.botBBaseUrl
            : 'https://api.openai.com/v1',
        model:
          typeof d.botBModel === 'string'
            ? d.botBModel
            : 'gemini-3.5-flash-lite',
        systemPrompt:
          typeof d.botBSystemPrompt === 'string' ? d.botBSystemPrompt : '',
      },
      settings: {
        maxTurns:
          typeof d.maxTurns === 'number' && d.maxTurns >= 1 ? d.maxTurns : null,
        delaySeconds:
          typeof d.delaySeconds === 'number' && d.delaySeconds >= 0
            ? d.delaySeconds
            : 2,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveWorkspaceToFirestore(
  uid: string,
  botA: BotConfig,
  botB: BotConfig,
  settings: GlobalSettings
): Promise<void> {
  const path = `workspaces/${uid}`;
  const docRef = doc(db, 'workspaces', uid);

  const payloadBase = {
    botAName: (botA.name.trim() || 'Bot A').slice(0, 60),
    botAProvider: botA.provider,
    botABaseUrl: botA.baseUrl.trim().slice(0, 500),
    botAModel: botA.model.trim().slice(0, 180),
    botASystemPrompt: botA.systemPrompt.trim().slice(0, 20000),
    botBName: (botB.name.trim() || 'Bot B').slice(0, 60),
    botBProvider: botB.provider,
    botBBaseUrl: botB.baseUrl.trim().slice(0, 500),
    botBModel: botB.model.trim().slice(0, 180),
    botBSystemPrompt: botB.systemPrompt.trim().slice(0, 20000),
    maxTurns:
      typeof settings.maxTurns === 'number' && settings.maxTurns >= 1
        ? Math.min(100000, Math.floor(settings.maxTurns))
        : null,
    delaySeconds: Math.max(0, Math.min(300, Number(settings.delaySeconds) || 0)),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(docRef);
    if (!existing.exists()) {
      await setDoc(docRef, {
        ownerId: uid,
        ...payloadBase,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, payloadBase);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listSessionsFromFirestore(
  uid: string
): Promise<ServerSessionSummary[]> {
  const path = 'sessions';
  try {
    const q = query(
      collection(db, 'sessions'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const list: ServerSessionSummary[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        title: typeof d.title === 'string' ? d.title : 'Untitled Session',
        status: (typeof d.status === 'string' ? d.status : 'paused') as LoopStatus,
        turnCount: typeof d.turnCount === 'number' ? d.turnCount : 0,
        maxTurns: typeof d.maxTurns === 'number' ? d.maxTurns : null,
        createdAt: toMs(d.createdAt),
        updatedAt: toMs(d.updatedAt),
        botAName: typeof d.botAName === 'string' ? d.botAName : 'Bot A',
        botAModel: typeof d.botAModel === 'string' ? d.botAModel : '',
        botBName: typeof d.botBName === 'string' ? d.botBName : 'Bot B',
        botBModel: typeof d.botBModel === 'string' ? d.botBModel : '',
        source: 'cloud',
      };
    });
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadSessionFromFirestore(
  uid: string,
  sessionId: string
): Promise<ServerSession | null> {
  const sessionPath = `sessions/${sessionId}`;
  const messagesPath = `sessions/${sessionId}/messages`;

  let sessionSnap;
  try {
    sessionSnap = await getDoc(doc(db, 'sessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, sessionPath);
  }

  if (!sessionSnap.exists()) return null;
  const d = sessionSnap.data();

  let msgSnap;
  try {
    const mq = query(
      collection(db, 'sessions', sessionId, 'messages'),
      where('ownerId', '==', uid),
      limit(5000)
    );
    msgSnap = await getDocs(mq);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, messagesPath);
  }

  const messages: ChatTurnMessage[] = msgSnap.docs
    .map((mDoc) => {
      const m = mDoc.data();
      return {
        id: mDoc.id,
        botId: (m.speaker === 'A' || m.speaker === 'B' || m.speaker === 'USER'
          ? m.speaker
          : 'A') as ChatTurnMessage['botId'],
        botName: typeof m.botName === 'string' ? m.botName : 'Bot',
        model: typeof m.model === 'string' ? m.model : '',
        provider: (m.provider === 'openai-compatible' || m.provider === 'user'
          ? m.provider
          : 'gemini') as ChatTurnMessage['provider'],
        turnNumber: typeof m.turnNumber === 'number' ? m.turnNumber : 0,
        seq: typeof m.seq === 'number' ? m.seq : 0,
        targetBot:
          m.targetBot === 'A' || m.targetBot === 'B' || m.targetBot === 'next'
            ? m.targetBot
            : undefined,
        content: typeof m.content === 'string' ? m.content : '',
        timestamp:
          typeof m.clientTimestamp === 'number'
            ? m.clientTimestamp
            : toMs(m.createdAt),
      };
    })
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.timestamp - b.timestamp);

  const botA: BotPublicConfig = {
    id: 'A',
    name: typeof d.botAName === 'string' ? d.botAName : 'Bot A',
    provider: (d.botAProvider === 'openai-compatible'
      ? 'openai-compatible'
      : 'gemini') as ProviderType,
    baseUrl: typeof d.botABaseUrl === 'string' ? d.botABaseUrl : '',
    model: typeof d.botAModel === 'string' ? d.botAModel : 'gemini-3.5-flash-lite',
    systemPrompt: typeof d.botASystemPrompt === 'string' ? d.botASystemPrompt : '',
  };

  const botB: BotPublicConfig = {
    id: 'B',
    name: typeof d.botBName === 'string' ? d.botBName : 'Bot B',
    provider: (d.botBProvider === 'openai-compatible'
      ? 'openai-compatible'
      : 'gemini') as ProviderType,
    baseUrl: typeof d.botBBaseUrl === 'string' ? d.botBBaseUrl : '',
    model: typeof d.botBModel === 'string' ? d.botBModel : 'gemini-3.5-flash-lite',
    systemPrompt: typeof d.botBSystemPrompt === 'string' ? d.botBSystemPrompt : '',
  };

  const rawStatus = (typeof d.status === 'string' ? d.status : 'paused') as LoopStatus;
  const restoredStatus: LoopStatus =
    rawStatus === 'running' || rawStatus === 'waiting'
      ? messages.length > 0
        ? 'paused'
        : 'idle'
      : rawStatus;

  return {
    id: sessionSnap.id,
    title: typeof d.title === 'string' ? d.title : deriveSessionTitle(String(d.starterPrompt || '.')),
    starterPrompt: typeof d.starterPrompt === 'string' ? d.starterPrompt : '.',
    messages,
    status: restoredStatus,
    activeBotId: null,
    nextTurnAt: null,
    error:
      typeof d.lastErrorMessage === 'string' && d.lastErrorMessage
        ? {
            botId: 'A',
            botName: botA.name,
            model: botA.model,
            message: d.lastErrorMessage,
            timestamp: toMs(d.updatedAt),
          }
        : null,
    delaySeconds: typeof d.delaySeconds === 'number' ? d.delaySeconds : 2,
    maxTurns: typeof d.maxTurns === 'number' ? d.maxTurns : null,
    createdAt: toMs(d.createdAt),
    updatedAt: toMs(d.updatedAt),
    botA,
    botB,
  };
}

/**
 * Persists a session snapshot and any new messages into Firestore.
 * Uses `syncedMessageIds` to avoid rewriting previously persisted messages.
 */
export async function syncSessionToFirestore(
  uid: string,
  session: ServerSession,
  syncedMessageIds: Set<string>
): Promise<void> {
  const sessionRef = doc(db, 'sessions', session.id);
  const sessionPath = `sessions/${session.id}`;
  const botTurns = countBotTurns(session.messages);

  const safeStarter = (session.starterPrompt.trim() || '.').slice(0, 60000);
  const safeTitle = (
    session.title.trim() || deriveSessionTitle(safeStarter)
  ).slice(0, 120);

  const sessionFields = {
    title: safeTitle,
    status: session.status,
    turnCount: botTurns,
    maxTurns:
      typeof session.maxTurns === 'number' && session.maxTurns >= 1
        ? Math.min(100000, Math.floor(session.maxTurns))
        : null,
    delaySeconds: Math.max(0, Math.min(300, Number(session.delaySeconds) || 0)),
    botAName: (session.botA.name.trim() || 'Bot A').slice(0, 60),
    botAProvider: session.botA.provider,
    botABaseUrl: (session.botA.baseUrl || '').slice(0, 500),
    botAModel: (session.botA.model || '').slice(0, 180),
    botASystemPrompt: (session.botA.systemPrompt || '').slice(0, 20000),
    botBName: (session.botB.name.trim() || 'Bot B').slice(0, 60),
    botBProvider: session.botB.provider,
    botBBaseUrl: (session.botB.baseUrl || '').slice(0, 500),
    botBModel: (session.botB.model || '').slice(0, 180),
    botBSystemPrompt: (session.botB.systemPrompt || '').slice(0, 20000),
    lastErrorMessage: session.error?.message
      ? session.error.message.slice(0, 600)
      : null,
    updatedAt: serverTimestamp(),
  };

  let sessionExisted = false;
  try {
    const existing = await getDoc(sessionRef);
    sessionExisted = existing.exists();
    if (!sessionExisted) {
      await setDoc(sessionRef, {
        ownerId: uid,
        starterPrompt: safeStarter,
        ...sessionFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(sessionRef, sessionFields);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, sessionPath);
  }

  // After a page reload, syncedMessageIds may be empty even though older messages
  // are already saved in Firestore. Hydrate known IDs first since message rules are create-only.
  if (sessionExisted && syncedMessageIds.size === 0 && session.messages.length > 0) {
    try {
      const existingMsgsSnap = await getDocs(
        query(
          collection(db, 'sessions', session.id, 'messages'),
          where('ownerId', '==', uid),
          limit(5000)
        )
      );
      for (const docSnap of existingMsgsSnap.docs) {
        syncedMessageIds.add(docSnap.id);
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.LIST,
        `sessions/${session.id}/messages`
      );
    }
  }

  // Batch-insert only messages not yet synced
  const unsynced: Array<{ msg: ChatTurnMessage; seq: number }> = [];
  for (let i = 0; i < session.messages.length; i += 1) {
    const msg = session.messages[i];
    if (!syncedMessageIds.has(msg.id)) {
      unsynced.push({ msg, seq: msg.seq ?? i + 1 });
    }
  }

  const CHUNK_SIZE = 400;
  for (let offset = 0; offset < unsynced.length; offset += CHUNK_SIZE) {
    const slice = unsynced.slice(offset, offset + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const { msg, seq } of slice) {
      const msgRef = doc(db, 'sessions', session.id, 'messages', msg.id);
      batch.set(msgRef, {
        ownerId: uid,
        sessionId: session.id,
        seq: Math.max(1, Math.floor(seq)),
        turnNumber: Math.max(0, Math.floor(msg.turnNumber)),
        speaker: msg.botId,
        botName: (msg.botName.trim() || 'Bot').slice(0, 60),
        model: (msg.model || '').slice(0, 180),
        provider: msg.provider,
        ...(msg.targetBot ? { targetBot: msg.targetBot } : {}),
        content: (msg.content || '.').slice(0, 60000),
        clientTimestamp: msg.timestamp || Date.now(),
        createdAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      for (const { msg } of slice) {
        syncedMessageIds.add(msg.id);
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `sessions/${session.id}/messages`
      );
    }
  }
}

export async function deleteSessionFromFirestore(
  uid: string,
  sessionId: string
): Promise<void> {
  const sessionPath = `sessions/${sessionId}`;
  try {
    while (true) {
      const mq = query(
        collection(db, 'sessions', sessionId, 'messages'),
        where('ownerId', '==', uid),
        limit(400)
      );
      const msgSnap = await getDocs(mq);
      if (msgSnap.empty) break;
      const batch = writeBatch(db);
      for (const d of msgSnap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
      if (msgSnap.size < 400) break;
    }
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `sessions/${sessionId}/messages`
    );
  }

  try {
    await deleteDoc(doc(db, 'sessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, sessionPath);
  }
}
