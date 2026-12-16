'use client';

import React, { useState } from 'react';
import {
  CornerDownRight,
  Infinity as InfinityIcon,
  Play,
  Square,
  StepForward,
  Trash2,
} from 'lucide-react';
import type { InterventionTarget, LoopStatus } from '@/lib/types';

interface ControlDockProps {
  starterPrompt: string;
  onStarterPromptChange: (value: string) => void;
  botAName: string;
  botBName: string;
  modelsConfigured: boolean;
  status: LoopStatus;
  hasConversation: boolean;
  turnCount: number;
  maxTurns: number | null;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onResume: () => void;
  onResumeUnlimited: () => void;
  onStep: () => void;
  onClear: () => void;
  onOpenConfig: () => void;
  onIntervene: (content: string, targetBot: InterventionTarget) => Promise<boolean>;
}

export default function ControlDock({
  starterPrompt,
  onStarterPromptChange,
  botAName,
  botBName,
  modelsConfigured,
  status,
  hasConversation,
  turnCount,
  maxTurns,
  busy,
  onStart,
  onStop,
  onResume,
  onResumeUnlimited,
  onStep,
  onClear,
  onOpenConfig,
  onIntervene,
}: ControlDockProps) {
  const [steerText, setSteerText] = useState('');
  const [targetBot, setTargetBot] = useState<InterventionTarget>('next');

  const isActive = status === 'running' || status === 'waiting';
  const reachedCap = maxTurns !== null && turnCount >= maxTurns;
  const canStart =
    modelsConfigured && starterPrompt.trim().length > 0 && !isActive && !busy;
  const canResume =
    modelsConfigured &&
    hasConversation &&
    !isActive &&
    !busy &&
    (status === 'paused' ||
      status === 'error' ||
      (status === 'completed' && !reachedCap));
  const canStep =
    modelsConfigured && starterPrompt.trim().length > 0 && !isActive && !busy;
  const canIntervene =
    modelsConfigured && steerText.trim().length > 0 && !busy;

  const submitIntervention = async () => {
    const text = steerText.trim();
    if (!text || busy || !modelsConfigured) return;
    const ok = await onIntervene(text, targetBot);
    if (ok) {
      setSteerText('');
    }
  };

  const handleStarterKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!hasConversation && canStart) {
        onStart();
      }
    }
  };

  const handleSteerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canIntervene) {
        void submitIntervention();
      }
    }
  };

  return (
    <div className="shrink-0 px-4 pb-4 pt-2 sm:px-8 sm:pb-6">
      <div className="mx-auto flex max-w-[740px] flex-col gap-2.5">
        {!modelsConfigured && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E59866]/25 bg-[#231B16] px-4 py-2 text-xs text-[#E59866]">
            <span>Enter a model name for both bots before starting.</span>
            <button
              type="button"
              onClick={onOpenConfig}
              className="shrink-0 font-medium underline underline-offset-4 hover:text-[#F5F5F7]"
            >
              Open models
            </button>
          </div>
        )}

        {/* Claude / Apple Tactile Composer Container */}
        <div className="rounded-2xl border border-white/[0.09] bg-[#1C1B1A] p-3 shadow-[0_12px_36px_rgba(0,0,0,0.45)] transition-colors focus-within:border-white/[0.18]">
          {!hasConversation ? (
            <div>
              <label htmlFor="conversation-starter-input" className="sr-only">
                Initial conversation prompt
              </label>
              <textarea
                id="conversation-starter-input"
                rows={2}
                value={starterPrompt}
                onChange={(e) => onStarterPromptChange(e.target.value)}
                onKeyDown={handleStarterKeyDown}
                placeholder="Enter an opening topic, or leave . to let the models begin openly"
                className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-[#F5F5F7] placeholder:text-[#7C7C82] focus:outline-none"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-0.5">
                <label
                  htmlFor="mid-convo-steer-input"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EAB36B]"
                >
                  <CornerDownRight className="h-3.5 w-3.5" />
                  <span>Steer conversation</span>
                </label>
                <div
                  role="group"
                  aria-label="Choose which bot responds to your direction"
                  className="flex items-center gap-3.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setTargetBot('next')}
                    className={`border-b-2 pb-0.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
                      targetBot === 'next'
                        ? 'border-[#EAB36B] text-[#F5F5F7]'
                        : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Next bot
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetBot('A')}
                    className={`border-b-2 pb-0.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
                      targetBot === 'A'
                        ? 'border-[#8AB4F8] text-[#8AB4F8]'
                        : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {botAName || 'Bot A'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetBot('B')}
                    className={`border-b-2 pb-0.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
                      targetBot === 'B'
                        ? 'border-[#E59866] text-[#E59866]'
                        : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {botBName || 'Bot B'}
                  </button>
                </div>
              </div>

              <textarea
                id="mid-convo-steer-input"
                rows={2}
                value={steerText}
                onChange={(e) => setSteerText(e.target.value)}
                onKeyDown={handleSteerKeyDown}
                placeholder="Send a new topic, question, or constraint..."
                className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-[#F5F5F7] placeholder:text-[#7C7C82] focus:outline-none"
              />
            </div>
          )}

          {/* Action Controls Row */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-1 pt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {isActive ? (
                <button
                  type="button"
                  onClick={onStop}
                  disabled={busy}
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-xl bg-[#E59866] px-4 py-1.5 text-xs font-semibold text-[#141413] transition-colors hover:bg-[#EDA87A] disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E59866]"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{busy ? 'Stopping...' : 'Stop'}</span>
                </button>
              ) : hasConversation && reachedCap && status === 'completed' ? (
                <button
                  type="button"
                  onClick={onResumeUnlimited}
                  disabled={busy || !modelsConfigured}
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-xl bg-[#F5F5F7] px-4 py-1.5 text-xs font-semibold text-[#141413] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]"
                >
                  <InfinityIcon className="h-3.5 w-3.5" />
                  <span>Continue unlimited</span>
                </button>
              ) : canResume ? (
                <button
                  type="button"
                  onClick={onResume}
                  disabled={busy}
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-xl bg-[#F5F5F7] px-4 py-1.5 text-xs font-semibold text-[#141413] transition-colors hover:bg-white disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{busy ? 'Resuming...' : 'Resume'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStart}
                  disabled={!canStart}
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-xl bg-[#F5F5F7] px-4 py-1.5 text-xs font-semibold text-[#141413] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{busy ? 'Starting...' : 'Start'}</span>
                </button>
              )}

              {hasConversation && (
                <button
                  type="button"
                  onClick={() => void submitIntervention()}
                  disabled={!canIntervene}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#EAB36B]/30 bg-[#262016] px-3.5 py-1.5 text-xs font-semibold text-[#EAB36B] transition-colors hover:bg-[#30281B] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB36B]/60"
                >
                  <CornerDownRight className="h-3.5 w-3.5" />
                  <span>
                    {busy
                      ? 'Sending...'
                      : isActive
                        ? 'Send direction'
                        : 'Steer & resume'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onStep}
                disabled={!canStep}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#252422] px-3.5 py-1.5 text-xs font-medium text-[#F5F5F7] transition-colors hover:bg-[#2F2D2B] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
              >
                <StepForward className="h-3.5 w-3.5" />
                <span>Step (+1)</span>
              </button>

              <button
                type="button"
                onClick={onClear}
                disabled={busy || (!hasConversation && starterPrompt === '.')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#8E8E93] transition-colors hover:bg-white/[0.05] hover:text-[#F5F5F7] disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            </div>

            <div className="hidden pr-1 text-xs text-[#7C7C82] sm:block">
              {isActive
                ? 'Runs in cloud if tab closes'
                : hasConversation
                  ? 'Enter to steer and resume'
                  : 'Enter or Start'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
