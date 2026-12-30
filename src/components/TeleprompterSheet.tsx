import { useEffect, useState } from 'react';
import { X, Sparkles, RefreshCw, Bot, MessageSquareQuote, HelpCircle } from 'lucide-react';
import { api } from '../lib/api';
import type { CallScript, Contact, ProductId } from '../types';

interface TeleprompterSheetProps {
  open: boolean;
  productId: ProductId;
  contact?: Partial<Contact> | null;
  phone?: string;
  name?: string;
  onClose: () => void;
  onScriptSaved?: (contactId: string, script: CallScript) => void;
}

export function TeleprompterSheet({
  open,
  productId,
  contact,
  phone,
  name,
  onClose,
  onScriptSaved,
}: TeleprompterSheetProps) {
  const [script, setScript] = useState<CallScript | null>(contact?.aiScript || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [activeObjectionIdx, setActiveObjectionIdx] = useState<number>(0);

  const loadScript = async (forceRefresh = false) => {
    if (!forceRefresh && contact?.aiScript) {
      setScript(contact.aiScript);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.generateScript({
        productId,
        contactId: contact?.id,
        phone: contact?.phone || phone,
        name: contact?.name || name,
        company: contact?.company,
        customNote: customNote.trim() || undefined,
      });
      setScript(res.script);
      setActiveObjectionIdx(0);
      if (res.contactId && onScriptSaved) {
        onScriptSaved(res.contactId, res.script);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate script.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCustomNote('');
    setActiveObjectionIdx(0);
    if (contact?.aiScript) {
      setScript(contact.aiScript);
    } else {
      void loadScript(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, productId, contact?.id, phone]);

  if (!open) return null;

  const displayName = contact?.name || name || phone || 'Prospect';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg surface-card rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Teleprompter · {displayName}
              </h2>
              {script && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide bg-violet-500/12 text-violet-700 dark:text-violet-300 shrink-0">
                  {script.source === 'gemini' ? 'Gemini' : 'Playbook'}
                </span>
              )}
            </div>
            {contact?.company && (
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {contact.company}
                {contact.city ? ` · ${contact.city}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 space-y-4">
          {contact?.aiContext && (
            <div className="rounded-2xl bg-blue-500/8 border border-blue-500/20 p-3 text-xs text-[var(--text-secondary)]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300 mb-1">
                Caller Intel (from Muse / Notes)
              </div>
              <p className="leading-relaxed whitespace-pre-line">{contact.aiContext}</p>
            </div>
          )}

          {/* Extra live context + regenerate */}
          <div className="flex items-center gap-2">
            <input
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Optional: e.g. 'Front desk answered', 'Busy clinic'..."
              className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
            />
            <button
              type="button"
              onClick={() => void loadScript(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Writing…' : 'Refresh'}</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          {loading && !script ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Tailoring script for {displayName}…
            </div>
          ) : (
            script && (
              <div className="space-y-3.5">
                <ScriptCard label="1 · Opener" icon={<MessageSquareQuote className="w-3.5 h-3.5 text-emerald-500" />}>
                  <p className="text-[15px] leading-relaxed font-medium text-[var(--text-primary)]">
                    &ldquo;{script.opener}&rdquo;
                  </p>
                </ScriptCard>

                <ScriptCard label="2 · Discovery Questions" icon={<HelpCircle className="w-3.5 h-3.5 text-blue-500" />}>
                  <ul className="space-y-1.5 text-sm text-[var(--text-primary)] list-disc pl-4">
                    {script.discoveryQuestions.map((q, i) => (
                      <li key={i} className="leading-snug">
                        {q}
                      </li>
                    ))}
                  </ul>
                </ScriptCard>

                <ScriptCard label="3 · Value Pitch">
                  <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                    {script.valuePitch}
                  </p>
                </ScriptCard>

                <div className="rounded-2xl bg-violet-500/10 border border-violet-500/25 p-3.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300 mb-1">
                    <Bot className="w-3.5 h-3.5" />
                    <span>4 · Transition to Live AI Demo</span>
                  </div>
                  <p className="text-sm font-medium leading-relaxed text-[var(--text-primary)]">
                    &ldquo;{script.aiDemoTransition}&rdquo;
                  </p>
                </div>

                {/* One-tap Objection Rebuttals */}
                {script.objections.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Objection Rebuttals (tap one)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {script.objections.map((obj, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActiveObjectionIdx(idx)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border transition ${
                            activeObjectionIdx === idx
                              ? 'bg-slate-900 dark:bg-violet-600 text-white border-transparent'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:opacity-90'
                          }`}
                        >
                          {obj.label}
                        </button>
                      ))}
                    </div>
                    {script.objections[activeObjectionIdx] && (
                      <div className="rounded-2xl bg-[var(--bg-subtle)] p-3.5 text-sm leading-relaxed text-[var(--text-primary)]">
                        &ldquo;{script.objections[activeObjectionIdx].rebuttal}&rdquo;
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function ScriptCard({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)] p-3.5">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
        {icon}
        <span>{label}</span>
      </div>
      {children}
    </div>
  );
}
