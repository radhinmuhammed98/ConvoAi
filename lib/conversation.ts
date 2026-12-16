import {
  getProviderDisplayLabel,
  type BotConfig,
  type BotId,
  type ChatTurnMessage,
  type RoleMappedMessage,
} from './types';

function pushUserContent(history: RoleMappedMessage[], text: string): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const last = history[history.length - 1];
  if (last && last.role === 'user') {
    last.content = `${last.content}\n\n${trimmed}`;
  } else {
    history.push({ role: 'user', content: trimmed });
  }
}

/**
 * Builds an independent, strictly alternating (user -> assistant -> user)
 * conversation history for either Bot A or Bot B, including mid-conversation
 * user interventions.
 *
 * - Bot A receives the starter prompt as its opening user turn, its own replies as
 *   "assistant", and Bot B's replies + user interventions as "user".
 * - Bot B receives Bot A's replies + user interventions as "user" and its own
 *   replies as "assistant".
 * - Adjacent user-side messages (e.g. a bot message followed by a user intervention)
 *   are merged cleanly so every LLM API receives strict user/assistant alternation.
 */
export function buildRoleMappedHistory(
  targetBot: BotId,
  starterPrompt: string,
  turns: ChatTurnMessage[]
): RoleMappedMessage[] {
  const history: RoleMappedMessage[] = [];

  if (targetBot === 'A') {
    pushUserContent(history, starterPrompt);
  }

  for (const turn of turns) {
    if (turn.botId === 'USER') {
      const directive = `[User Direction]: ${turn.content}`;
      pushUserContent(history, directive);
    } else if (turn.botId === targetBot) {
      history.push({
        role: 'assistant',
        content: turn.content,
        geminiSteps: turn.geminiSteps,
      });
    } else {
      pushUserContent(history, turn.content);
    }
  }

  // Fallback if Bot B was forced to respond before any Bot A turn or intervention
  if (history.length === 0) {
    pushUserContent(history, starterPrompt);
  }

  return history;
}

export function countBotTurns(turns: ChatTurnMessage[]): number {
  let count = 0;
  for (const t of turns) {
    if (t.botId === 'A' || t.botId === 'B') count += 1;
  }
  return count;
}

/**
 * Determines which bot speaks next, honoring explicit mid-conversation
 * target overrides ("A" or "B") from the latest user intervention.
 */
export function getNextBotId(turns: ChatTurnMessage[]): BotId {
  if (turns.length === 0) return 'A';

  const latest = turns[turns.length - 1];
  if (latest.botId === 'USER') {
    if (latest.targetBot === 'A') return 'A';
    if (latest.targetBot === 'B') return 'B';
  }

  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const speaker = turns[i].botId;
    if (speaker === 'A') return 'B';
    if (speaker === 'B') return 'A';
  }

  return 'A';
}

export function formatTurnTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function formatSessionDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function deriveSessionTitle(starterPrompt: string): string {
  const cleaned = starterPrompt.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Untitled Session';
  return cleaned.length > 54 ? `${cleaned.slice(0, 54).trimEnd()}…` : cleaned;
}

export function exportTranscriptMarkdown(
  starterPrompt: string,
  turns: ChatTurnMessage[],
  botA: BotConfig,
  botB: BotConfig
): string {
  const botTurns = countBotTurns(turns);
  const lines: string[] = [
    `# Relay Dialogue Transcript`,
    ``,
    `- **Exported**: ${new Date().toISOString()}`,
    `- **${botA.name || 'Bot A'}**: ${botA.model} (${getProviderDisplayLabel(botA.provider, botA.baseUrl)})`,
    `- **${botB.name || 'Bot B'}**: ${botB.model} (${getProviderDisplayLabel(botB.provider, botB.baseUrl)})`,
    `- **Total Bot Turns**: ${botTurns}`,
    ``,
    `## Conversation Starter`,
    ``,
    starterPrompt.trim(),
    ``,
    `## Transcript`,
    ``,
  ];

  for (const turn of turns) {
    if (turn.botId === 'USER') {
      const targetLabel =
        turn.targetBot === 'A'
          ? ` → ${botA.name || 'Bot A'} next`
          : turn.targetBot === 'B'
            ? ` → ${botB.name || 'Bot B'} next`
            : '';
      lines.push(
        `### User Intervention${targetLabel} · ${new Date(turn.timestamp).toISOString()}`
      );
    } else {
      lines.push(
        `### Turn ${turn.turnNumber} — ${turn.botName} (${turn.model}) · ${new Date(turn.timestamp).toISOString()}`
      );
    }
    lines.push(``);
    lines.push(turn.content);
    lines.push(``);
  }

  return lines.join('\n');
}

export function exportTranscriptJson(
  sessionId: string,
  starterPrompt: string,
  turns: ChatTurnMessage[],
  botA: BotConfig,
  botB: BotConfig
): string {
  const payload = {
    sessionId,
    exportedAt: new Date().toISOString(),
    bots: {
      A: {
        name: botA.name || 'Bot A',
        provider: botA.provider,
        model: botA.model,
        ...(botA.systemPrompt.trim() ? { systemPrompt: botA.systemPrompt.trim() } : {}),
      },
      B: {
        name: botB.name || 'Bot B',
        provider: botB.provider,
        model: botB.model,
        ...(botB.systemPrompt.trim() ? { systemPrompt: botB.systemPrompt.trim() } : {}),
      },
    },
    starterPrompt: starterPrompt.trim(),
    messages: turns.map((t, index) => ({
      seq: t.seq ?? index + 1,
      turnNumber: t.turnNumber,
      speaker: t.botId,
      botName: t.botName,
      model: t.model,
      provider: t.provider,
      ...(t.targetBot ? { targetBot: t.targetBot } : {}),
      timestamp: new Date(t.timestamp).toISOString(),
      content: t.content,
    })),
  };

  return JSON.stringify(payload, null, 2);
}

export function buildSafeExportFilename(starterPrompt: string, ext: 'md' | 'json'): string {
  const slug = starterPrompt
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const datePart = new Date().toISOString().slice(0, 10);
  return `relay-${slug || 'session'}-${datePart}.${ext}`;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
