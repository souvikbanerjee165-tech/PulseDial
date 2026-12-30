import { AlertTriangle, Phone, ArrowLeftRight, X } from 'lucide-react';
import { formatPhoneDisplay, formatRelativeTime } from '../lib/phone';
import type { ProductId } from '../types';

interface CallerIdMismatchModalProps {
  open: boolean;
  targetNumber: string;
  targetName?: string;
  previousCallerId: string;
  previousCalledAt?: string;
  previousProduct?: ProductId;
  currentCallerId: string;
  onUsePrevious: () => void;
  onContinueCurrent: () => void;
  onCancel: () => void;
}

export function CallerIdMismatchModal({
  open,
  targetNumber,
  targetName,
  previousCallerId,
  previousCalledAt,
  previousProduct,
  currentCallerId,
  onUsePrevious,
  onContinueCurrent,
  onCancel,
}: CallerIdMismatchModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onCancel}
    >
      <div
        className="w-full sm:max-w-md surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Different Caller ID Selected
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {targetName ? `${targetName} · ` : ''}
                <span className="font-mono">{formatPhoneDisplay(targetNumber)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-[var(--bg-subtle)] p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">Previously called from</span>
            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[var(--text-primary)]">
              {previousProduct && (
                <span
                  className={`px-1.5 py-0.5 rounded font-sans text-[9px] font-semibold uppercase tracking-wide ${
                    previousProduct === 'baydispatch'
                      ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {previousProduct === 'baydispatch' ? 'BayDispatch' : 'EnamelSoft'}
                </span>
              )}
              {formatPhoneDisplay(previousCallerId)}
            </span>
          </div>
          {previousCalledAt && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--text-muted)]">Last dialed</span>
              <span className="text-[var(--text-secondary)]">
                {formatRelativeTime(previousCalledAt)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <span className="text-[var(--text-muted)]">Currently selected</span>
            <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
              {currentCallerId ? formatPhoneDisplay(currentCallerId) : 'Default'}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onUsePrevious}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition"
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>Call from {formatPhoneDisplay(previousCallerId)} instead</span>
          </button>

          <button
            type="button"
            onClick={onContinueCurrent}
            className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-[var(--text-primary)] text-xs font-medium flex items-center justify-center gap-2 transition"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>
              Continue with {currentCallerId ? formatPhoneDisplay(currentCallerId) : 'current'}
            </span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2 rounded-xl text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
