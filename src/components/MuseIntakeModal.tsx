import { useRef, useState } from 'react';
import { X, Upload, Sparkles, FileText, CheckCircle2, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import type { Contact, ProductId } from '../types';

interface MuseIntakeModalProps {
  open: boolean;
  defaultTarget?: ProductId | 'auto';
  geminiConfigured: boolean;
  onClose: () => void;
  onImported: (contacts: Contact[], breakdown: { enamelsoft: number; baydispatch: number }) => void;
  onSwitchProductQueue: (productId: ProductId) => void;
}

export function MuseIntakeModal({
  open,
  defaultTarget = 'auto',
  geminiConfigured,
  onClose,
  onImported,
  onSwitchProductQueue,
}: MuseIntakeModalProps) {
  const [markdown, setMarkdown] = useState('');
  const [targetProduct, setTargetProduct] = useState<ProductId | 'auto'>(defaultTarget);
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchName, setBatchName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    count: number;
    breakdown: { enamelsoft: number; baydispatch: number };
    batchName: string;
    batchDate: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setMarkdown(text);
    const cleanedName = file.name.replace(/\.(md|markdown|txt)$/i, '');
    if (!batchName.trim()) setBatchName(cleanedName);
    setResult(null);
    setError('');
  };

  const handleSubmit = async () => {
    if (!markdown.trim()) return;
    setParsing(true);
    setError('');
    setResult(null);
    try {
      const res = await api.parseMuseCallList(markdown.trim(), {
        targetProduct,
        batchDate: batchDate || undefined,
        batchName: batchName.trim() || undefined,
      });
      onImported(res.contacts, res.breakdown);
      setResult({
        count: res.count,
        breakdown: res.breakdown,
        batchName: res.batchName,
        batchDate: res.batchDate,
      });
      setMarkdown('');
      setBatchName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse Muse Markdown list.');
    } finally {
      setParsing(false);
    }
  };

  const handleClose = () => {
    setResult(null);
    setError('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={handleClose}
    >
      <div
        className="w-full sm:max-w-xl surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>Centralized Muse Lead Intake</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Drop any Muse <code className="font-mono">.md</code> file — Gemini routes each lead into EnamelSoft or BayDispatch with its US time zone.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto space-y-4 pr-0.5">
          {!geminiConfigured && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              Add <code className="font-mono font-semibold">GEMINI_API_KEY</code> on the server to enable automatic Muse list parsing &amp; routing.
            </div>
          )}

          {/* Routing target selector */}
          <div>
            <span className="block text-[11px] font-medium text-[var(--text-muted)] mb-1.5">
              Route Leads To
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
              <button
                type="button"
                onClick={() => setTargetProduct('auto')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold transition ${
                  targetProduct === 'auto'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Auto-Route (AI)
              </button>
              <button
                type="button"
                onClick={() => setTargetProduct('enamelsoft')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold transition ${
                  targetProduct === 'enamelsoft'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                EnamelSoft
              </button>
              <button
                type="button"
                onClick={() => setTargetProduct('baydispatch')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold transition ${
                  targetProduct === 'baydispatch'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                BayDispatch
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                List Date
              </span>
              <input
                type="date"
                value={batchDate}
                onChange={(e) => setBatchDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                Batch Name (auto-filled from file)
              </span>
              <input
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
                placeholder="e.g. Daily Muse Leads"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--text-muted)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                Markdown Content
              </span>
              <input
                ref={fileRef}
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                className="hidden"
                onChange={handleFileSelected}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-primary)] hover:opacity-90 transition"
              >
                <Upload className="w-3 h-3" />
                <span>Upload .md file</span>
              </button>
            </div>
            <textarea
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              rows={7}
              placeholder="Paste mixed or single-product Muse leads here — dental practices route to EnamelSoft, towing/HVAC/plumbing/dispatch/logistics route to BayDispatch..."
              className="w-full rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-3.5 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-violet-500/30 resize-y"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          {result && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Organized {result.count} lead{result.count === 1 ? '' : 's'} into &ldquo;{result.batchName}&rdquo; ({result.batchDate})
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSwitchProductQueue('enamelsoft');
                    handleClose();
                  }}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition"
                >
                  <span>EnamelSoft: {result.breakdown.enamelsoft}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSwitchProductQueue('baydispatch');
                    handleClose();
                  }}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-800 dark:text-indigo-200 text-xs font-semibold transition"
                >
                  <span>BayDispatch: {result.breakdown.baydispatch}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-4 mt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:opacity-90 transition"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={parsing || !markdown.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition disabled:opacity-50"
          >
            <Sparkles className={`w-3.5 h-3.5 ${parsing ? 'animate-spin' : ''}`} />
            <span>
              {parsing
                ? 'Routing with Gemini…'
                : targetProduct === 'auto'
                ? 'Auto-Route & Save Leads'
                : `Save to ${targetProduct === 'baydispatch' ? 'BayDispatch' : 'EnamelSoft'}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
