import { useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Upload,
  Phone,
  FileText,
  CheckCircle2,
  SkipForward,
  AlertCircle,
  MapPin,
  Flame,
  Building2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatPhoneDisplay } from '../lib/phone';
import type { Contact, ProductId, UsTimeZone } from '../types';

interface QueueViewProps {
  activeProduct: ProductId;
  productLabel: string;
  contacts: Contact[];
  geminiConfigured: boolean;
  onContactsImported: (updated: Contact[]) => void;
  onUpdateContact: (id: string, patch: Partial<Contact>) => Promise<void>;
  onCall: (number: string, name?: string, city?: string) => void;
  onOpenTeleprompter: (contact: Contact) => void;
  onOpenMuseIntake: () => void;
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

export function QueueView({
  activeProduct,
  productLabel,
  contacts,
  geminiConfigured,
  onContactsImported,
  onUpdateContact,
  onCall,
  onOpenTeleprompter,
  onOpenMuseIntake,
}: QueueViewProps) {
  const [markdown, setMarkdown] = useState('');
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchName, setBatchName] = useState('');
  const [selectedBatch, setSelectedBatch] = useState<string>('all');
  const [tzFilter, setTzFilter] = useState<'all' | UsTimeZone>('all');
  const [showImporter, setShowImporter] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'pending' | 'all' | 'interested' | 'called'>('pending');
  const fileRef = useRef<HTMLInputElement>(null);
  const isBay = activeProduct === 'baydispatch';

