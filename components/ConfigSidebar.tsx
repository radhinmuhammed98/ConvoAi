'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronDown,
  Cloud,
  Eye,
  EyeOff,
  History,
  LogIn,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { formatSessionDate } from '@/lib/conversation';
import {
  PROVIDER_PRESETS,
  findMatchingPreset,
  type BotConfig,
  type BotId,
  type GlobalSettings,
  type ProviderType,
  type ServerSessionSummary,
} from '@/lib/types';

export type SidebarView = 'config' | 'sessions';

interface ConfigSidebarProps {
  isOpen: boolean;
  view: SidebarView;
  onViewChange: (view: SidebarView) => void;
  onClose: () => void;
  botA: BotConfig;
  botB: BotConfig;
  settings: GlobalSettings;
  sessions: ServerSessionSummary[];
  activeSessionId: string | null;
  isSignedIn: boolean;
  onSignIn: () => void;
  onUpdateBot: (botId: BotId, patch: Partial<BotConfig>) => void;
  onUpdateSettings: (patch: Partial<GlobalSettings>) => void;
  onResetDefaults: () => void;
  onNewSession: () => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

export default function ConfigSidebar({
  isOpen,
  view,
  onViewChange,
  onClose,
  botA,
  botB,
  settings,
  sessions,
  activeSessionId,
  isSignedIn,
  onSignIn,
  onUpdateBot,
  onUpdateSettings,
  onResetDefaults,
  onNewSession,
  onSelectSession,
  onDeleteSession,
}: ConfigSidebarProps) {
  const [activeBotTab, setActiveBotTab] = useState<BotId>('A');
  const [showKeys, setShowKeys] = useState<{ A: boolean; B: boolean }>({
    A: false,
    B: false,
  });
  const [customModeByBot, setCustomModeByBot] = useState<{
    A: boolean;
    B: boolean;
  }>({
    A: false,
    B: false,
  });
  const [editingDelay, setEditingDelay] = useState<string | null>(null);

  const currentBot = activeBotTab === 'A' ? botA : botB;
  const isBotA = activeBotTab === 'A';
  const matchedPreset = findMatchingPreset(
    currentBot.provider,
    currentBot.baseUrl
  );
  const isCustomMode = customModeByBot[activeBotTab] || matchedPreset === null;
  const selectedPresetValue = isCustomMode ? 'custom' : matchedPreset.id;

  const handleSelectPresetOrCustom = (presetId: string) => {
    if (presetId === 'custom') {
      setCustomModeByBot((prev) => ({ ...prev, [activeBotTab]: true }));
      if (currentBot.provider === 'gemini') {
        onUpdateBot(activeBotTab, {
          provider: 'openai-compatible',
          baseUrl:
            currentBot.baseUrl &&
            currentBot.baseUrl !== 'https://api.openai.com/v1'
              ? currentBot.baseUrl
              : '',
        });
      }
      return;
    }

    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;

    setCustomModeByBot((prev) => ({ ...prev, [activeBotTab]: false }));
    const changedEndpoint =
      currentBot.provider !== preset.provider ||
      currentBot.baseUrl.trim() !== preset.baseUrl;

    onUpdateBot(activeBotTab, {
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      ...(changedEndpoint ? { model: preset.defaultModel } : {}),
    });
  };

  const handleCustomProtocolChange = (protocol: ProviderType) => {
    const patch: Partial<BotConfig> = { provider: protocol };
    if (protocol === 'anthropic' && !currentBot.model.trim()) {
      patch.model = 'claude-sonnet-4-5';
    } else if (protocol === 'gemini' && !currentBot.model.trim()) {
      patch.model = 'gemini-3.5-flash-lite';
    }
    onUpdateBot(activeBotTab, patch);
  };

  const toggleKeyVisibility = (id: BotId) => {
    setShowKeys((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const nativePresets = PROVIDER_PRESETS.filter((p) => p.group === 'native');
  const cloudPresets = PROVIDER_PRESETS.filter((p) => p.group === 'cloud');
  const suggestedModels = isCustomMode
    ? []
    : matchedPreset?.suggestedModels ?? [];
  const keyPlaceholder = isCustomMode
    ? currentBot.provider === 'gemini'
      ? 'Optional — uses workspace key if blank'
      : 'API key (optional if endpoint needs none)'
    : matchedPreset?.keyPlaceholder ?? 'API key';
  const modelPlaceholder = isCustomMode
    ? currentBot.provider === 'anthropic'
      ? 'claude-sonnet-4-5'
      : currentBot.provider === 'gemini'
        ? 'gemini-3.5-flash-lite'
        : 'model-id'
    : matchedPreset?.defaultModel ?? 'model-id';

  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <>
          {/* Mobile backdrop */}
          <motion.div
            key="sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-30 bg-black/70 backdrop-blur-[2px] lg:hidden"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.aside
            key="sidebar-rail"
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -20, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Models and sessions"
            className="fixed inset-y-0 left-0 z-40 flex w-[320px] max-w-[90vw] flex-col border-r border-white/[0.07] bg-[#191817] lg:static lg:z-auto lg:w-[320px] lg:shrink-0"
          >
            {/* Sidebar Header with Clean Bottom-Bordered Tabs */}
            <div className="flex h-14 shrink-0 items-stretch justify-between gap-2 border-b border-white/[0.07] px-4">
              <div
                role="tablist"
                aria-label="Sidebar mode"
                className="flex flex-1 items-stretch gap-5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'config'}
                  onClick={() => onViewChange('config')}
                  className={`inline-flex items-center gap-1.5 border-b-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60 ${
                    view === 'config'
                      ? 'border-[#F5F5F7] text-[#F5F5F7]'
                      : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Models</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'sessions'}
                  onClick={() => onViewChange('sessions')}
                  className={`inline-flex items-center gap-1.5 border-b-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60 ${
                    view === 'sessions'
                      ? 'border-[#F5F5F7] text-[#F5F5F7]'
                      : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    Sessions{sessions.length > 0 ? ` (${sessions.length})` : ''}
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Collapse sidebar"
                className="my-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8E8E93] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* View 1: Model Configuration & Run Settings */}
            {view === 'config' ? (
              <>
                <div className="flex-1 overflow-y-auto px-5 py-5">
                  {/* Bot Selector Tabs */}
                  <div
                    role="tablist"
                    aria-label="Select model to configure"
                    className="grid grid-cols-2 border-b border-white/[0.07]"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeBotTab === 'A'}
                      onClick={() => setActiveBotTab('A')}
                      className={`-mb-px flex items-center justify-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60 ${
                        activeBotTab === 'A'
                          ? 'border-[#8AB4F8] text-[#8AB4F8]'
                          : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <span className="truncate">{botA.name || 'Bot A'}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeBotTab === 'B'}
                      onClick={() => setActiveBotTab('B')}
                      className={`-mb-px flex items-center justify-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E59866]/60 ${
                        activeBotTab === 'B'
                          ? 'border-[#E59866] text-[#E59866]'
                          : 'border-transparent text-[#8E8E93] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <span className="truncate">{botB.name || 'Bot B'}</span>
                    </button>
                  </div>

                  {/* Bot Fields */}
                  <div className="mt-5 space-y-4">
                    {/* Name */}
                    <div>
                      <label
                        htmlFor={`bot-${activeBotTab}-name`}
                        className="mb-1.5 block text-xs font-medium text-[#B4B4B9]"
                      >
                        Bot name
                      </label>
                      <input
                        id={`bot-${activeBotTab}-name`}
                        type="text"
                        value={currentBot.name}
                        onChange={(e) =>
                          onUpdateBot(activeBotTab, { name: e.target.value })
                        }
                        placeholder={isBotA ? 'Bot A' : 'Bot B'}
                        maxLength={40}
                        className="w-full rounded-xl border border-white/[0.08] bg-[#141413] px-3 py-2 text-sm text-[#F5F5F7] placeholder:text-[#6E6E73] transition-colors focus:border-[#8AB4F8]/60 focus:outline-none"
                      />
                    </div>

                    {/* Provider Preset + Custom Selector */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label
                          htmlFor={`bot-${activeBotTab}-provider`}
                          className="text-xs font-medium text-[#B4B4B9]"
                        >
                          Provider
                        </label>
                        {!isCustomMode && (
                          <button
                            type="button"
                            onClick={() => handleSelectPresetOrCustom('custom')}
                            className="text-[11px] text-[#8E8E93] transition-colors hover:text-[#F5F5F7]"
                          >
                            Use custom
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <select
                          id={`bot-${activeBotTab}-provider`}
                          value={selectedPresetValue}
                          onChange={(e) =>
                            handleSelectPresetOrCustom(e.target.value)
                          }
                          className="w-full appearance-none rounded-xl border border-white/[0.08] bg-[#141413] py-2 pl-3 pr-9 text-sm text-[#F5F5F7] transition-colors focus:border-[#8AB4F8]/60 focus:outline-none"
                        >
                          <optgroup label="Built-in">
                            {nativePresets.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.label}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Presets">
                            {cloudPresets.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.label}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Custom">
                            <option value="custom">Custom endpoint…</option>
                          </optgroup>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E8E93]" />
                      </div>
                    </div>

                    {/* API Format selector (Custom endpoint only) */}
                    {isCustomMode && (
                      <div>
                        <span className="mb-1.5 block text-xs font-medium text-[#B4B4B9]">
                          API format
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'openai-compatible', label: 'OpenAI' },
                              { id: 'anthropic', label: 'Anthropic' },
                              { id: 'gemini', label: 'Gemini' },
                            ] as const
                          ).map((fmt) => {
                            const active = currentBot.provider === fmt.id;
                            return (
                              <button
                                key={fmt.id}
                                type="button"
                                onClick={() =>
                                  handleCustomProtocolChange(fmt.id)
                                }
                                className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60 ${
                                  active
                                    ? isBotA
                                      ? 'border-[#8AB4F8]/35 bg-[#1B2330] text-[#A8C7FA]'
                                      : 'border-[#E59866]/35 bg-[#291F18] text-[#F0B48C]'
                                    : 'border-white/[0.08] bg-[#141413] text-[#8E8E93] hover:border-white/[0.15] hover:text-[#F5F5F7]'
                                }`}
                              >
                                {fmt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Base URL (shown for all non-default-Gemini providers & custom mode) */}
                    {(isCustomMode || currentBot.provider !== 'gemini') && (
                      <div>
                        <label
                          htmlFor={`bot-${activeBotTab}-baseurl`}
                          className="mb-1.5 block text-xs font-medium text-[#B4B4B9]"
                        >
                          Base URL
                          {isCustomMode && currentBot.provider === 'gemini' && (
                            <span className="ml-1 font-normal text-[#6E6E73]">
                              (optional)
                            </span>
                          )}
                        </label>
                        <input
                          id={`bot-${activeBotTab}-baseurl`}
                          type="url"
                          value={currentBot.baseUrl}
                          onChange={(e) => {
                            const nextUrl = e.target.value;
                            const nextMatch = findMatchingPreset(
                              currentBot.provider,
                              nextUrl
                            );
                            if (!nextMatch) {
                              setCustomModeByBot((prev) => ({
                                ...prev,
                                [activeBotTab]: true,
                              }));
                            }
                            onUpdateBot(activeBotTab, { baseUrl: nextUrl });
                          }}
                          placeholder={
                            currentBot.provider === 'anthropic'
                              ? 'https://api.anthropic.com/v1'
                              : currentBot.provider === 'gemini'
                                ? 'https://generativelanguage.googleapis.com'
                                : 'https://api.example.com/v1'
                          }
                          className={`w-full rounded-xl border bg-[#141413] px-3 py-2 font-mono text-xs text-[#F5F5F7] placeholder:text-[#6E6E73] transition-colors focus:outline-none ${
                            currentBot.provider === 'gemini' ||
                            currentBot.baseUrl.trim()
                              ? 'border-white/[0.08] focus:border-[#8AB4F8]/60'
                              : 'border-[#E59866]/55 focus:border-[#E59866]'
                          }`}
                        />
                        {isCustomMode && (
                          <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6E73]">
                            {currentBot.provider === 'anthropic'
                              ? 'Appends /messages automatically unless already included.'
                              : currentBot.provider === 'gemini'
                                ? 'Optional HTTPS Gemini gateway URL.'
                                : 'Appends /chat/completions automatically unless already included.'}
                          </p>
                        )}
                      </div>
                    )}

                    {/* API Key */}
                    <div>
                      <label
                        htmlFor={`bot-${activeBotTab}-apikey`}
                        className="mb-1.5 block text-xs font-medium text-[#B4B4B9]"
                      >
                        API key
                      </label>
                      <div className="relative">
                        <input
                          id={`bot-${activeBotTab}-apikey`}
                          type={showKeys[activeBotTab] ? 'text' : 'password'}
                          value={currentBot.apiKey}
                          onChange={(e) =>
                            onUpdateBot(activeBotTab, { apiKey: e.target.value })
                          }
                          autoComplete="off"
                          spellCheck={false}
                          placeholder={keyPlaceholder}
                          className="w-full rounded-xl border border-white/[0.08] bg-[#141413] py-2 pl-3 pr-10 font-mono text-xs text-[#F5F5F7] placeholder:font-sans placeholder:text-[#6E6E73] transition-colors focus:border-[#8AB4F8]/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => toggleKeyVisibility(activeBotTab)}
                          aria-label={
                            showKeys[activeBotTab] ? 'Hide API key' : 'Show API key'
                          }
                          className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#8E8E93] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
                        >
                          {showKeys[activeBotTab] ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6E73]">
                        Stored in this browser only.
                        {currentBot.provider === 'gemini'
                          ? ' Leave blank to use the workspace Gemini key.'
                          : ''}
                      </p>
                    </div>

                    {/* Model Name */}
                    <div>
                      <label
                        htmlFor={`bot-${activeBotTab}-model`}
                        className="mb-1.5 block text-xs font-medium text-[#B4B4B9]"
                      >
                        Model name
                      </label>
                      <input
                        id={`bot-${activeBotTab}-model`}
                        type="text"
                        value={currentBot.model}
                        onChange={(e) =>
                          onUpdateBot(activeBotTab, { model: e.target.value })
                        }
                        placeholder={modelPlaceholder}
                        spellCheck={false}
                        className={`w-full rounded-xl border bg-[#141413] px-3 py-2 font-mono text-xs text-[#F5F5F7] placeholder:text-[#6E6E73] transition-colors focus:outline-none ${
                          currentBot.model.trim()
                            ? 'border-white/[0.08] focus:border-[#8AB4F8]/60'
                            : 'border-[#E59866]/55 focus:border-[#E59866]'
                        }`}
                      />
                      {suggestedModels.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#6E6E73]">
                          {suggestedModels.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => onUpdateBot(activeBotTab, { model: m })}
                              className={`font-mono transition-colors hover:text-[#F5F5F7] ${
                                currentBot.model === m
                                  ? 'text-[#F5F5F7] underline underline-offset-4'
                                  : 'text-[#6E6E73]'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* System Prompt */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label
                          htmlFor={`bot-${activeBotTab}-system`}
                          className="text-xs font-medium text-[#B4B4B9]"
                        >
                          System prompt{' '}
                          <span className="font-normal text-[#6E6E73]">
                            (optional)
                          </span>
                        </label>
                        {currentBot.systemPrompt.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateBot(activeBotTab, { systemPrompt: '' })
                            }
                            className="text-[11px] text-[#8E8E93] transition-colors hover:text-[#F5F5F7]"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <textarea
                        id={`bot-${activeBotTab}-system`}
                        rows={3}
                        value={currentBot.systemPrompt}
                        onChange={(e) =>
                          onUpdateBot(activeBotTab, { systemPrompt: e.target.value })
                        }
                        placeholder="Blank by default for direct model-to-model replies"
                        className="w-full resize-y rounded-xl border border-white/[0.08] bg-[#141413] px-3 py-2 text-xs leading-relaxed text-[#F5F5F7] placeholder:text-[#6E6E73] transition-colors focus:border-[#8AB4F8]/60 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Divider */}
                  <div className="my-6 border-t border-white/[0.07]" />

                  {/* Run Settings */}
                  <div>
                    <h2 className="mb-3.5 text-xs font-semibold text-[#F5F5F7]">
                      Run settings
                    </h2>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-1">
                          <label
                            htmlFor="global-max-turns"
                            className="text-xs font-medium text-[#8E8E93]"
                          >
                            Max turns
                          </label>
                          {settings.maxTurns !== null && (
                            <button
                              type="button"
                              onClick={() => onUpdateSettings({ maxTurns: null })}
                              className="text-[11px] text-[#8E8E93] transition-colors hover:text-[#F5F5F7]"
                            >
                              Unlimited
                            </button>
                          )}
                        </div>
                        <input
                          id="global-max-turns"
                          type="number"
                          min={1}
                          max={100000}
                          step={1}
                          value={settings.maxTurns ?? ''}
                          placeholder="Unlimited"
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              onUpdateSettings({ maxTurns: null });
                              return;
                            }
                            const parsed = parseInt(raw, 10);
                            if (!Number.isNaN(parsed) && parsed >= 1) {
                              onUpdateSettings({
                                maxTurns: Math.min(100000, parsed),
                              });
                            }
                          }}
                          className="w-full rounded-xl border border-white/[0.08] bg-[#141413] px-3 py-2 font-mono text-sm tabular-nums text-[#F5F5F7] placeholder:font-sans placeholder:text-xs placeholder:text-[#6E6E73] transition-colors focus:border-[#8AB4F8]/60 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="global-delay"
                          className="mb-1.5 block text-xs font-medium text-[#8E8E93]"
                        >
                          Delay (seconds)
                        </label>
                        <input
                          id="global-delay"
                          type="number"
                          min={0}
                          max={300}
                          step={0.5}
                          value={
                            editingDelay !== null
                              ? editingDelay
                              : String(settings.delaySeconds)
                          }
                          onFocus={() =>
                            setEditingDelay(String(settings.delaySeconds))
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setEditingDelay(raw);
                            const parsed = parseFloat(raw);
                            if (!Number.isNaN(parsed) && parsed >= 0) {
                              onUpdateSettings({
                                delaySeconds: Math.min(300, parsed),
                              });
                            }
                          }}
                          onBlur={() => {
                            if (
                              editingDelay !== null &&
                              editingDelay.trim() === ''
                            ) {
                              onUpdateSettings({ delaySeconds: 0 });
                            }
                            setEditingDelay(null);
                          }}
                          className="w-full rounded-xl border border-white/[0.08] bg-[#141413] px-3 py-2 font-mono text-sm tabular-nums text-[#F5F5F7] transition-colors focus:border-[#8AB4F8]/60 focus:outline-none"
                        />
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-[#6E6E73]">
                      Leave Max turns blank for endless runs. Active loops keep
                      running on the server even when you close this tab.
                    </p>
                  </div>
                </div>

                {/* Footer */}
                <div className="flex shrink-0 items-center justify-between border-t border-white/[0.07] px-5 py-3">
                  <button
                    type="button"
                    onClick={onResetDefaults}
                    className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-[#8E8E93] transition-colors hover:text-[#F5F5F7] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset defaults</span>
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[#6E6E73]">
                    {isSignedIn ? (
                      <>
                        <Cloud className="h-3 w-3 text-[#7DD3A8]" />
                        <span>Saved to account</span>
                      </>
                    ) : (
                      <span>Saved on device</span>
                    )}
                  </span>
                </div>
              </>
            ) : (
              /* View 2: Sessions List */
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="shrink-0 space-y-2 border-b border-white/[0.07] p-4">
                  <button
                    type="button"
                    onClick={onNewSession}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-[#F5F5F7] px-4 py-2 text-xs font-semibold text-[#141413] transition-colors hover:bg-white whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New session</span>
                  </button>

                  {!isSignedIn && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-[#8AB4F8]/25 bg-[#1B2330] px-3 py-2 text-xs font-medium text-[#A8C7FA] transition-colors hover:bg-[#222C3D] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign in to save online</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto px-3 py-3">
                  {sessions.length === 0 ? (
                    <div className="px-3 py-10 text-center">
                      <p className="text-xs font-medium text-[#B4B4B9]">
                        No saved sessions yet
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6E73]">
                        {isSignedIn
                          ? 'Start a new conversation and it will automatically save to your account.'
                          : 'Sign in with Google or start a conversation to save sessions here.'}
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-1">
                      {sessions.map((session) => {
                        const isSelected = session.id === activeSessionId;
                        const isLive =
                          session.status === 'running' ||
                          session.status === 'waiting';
                        return (
                          <li key={session.id} className="group relative">
                            <button
                              type="button"
                              onClick={() => onSelectSession(session.id)}
                              className={`w-full rounded-xl border px-3 py-2.5 pr-9 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AB4F8]/60 ${
                                isSelected
                                  ? 'border-white/[0.12] bg-[#242321]'
                                  : 'border-transparent bg-transparent hover:border-white/[0.06] hover:bg-white/[0.03]'
                              }`}
                            >
                              <div className="truncate text-xs font-medium text-[#F5F5F7]">
                                {session.title}
                              </div>
                              <div className="mt-1 flex items-center gap-2.5 font-mono text-[11px] tabular-nums text-[#6E6E73]">
                                {isLive && (
                                  <span className="font-sans font-medium text-[#7DD3A8]">
                                    Running
                                  </span>
                                )}
                                <span>
                                  {session.turnCount}{' '}
                                  {session.turnCount === 1 ? 'turn' : 'turns'}
                                </span>
                                <span>{formatSessionDate(session.updatedAt)}</span>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteSession(session.id);
                              }}
                              aria-label={`Delete session ${session.title}`}
                              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6E73] opacity-70 transition-colors hover:bg-[#33201E] hover:text-[#F28B82] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F28B82]/60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-between border-t border-white/[0.07] px-5 py-3 text-[11px] text-[#6E6E73]">
                  <span className="tabular-nums">
                    {sessions.length}{' '}
                    {sessions.length === 1 ? 'session' : 'sessions'}
                  </span>
                  <span>{isSignedIn ? 'Cloud synced' : 'This server only'}</span>
                </div>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
