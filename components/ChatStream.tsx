'use client';

import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDown,
  Clock,
  CornerDownRight,
  RotateCcw,
} from 'lucide-react';
import {
  getProviderDisplayLabel,
  type BotConfig,
  type BotId,
  type ChatErrorState,
  type ChatTurnMessage,
  type LoopStatus,
  type ServerSessionSummary,
} from '@/lib/types';
import {
  formatSessionDate,
  formatTurnTime,
  getNextBotId,
} from '@/lib/conversation';

interface ChatStreamProps {
  sessionKey: string;
  botA: BotConfig;
  botB: BotConfig;
  starterPrompt: string;
  messages: ChatTurnMessage[];
  status: LoopStatus;
  activeBotId: BotId | null;
  waitCountdown: number | null;
  maxTurns: number | null;
  error: ChatErrorState | null;
  sessions: ServerSessionSummary[];
  isSignedIn: boolean;
  onSelectSession: (sessionId: string) => void;
  onSignIn: () => void;
  onRetryTurn: () => void;
  onOpenConfig: () => void;
}

export default function ChatStream({
  sessionKey,
  botA,
  botB,
  starterPrompt,
  messages,
  status,
  activeBotId,
  waitCountdown,
  maxTurns,
  error,
  sessions,
  isSignedIn,
  onSelectSession,
  onSignIn,
  onRetryTurn,
  onOpenConfig,
}: ChatStreamProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const [isUserScrolledUp, setIsUserScrolledUp] = useState(false);

  const hasStarted =
    messages.length > 0 || status !== 'idle' || error !== null;

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsUserScrolledUp(distanceFromBottom > 120);
  };

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    bottomAnchorRef.current?.scrollIntoView({ behavior, block: 'end' });
  };

  // Reset scroll-lock whenever the active session changes or clears
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsUserScrolledUp(false);
      scrollToBottom('auto');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionKey]);

  useEffect(() => {
    if (!isUserScrolledUp) {
      scrollToBottom('smooth');
    }
  }, [messages.length, activeBotId, status, error, isUserScrolledUp]);

  const activeBot = activeBotId === 'A' ? botA : activeBotId === 'B' ? botB : null;
  const nextBotId = getNextBotId(messages);
  const nextBotAfterWait = nextBotId === 'A' ? botA : botB;
  const recentSessions = sessions.slice(0, 5);

  return (
    <div className="relative flex-1 overflow-hidden">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 py-8 sm:px-8"
      >
        {!hasStarted ? (
          /* Serene Apple / Claude Dark Welcome Viewport */
          <div className="mx-auto flex min-h-full max-w-[720px] flex-col justify-center py-6">
            <div className="max-w-xl">
              <h1
                className="text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F7] sm:text-4xl"
                style={{ textWrap: 'balance', lineHeight: 1.12 }}
              >
                Two models, one conversation.
              </h1>
              <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-[#A1A1A6]">
                Let two independent models converse automatically without hidden
                pre-prompts, and steer the dialogue whenever you want.
              </p>
            </div>

            <div className="mt-9 border-t border-white/[0.08] pt-6">
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-white/[0.08]">
                <div className="sm:pr-8">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#8AB4F8]">
                      {botA.name || 'Bot A'}
                    </span>
                    <span className="text-[11px] text-[#8E8E93]">
                      {getProviderDisplayLabel(botA.provider, botA.baseUrl)}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono text-xs text-[#F5F5F7]">
                    {botA.model || 'Model not set'}
                  </div>
                  <div className="mt-2 text-xs text-[#8E8E93]">
                    Opens with{' '}
                    <span className="font-mono text-[#D1D1D6]">
                      {starterPrompt || '.'}
                    </span>
                  </div>
                </div>

                <div className="sm:pl-8">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E59866]">
                      {botB.name || 'Bot B'}
                    </span>
                    <span className="text-[11px] text-[#8E8E93]">
                      {getProviderDisplayLabel(botB.provider, botB.baseUrl)}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono text-xs text-[#F5F5F7]">
                    {botB.model || 'Model not set'}
                  </div>
                  <div className="mt-2 text-xs text-[#8E8E93]">
                    Independent conversation memory
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-5">
                <button
                  type="button"
                  onClick={onOpenConfig}
                  className="rounded text-xs font-medium text-[#D1D1D6] underline decoration-white/25 underline-offset-4 transition-colors hover:text-[#F5F5F7] hover:decoration-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                >
                  Configure models
                </button>
                {!isSignedIn && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="rounded text-xs font-medium text-[#8AB4F8] underline decoration-[#8AB4F8]/35 underline-offset-4 transition-colors hover:text-[#AECBFA] hover:decoration-[#8AB4F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                  >
                    Sign in to load saved sessions
                  </button>
                )}
              </div>
            </div>

            {recentSessions.length > 0 && (
              <div className="mt-9 border-t border-white/[0.08] pt-6">
                <div className="mb-3 flex items-center justify-between text-xs text-[#8E8E93]">
                  <span className="font-medium text-[#D1D1D6]">
                    Recent sessions
                  </span>
                  <span className="tabular-nums">
                    {sessions.length} saved
                  </span>
                </div>
                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#191817]">
                  {recentSessions.map((s) => {
                    const isLive =
                      s.status === 'running' || s.status === 'waiting';
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onSelectSession(s.id)}
                        className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                      >
                        <span className="min-w-0 truncate text-xs font-medium text-[#F5F5F7]">
                          {s.title}
                        </span>
                        <span className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums text-[#8E8E93]">
                          {isLive && (
                            <span className="font-sans font-medium text-[#7DD3A8]">
                              Running
                            </span>
                          )}
                          <span>
                            {s.turnCount}{' '}
                            {s.turnCount === 1 ? 'turn' : 'turns'}
                          </span>
                          <span>{formatSessionDate(s.updatedAt)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto flex max-w-[740px] flex-col gap-6 pb-8">
            {/* Clean Starter Prompt */}
            <div className="border-b border-white/[0.07] pb-5">
              <div className="text-xs text-[#8E8E93]">Starter prompt</div>
              <p className="mt-1.5 whitespace-pre-wrap text-[17px] font-medium leading-relaxed tracking-[-0.01em] text-[#F5F5F7]">
                {starterPrompt}
              </p>
            </div>

            {/* Chat Turns & User Interventions */}
            <div className="flex flex-col gap-5">
              {messages.map((msg) => {
                if (msg.botId === 'USER') {
                  const targetLabel =
                    msg.targetBot === 'A'
                      ? `Directed to ${botA.name || 'Bot A'}`
                      : msg.targetBot === 'B'
                        ? `Directed to ${botB.name || 'Bot B'}`
                        : 'Shared direction';
                  return (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className="rounded-2xl border border-[#EAB36B]/20 bg-[#211D16] px-5 py-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#EAB36B]">
                          <CornerDownRight className="h-3.5 w-3.5" />
                          <span>Your direction</span>
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="text-[#B4B4B9]">{targetLabel}</span>
                          <span className="font-mono text-[11px] tabular-nums text-[#8E8E93]">
                            {formatTurnTime(msg.timestamp)}
                          </span>
                        </div>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-[#F5F5F7]">
                        {msg.content}
                      </p>
                    </motion.div>
                  );
                }

                const isA = msg.botId === 'A';
                return (
                  <motion.article
                    key={msg.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className={`rounded-2xl border px-5 py-4 ${
                      isA
                        ? 'border-white/[0.07] bg-[#1C1B1A]'
                        : 'border-white/[0.09] bg-[#22211F]'
                    }`}
                  >
                    {/* Header Metadata */}
                    <div className="mb-2.5 flex items-baseline justify-between gap-4 text-xs">
                      <div className="flex min-w-0 items-baseline gap-2.5">
                        <span
                          className={`truncate font-semibold ${
                            isA ? 'text-[#8AB4F8]' : 'text-[#E59866]'
                          }`}
                        >
                          {msg.botName}
                        </span>
                        <span className="truncate font-mono text-[11px] text-[#8E8E93]">
                          {msg.model}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-baseline gap-2.5 font-mono text-[11px] tabular-nums text-[#7C7C82]">
                        <span>#{msg.turnNumber}</span>
                        <span>{formatTurnTime(msg.timestamp)}</span>
                      </div>
                    </div>

                    {/* Message Prose */}
                    <div className="max-w-[68ch] space-y-2.5 break-words text-[15px] leading-[1.68] text-[#EBEBF0] [&_a]:text-[#8AB4F8] [&_a]:underline [&_blockquote]:border-l [&_blockquote]:border-white/20 [&_blockquote]:pl-3.5 [&_blockquote]:text-[#B4B4B9] [&_code]:rounded-md [&_code]:bg-[#141413] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_code]:text-[#F5F5F7] [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:border [&_pre]:border-white/[0.08] [&_pre]:bg-[#141413] [&_pre]:p-3.5 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_strong]:text-white [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
                      <Markdown>{msg.content}</Markdown>
                    </div>
                  </motion.article>
                );
              })}

              {/* Typing Indicator */}
              {status === 'running' && activeBot && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  className={`rounded-2xl border px-5 py-4 ${
                    activeBot.id === 'A'
                      ? 'border-white/[0.07] bg-[#1C1B1A]'
                      : 'border-white/[0.09] bg-[#22211F]'
                  }`}
                >
                  <div className="mb-2 flex items-baseline gap-2.5 text-xs">
                    <span
                      className={`font-semibold ${
                        activeBot.id === 'A'
                          ? 'text-[#8AB4F8]'
                          : 'text-[#E59866]'
                      }`}
                    >
                      {activeBot.name || (activeBot.id === 'A' ? 'Bot A' : 'Bot B')}
                    </span>
                    <span className="font-mono text-[11px] text-[#8E8E93]">
                      {activeBot.model}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-3 text-xs text-[#A1A1A6]">
                    <span className="flex items-center gap-1" aria-hidden="true">
                      {[0, 1, 2].map((idx) => (
                        <motion.span
                          key={idx}
                          className={`h-1.5 w-1.5 rounded-full ${
                            activeBot.id === 'A'
                              ? 'bg-[#8AB4F8]'
                              : 'bg-[#E59866]'
                          }`}
                          animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
                          transition={{
                            duration: 0.9,
                            repeat: Infinity,
                            delay: idx * 0.18,
                            ease: 'easeInOut',
                          }}
                        />
                      ))}
                    </span>
                    <span>Writing reply...</span>
                  </div>
                </motion.div>
              )}

              {/* Inter-turn Delay Notice */}
              {status === 'waiting' && waitCountdown !== null && (
                <div className="flex items-center justify-center py-1 text-xs text-[#8E8E93]">
                  <div className="inline-flex items-center gap-2 font-mono tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-[#7C7C82]" />
                    <span>
                      {nextBotAfterWait.name ||
                        (nextBotId === 'A' ? 'Bot A' : 'Bot B')}{' '}
                      in {waitCountdown.toFixed(1)}s
                    </span>
                  </div>
                </div>
              )}

              {/* Inline API Error Alert */}
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  role="alert"
                  className="rounded-2xl border border-[#F28B82]/25 bg-[#261918] px-5 py-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F28B82]" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#FCDAD7]">
                          {error.botName} ({error.model}) could not reply. Conversation paused.
                        </div>
                        <p className="mt-1 break-words text-xs leading-relaxed text-[#E6B8B4]">
                          {error.message}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onRetryTurn}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#F28B82]/30 bg-[#33201E] px-3 py-1.5 text-xs font-medium text-[#FCDAD7] transition-colors hover:bg-[#3F2724] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F28B82]/60"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retry turn</span>
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Completed Notice */}
              {status === 'completed' && maxTurns !== null && !error && (
                <div className="flex items-center justify-center gap-4 pt-2 text-xs text-[#8E8E93]">
                  <div className="h-px flex-1 bg-white/[0.07]" />
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    Reached {maxTurns} {maxTurns === 1 ? 'turn' : 'turns'}
                  </span>
                  <div className="h-px flex-1 bg-white/[0.07]" />
                </div>
              )}

              {/* Stopped / Paused Notice */}
              {status === 'paused' && !error && messages.length > 0 && (
                <div className="flex items-center justify-center gap-4 pt-1 text-xs text-[#7C7C82]">
                  <div className="h-px flex-1 bg-white/[0.06]" />
                  <span className="whitespace-nowrap">
                    Paused. Resume, step once, or steer below.
                  </span>
                  <div className="h-px flex-1 bg-white/[0.06]" />
                </div>
              )}
            </div>

            <div ref={bottomAnchorRef} className="h-2" />
          </div>
        )}
      </div>

      {/* Scroll-to-latest button when user scrolled up */}
      {isUserScrolledUp && hasStarted && (
        <button
          type="button"
          onClick={() => {
            setIsUserScrolledUp(false);
            scrollToBottom('smooth');
          }}
          className="absolute bottom-4 right-6 inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#1C1B1A]/95 px-3.5 py-1.5 text-xs font-medium text-[#F5F5F7] shadow-lg backdrop-blur-md transition-colors hover:bg-[#262523] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
        >
          <ArrowDown className="h-3.5 w-3.5" />
          <span>Latest</span>
        </button>
      )}
    </div>
  );
}