  const batches = useMemo(() => {
    const map = new Map<string, { key: string; date: string; name: string; count: number }>();
    for (const c of contacts) {
      if (!c.queueBatchDate && !c.queueBatchName) continue;
      const date = c.queueBatchDate || c.createdAt.slice(0, 10);
      const name = c.queueBatchName || `Batch (${date})`;
      const key = `${date}::${name}`;
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { key, date, name, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [contacts]);

  const queuedContacts = useMemo(() => {
    return contacts
      .filter((c) => Boolean(c.queueOrder || c.aiContext || c.queueStatus))
      .filter((c) => {
        if (selectedBatch === 'all') return true;
        const date = c.queueBatchDate || c.createdAt.slice(0, 10);
        const name = c.queueBatchName || `Batch (${date})`;
        return `${date}::${name}` === selectedBatch;
      })
      .sort((a, b) => {
        // Sort newest batch date first, then priority, then queue order
        const ad = a.queueBatchDate || '';
        const bd = b.queueBatchDate || '';
        if (ad !== bd) return bd.localeCompare(ad);
        const ap = PRIORITY_RANK[a.priority || 'medium'];
        const bp = PRIORITY_RANK[b.priority || 'medium'];
        if (ap !== bp) return ap - bp;
        return (a.queueOrder ?? 999) - (b.queueOrder ?? 999);
      });
  }, [contacts, selectedBatch]);

  const filteredQueue = useMemo(() => {
    return queuedContacts.filter((c) => {
      if (tzFilter !== 'all' && c.timeZone !== tzFilter) return false;
      const st = c.queueStatus || 'pending';
      if (filter === 'pending') return st === 'pending';
      if (filter === 'interested') return st === 'interested' || st === 'booked';
      if (filter === 'called') return st === 'called' || st === 'skipped';
      return true;
    });
  }, [queuedContacts, filter, tzFilter]);

  const nextUp = useMemo(
    () =>
      queuedContacts.find(
        (c) => (tzFilter === 'all' || c.timeZone === tzFilter) && (c.queueStatus || 'pending') === 'pending'
      ) || null,
    [queuedContacts, tzFilter]
  );

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setMarkdown(text);
    const cleanedName = file.name.replace(/\.(md|markdown|txt)$/i, '');
    if (!batchName.trim()) setBatchName(cleanedName);
    setShowImporter(true);
  };

  const handleParseWithGemini = async () => {
    if (!markdown.trim()) return;
    setParsing(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await api.parseMuseCallList(markdown.trim(), {
        targetProduct: activeProduct,
        batchDate: batchDate || undefined,
        batchName: batchName.trim() || undefined,
      });
      onContactsImported(res.contacts);
      setStatusMsg(
        `Organized ${res.count} lead${res.count === 1 ? '' : 's'} into "${res.batchName}" (${res.batchDate}) for ${productLabel}.`
      );
      setSelectedBatch(`${res.batchDate}::${res.batchName}`);
      setMarkdown('');
      setBatchName('');
      setShowImporter(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse call list.');
    } finally {
      setParsing(false);
    }
  };

  const priorityBadge = (p?: Contact['priority']) => {
    if (p === 'high') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/12 text-rose-700 dark:text-rose-400">
          <Flame className="w-2.5 h-2.5" />
          P1 Hot
        </span>
      );
    }
    if (p === 'low') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--bg-subtle)] text-[var(--text-muted)]">
          P3 Low
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/12 text-amber-700 dark:text-amber-400">
        P2 Warm
      </span>
    );
  };

  return (
    <div className="px-4 py-4 sm:px-6 lg:py-8 max-w-4xl mx-auto w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <span>{productLabel} Queue</span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                isBay
                  ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              AI Prep
            </span>
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Upload a {productLabel} list or use Centralized Muse Intake to auto-route mixed leads.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            className="hidden"
            onChange={handleFileSelected}
          />
          <button
            type="button"
            onClick={onOpenMuseIntake}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition shadow-sm"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Muse Intake</span>
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Upload .md</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImporter((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition"
          >
            <span>Paste</span>
          </button>
        </div>
      </div>

      {!geminiConfigured && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Add <code className="font-mono font-semibold">GEMINI_API_KEY</code> to your local{' '}
            <code className="font-mono">.env</code> file (gitignored, never pushed to GitHub) and restart the server to unlock automatic Muse <code className="font-mono">.md</code> parsing, tailored scripts, and post-call audio coaching.
          </span>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* Markdown Importer Box */}
      {(showImporter || queuedContacts.length === 0) && (
        <div className="surface-card rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <FileText className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>Import Today&apos;s Muse Markdown List</span>
            </div>
            {queuedContacts.length > 0 && (
              <button
                type="button"
                onClick={() => setShowImporter(false)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Hide
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                List Date (for sorting multiple lists)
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
                Batch Name (auto-filled from .md filename)
              </span>
              <input
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
                placeholder="e.g. NJ Dentists Batch 2"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              />
            </label>
          </div>
          <textarea
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            rows={6}
            placeholder="Upload a .md file above or paste your Muse call list here (names, clinic names, phones, notes, pain points, reviews, anything)..."
            className="w-full rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-3.5 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-violet-500/30 resize-y"
          />
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleParseWithGemini()}
              disabled={parsing || !markdown.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${parsing ? 'animate-spin' : ''}`} />
              <span>{parsing ? 'Gemini is organizing…' : 'Organize & Save Queue with Gemini'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Next Up Hero Card */}
      {nextUp && (
        <div className="rounded-3xl bg-gradient-to-br from-slate-900 to-slate-800 text-white p-5 shadow-lg border border-white/10 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-400">
              Next Up · #{nextUp.queueOrder || 1}
            </span>
            {priorityBadge(nextUp.priority)}
          </div>

          <div>
            <h2 className="text-lg font-semibold tracking-tight">{nextUp.name}</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-0.5">
              <span className="font-mono">{formatPhoneDisplay(nextUp.phone)}</span>
              {nextUp.company && (
                <span className="inline-flex items-center gap-1">
                  · <Building2 className="w-3 h-3" /> {nextUp.company}
                </span>
              )}
              {nextUp.city && (
                <span className="inline-flex items-center gap-1">
                  · <MapPin className="w-3 h-3" /> {nextUp.city}
                </span>
              )}
            </div>
          </div>

          {(nextUp.notes || nextUp.aiContext) && (
            <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
              {nextUp.notes || nextUp.aiContext}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onCall(nextUp.phone, nextUp.name, nextUp.city)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold transition shadow-md shadow-emerald-500/25"
            >
              <Phone className="w-4 h-4 fill-current" />
              <span>Call Next</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenTeleprompter(nextUp)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium transition"
            >
              <Sparkles className="w-3.5 h-3.5 text-violet-300" />
              <span>Teleprompter</span>
            </button>
            <button
              type="button"
              onClick={() => void onUpdateContact(nextUp.id, { queueStatus: 'called' })}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-slate-200 text-xs font-medium transition"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Mark Called</span>
            </button>
            <button
              type="button"
              onClick={() => void onUpdateContact(nextUp.id, { queueStatus: 'skipped' })}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-slate-300 text-xs font-medium transition"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Skip</span>
            </button>
          </div>
        </div>
      )}

      {/* Filter Tabs + Date/Batch Selector */}
      {(queuedContacts.length > 0 || batches.length > 0) && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] w-fit">
              {(['pending', 'interested', 'called', 'all'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition ${
                    filter === tab
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
                {(['all', 'ET', 'CT', 'PT'] as const).map((tz) => (
                  <button
                    key={tz}
                    type="button"
                    onClick={() => setTzFilter(tz)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition ${
                      tzFilter === tz
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {tz === 'all' ? 'All TZ' : tz}
                  </button>
                ))}
              </div>
              {batches.length > 0 && (
                <select
                  value={selectedBatch}
                  onChange={(e) => setSelectedBatch(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                >
                  <option value="all">All Batches (Newest Date First)</option>
                  {batches.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.date} · {b.name} ({b.count})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="surface-card rounded-3xl overflow-hidden divide-y divide-[var(--border-subtle)]">
            {filteredQueue.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No leads in this filter.
              </div>
            ) : (
              filteredQueue.map((c) => (
                <div key={c.id} className="px-4 py-3.5 flex items-center gap-3 hover:bg-[var(--bg-subtle)]/40 transition">
                  <div className="w-7 text-center font-mono text-xs font-semibold text-[var(--text-muted)] shrink-0">
                    {c.queueOrder ? `#${c.queueOrder}` : '•'}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {c.name}
                      </span>
                      {priorityBadge(c.priority)}
                      {c.timeZone && (
                        <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-300">
                          {c.timeZone}
                        </span>
                      )}
                      {c.queueStatus && c.queueStatus !== 'pending' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium capitalize bg-blue-500/10 text-blue-700 dark:text-blue-300">
                          {c.queueStatus}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                      <span className="font-mono">{formatPhoneDisplay(c.phone)}</span>
                      {c.company ? ` · ${c.company}` : ''}
                      {c.city ? ` · ${c.city}` : ''}
                      {c.queueBatchDate ? ` · ${c.queueBatchDate}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenTeleprompter(c)}
                      className="p-2 rounded-xl bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition"
                      title="Open tailored teleprompter"
                    >
                      <Sparkles className="w-4 h-4" />
                    </button>
                    <select
                      value={c.queueStatus || 'pending'}
                      onChange={(e) =>
                        void onUpdateContact(c.id, {
                          queueStatus: e.target.value as Contact['queueStatus'],
                        })
                      }
                      className="hidden sm:block px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] focus:outline-none"
                    >
                      <option value="pending">Pending</option>
                      <option value="called">Called</option>
                      <option value="interested">Interested</option>
                      <option value="booked">Booked</option>
                      <option value="skipped">Skipped</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onCall(c.phone, c.name, c.city)}
                      className="w-9 h-9 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-white flex items-center justify-center transition"
                      title={`Call ${c.name}`}
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
