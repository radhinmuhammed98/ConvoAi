'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Cloud,
  Copy,
  RefreshCw,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CloudStatusInfo } from '@/lib/types';

interface CloudStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function CloudStatusModal({
  isOpen,
  onClose,
}: CloudStatusModalProps) {
  const [status, setStatus] = useState<CloudStatusInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [origin, setOrigin] = useState('');

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/cloud/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as CloudStatusInfo;
        setStatus(data);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setOrigin(window.location.origin);
      setCheckResult(null);
      void fetchStatus();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fetchStatus, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const wakeUrl = origin ? `${origin}/api/cloud/tick` : '/api/cloud/tick';

  const handleCopyWakeUrl = async () => {
    try {
      await navigator.clipboard.writeText(wakeUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleCheckActiveRuns = async () => {
    setChecking(true);
    setCheckResult(null);
    try {
      const res = await fetch('/api/cloud/tick?holdMs=500', {
        method: 'POST',
      });
      if (res.status === 401) {
        setCheckResult('Protected by your configured scheduler secret.');
      } else if (res.ok) {
        const data = (await res.json()) as {
          activeCount: number;
          resumedCount: number;
        };
        setCheckResult(
          `${data.activeCount} active ${data.activeCount === 1 ? 'conversation' : 'conversations'}, ${data.resumedCount} resumed.`
        );
        void fetchStatus();
      } else {
        setCheckResult('Could not reach the cloud runner. Try again in a moment.');
      }
    } catch {
      setCheckResult('Network error while checking the cloud runner.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-runner-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#1C1B1A] text-[#F5F5F7] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Cloud className="h-4 w-4 text-[#8AB4F8]" />
                <h2
                  id="cloud-runner-modal-title"
                  className="text-sm font-semibold tracking-tight text-[#F5F5F7]"
                >
                  Always-on cloud runner
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close cloud runner dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8E8E93] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="space-y-4 p-5 text-xs leading-relaxed text-[#B4B4B9]">
              {/* Status summary */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/[0.07] bg-[#151514] p-3.5">
                  <div className="flex items-center gap-1.5 text-[#8E8E93]">
                    <Server className="h-3.5 w-3.5 text-[#8AB4F8]" />
                    <span>Active runs</span>
                  </div>
                  <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F5F5F7]">
                    {loading || !status ? '—' : status.activeSessionCount}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-[#151514] p-3.5">
                  <div className="flex items-center gap-1.5 text-[#8E8E93]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#7DD3A8]" />
                    <span>Automatic resume</span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#F5F5F7]">
                    {loading || !status
                      ? '—'
                      : status.hasServerGeminiKey
                        ? 'Ready'
                        : 'Needs workspace key'}
                  </p>
                </div>
              </div>

              <p className="text-[#8E8E93]">
                Running conversations continue on the server after you close
                this tab. When both bots use Google Gemini with the workspace
                key, they resume automatically if the cloud server restarts.
              </p>

              {/* Keep-awake URL */}
              <div className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#151514] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#F5F5F7]">
                    Keep cloud server awake
                  </span>
                  {status?.hasCronSecret && (
                    <span className="text-[11px] text-[#EAB36B]">
                      Secret protection on
                    </span>
                  )}
                </div>
                <p className="text-[#8E8E93]">
                  After publishing your app live, schedule a 1-minute ping to
                  this address with Cloud Scheduler or an uptime monitor so
                  conversations keep running around the clock.
                </p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.07] bg-[#1C1B1A] px-3 py-2 font-mono text-[11px] text-[#8AB4F8]">
                    {wakeUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyWakeUrl()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#262523] px-3 text-[11px] font-medium text-[#F5F5F7] transition-colors hover:bg-[#302E2B] whitespace-nowrap shrink-0"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#7DD3A8]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy link</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCheckActiveRuns()}
                    disabled={checking}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#8AB4F8]/25 bg-[#1B2330] px-3 text-[11px] font-medium text-[#A8C7FA] transition-colors hover:bg-[#222C3D] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {checking ? 'Checking...' : 'Check active runs'}
                    </span>
                  </button>
                  {checkResult && (
                    <span className="text-[11px] text-[#7DD3A8]">
                      {checkResult}
                    </span>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-[#6E6E73]">
                API keys entered in the sidebar stay on this browser only and
                are never saved to your database.
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
