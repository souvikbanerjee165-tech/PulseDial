import { useMemo, useState } from 'react';
import {
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  UserPlus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Search,
  Check,
  Clock,
  Disc,
  Download,
  FolderOpen,
  List,
  Mail,
  Sparkles,
  ThumbsUp,
  AlertTriangle,
  Lightbulb,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import { api } from '../lib/api';
import { buildDemoEmailHref } from '../lib/demoShare';
import { formatBytes } from '../lib/recorder';
import {
  findContactByNumber,
  formatDuration,
  formatPhoneDisplay,
  formatRelativeTime,
} from '../lib/phone';
import { DISPOSITION_OPTIONS, type CallRecord, type Contact, type DailyDebrief, type ProductId } from '../types';

interface RecentsViewProps {
  activeProduct: ProductId;
  productLabel: string;
  calls: CallRecord[];
  contacts: Contact[];
  demoAiNumber: string;
  demoAiName: string;
  onCall: (number: string, name?: string) => void;
  onSaveAsContact: (phone: string, name?: string) => void;
  onUpdateCall: (id: string, patch: { disposition?: string; notes?: string }) => Promise<void>;
  onDeleteCall: (id: string) => Promise<void>;
  onDeleteRecording: (callId: string) => Promise<void>;
  onAnalyzeCall: (callId: string) => Promise<void>;
  onClearCalls: () => Promise<void>;
}

export function RecentsView({
  activeProduct,
  productLabel,
  calls,
  contacts,
  demoAiNumber,
  demoAiName,
  onCall,
  onSaveAsContact,
  onUpdateCall,
  onDeleteCall,
  onDeleteRecording,
  onAnalyzeCall,
  onClearCalls,
}: RecentsViewProps) {
  const [filter, setFilter] = useState<'all' | 'recorded' | 'missed' | 'inbound' | 'outbound'>('all');
  const [viewMode, setViewMode] = useState<'list' | 'folders'>('list');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState('');
  const [draftDisposition, setDraftDisposition] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<Record<string, string>>({});
  const [exportDate, setExportDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [debriefLoading, setDebriefLoading] = useState(false);
  const [debriefError, setDebriefError] = useState('');
  const [debrief, setDebrief] = useState<DailyDebrief | null>(null);

  const handleDailyDebrief = async () => {
    setDebriefLoading(true);
    setDebriefError('');
    try {
      const res = await api.generateDailyDebrief({
        productId: activeProduct,
        date: exportDate || undefined,
        saveToPlaybook: true,
      });
      setDebrief(res.debrief);
    } catch (err) {
      setDebriefError(err instanceof Error ? err.message : 'Failed to generate daily debrief.');
    } finally {
      setDebriefLoading(false);
    }
  };

  const handleAnalyze = async (callId: string) => {
    setAnalyzingId(callId);
    setAnalyzeError((prev) => ({ ...prev, [callId]: '' }));
    try {
      await onAnalyzeCall(callId);
    } catch (err) {
      setAnalyzeError((prev) => ({
        ...prev,
        [callId]: err instanceof Error ? err.message : 'Failed to analyze recording.',
      }));
    } finally {
      setAnalyzingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      if (filter === 'recorded' && !c.recording) return false;
      if (filter === 'missed' && c.status !== 'missed' && c.status !== 'declined') return false;
      if (filter === 'inbound' && c.direction !== 'inbound') return false;
      if (filter === 'outbound' && c.direction !== 'outbound') return false;
      if (!q) return true;
      const contact = findContactByNumber(contacts, c.remoteNumber);
      return (
        c.remoteNumber.toLowerCase().includes(q) ||
        (c.remoteName || '').toLowerCase().includes(q) ||
        (contact?.name || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q) ||
        (c.disposition || '').toLowerCase().includes(q) ||
        (c.recording?.dateFolder || '').includes(q)
      );
    });
  }, [calls, contacts, filter, search]);

  const groupedByDateAndPhone = useMemo(() => {
    const map = new Map<string, Map<string, CallRecord[]>>();
    for (const c of filtered) {
      const dateKey =
        c.recording?.dateFolder ||
        new Date(c.startedAt).toISOString().slice(0, 10);
      const phoneKey = c.recording?.phoneFolder || c.remoteNumber || 'unknown';
      if (!map.has(dateKey)) map.set(dateKey, new Map());
      const phoneMap = map.get(dateKey)!;
      if (!phoneMap.has(phoneKey)) phoneMap.set(phoneKey, []);
      phoneMap.get(phoneKey)!.push(c);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered]);

  const toggleExpand = (call: CallRecord) => {
    if (expandedId === call.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(call.id);
    setDraftNotes(call.notes || '');
    setDraftDisposition(call.disposition || '');
  };

  const handleSaveMeta = async (id: string) => {
    await onUpdateCall(id, {
      disposition: draftDisposition || undefined,
      notes: draftNotes || undefined,
    });
    setSavedId(id);
    window.setTimeout(() => setSavedId(null), 1500);
  };

  const missedCount = calls.filter((c) => c.status === 'missed' || c.status === 'declined').length;
  const recordedCount = calls.filter((c) => Boolean(c.recording)).length;

  return (
    <div className="px-4 py-4 sm:px-6 lg:py-8 max-w-4xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            {productLabel} Recents
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Synced across mobile and desktop · {calls.length} total
            {recordedCount > 0 ? ` · ${recordedCount} recorded` : ''}
            {missedCount > 0 ? ` · ${missedCount} missed` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                viewMode === 'list'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
              title="Timeline view"
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('folders')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                viewMode === 'folders'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
              title="Organize by Date and Phone Number"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">By Date</span>
            </button>
          </div>

          {calls.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Clear all recent call history and saved recordings?')) {
                  void onClearCalls();
                }
              }}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-rose-500 transition px-2.5 py-1.5 rounded-lg hover:bg-rose-500/10"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* End-of-Day Export (Excel CSV / Muse .md) & Gemini Learn-from-Calls */}
      <div className="surface-card rounded-3xl p-4 mb-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={exportDate}
              onChange={(e) => setExportDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none"
              title="Filter exports & AI debrief by date (clear for all calls)"
            />
            {exportDate && (
              <button
                type="button"
                onClick={() => setExportDate('')}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                All days
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={api.exportCallsCsvUrl({ productId: activeProduct, date: exportDate || undefined })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Export Excel CSV</span>
            </a>
            <a
              href={api.exportCallsMdUrl({ productId: activeProduct, date: exportDate || undefined })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] transition"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Export .md (Muse)</span>
            </a>
            <button
              type="button"
              onClick={() => void handleDailyDebrief()}
              disabled={debriefLoading || calls.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${debriefLoading ? 'animate-spin' : ''}`} />
              <span>{debriefLoading ? 'Learning…' : 'Learn & Save to Playbook'}</span>
            </button>
          </div>
        </div>

        {debriefError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{debriefError}</p>
        )}

        {debrief && (
          <div className="rounded-2xl bg-violet-500/8 border border-violet-500/20 p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                Daily AI Debrief ({debrief.date} · {debrief.totalCallsAnalyzed} calls)
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                Saved to Playbook ✓
              </span>
            </div>
            <p className="text-[var(--text-primary)]">{debrief.headline}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {debrief.winningPatterns.length > 0 && (
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-0.5">
                    Winning Patterns
                  </div>
                  <ul className="list-disc pl-4 text-[var(--text-secondary)] space-y-0.5">
                    {debrief.winningPatterns.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              )}
              {debrief.improvements.length > 0 && (
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-0.5">
                    Focus Tomorrow
                  </div>
                  <ul className="list-disc pl-4 text-[var(--text-secondary)] space-y-0.5">
                    {debrief.improvements.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Search & Filter Controls */}
      <div className="flex flex-col sm:flex-row gap-2.5 mb-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, number, date (YYYY-MM-DD) or notes..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] shrink-0 overflow-x-auto">
          {(['all', 'recorded', 'missed', 'inbound', 'outbound'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap transition ${
                filter === tab
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Call List */}
      {filtered.length === 0 ? (
        <div className="surface-card rounded-3xl p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto mb-3">
            <Clock className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-[var(--text-primary)]">No calls found</p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            {calls.length === 0
              ? 'Place a call from the Keypad to start building your call log.'
              : 'Try adjusting your filter or search query.'}
          </p>
        </div>
      ) : viewMode === 'folders' ? (
        <div className="space-y-4">
          {groupedByDateAndPhone.map(([dateFolder, phoneMap]) => (
            <div key={dateFolder} className="surface-card rounded-3xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 bg-[var(--bg-subtle)]/70 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2 text-xs font-semibold font-mono text-[var(--text-primary)]">
                  <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{dateFolder}</span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {Array.from(phoneMap.values()).reduce((sum, list) => sum + list.length, 0)} call(s)
                </span>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                {Array.from(phoneMap.entries()).map(([phoneFolder, entries]) => {
                  const contact = findContactByNumber(contacts, phoneFolder);
                  return (
                    <div key={phoneFolder} className="px-4 py-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {contact ? contact.name : formatPhoneDisplay(phoneFolder)}
                          </span>
                          <span className="ml-2 text-[11px] font-mono text-[var(--text-muted)]">
                            {formatPhoneDisplay(phoneFolder)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCall(phoneFolder, contact?.name)}
                          className="w-8 h-8 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-white flex items-center justify-center transition shrink-0"
                          title={`Call ${phoneFolder}`}
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2 pl-2 border-l-2 border-[var(--border-subtle)]">
                        {entries.map((call) => (
                          <div key={call.id} className="rounded-2xl bg-[var(--bg-subtle)]/50 p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <span className="capitalize font-medium text-[var(--text-secondary)]">
                                  {call.direction}
                                </span>
                                <span className="text-[var(--text-muted)] font-mono">
                                  {new Date(call.startedAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    second: '2-digit',
                                  })}
                                </span>
                                {call.durationSec > 0 && (
                                  <span className="font-mono text-[var(--text-muted)]">
                                    · {formatDuration(call.durationSec)}
                                  </span>
                                )}
                              </div>
                              {call.recording && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/12 text-rose-700 dark:text-rose-400">
                                  <Disc className="w-2.5 h-2.5" />
                                  {call.recording.ext.toUpperCase()} · {formatBytes(call.recording.sizeBytes)}
                                </span>
                              )}
                            </div>

                            {call.recording && (
                              <div className="flex items-center gap-2">
                                <audio
                                  controls
                                  preload="metadata"
                                  playsInline
                                  src={api.recordingAudioUrl(call.id)}
                                  className="h-8 flex-1 min-w-0"
                                />
                                <a
                                  href={api.recordingDownloadUrl(call.id)}
                                  className="p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-blue-600 transition shrink-0"
                                  title="Download recording"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm('Delete this audio recording?')) {
                                      void onDeleteRecording(call.id);
                                    }
                                  }}
                                  className="p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-rose-500 transition shrink-0"
                                  title="Delete recording"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="surface-card rounded-3xl overflow-hidden divide-y divide-[var(--border-subtle)]">
          {filtered.map((call) => {
            const matched = findContactByNumber(contacts, call.remoteNumber);
            const displayName = matched?.name || call.remoteName || formatPhoneDisplay(call.remoteNumber);
            const isMissed = call.status === 'missed' || call.status === 'declined';
            const isExpanded = expandedId === call.id;

            return (
              <div key={call.id} className="transition">
                <div className="flex items-center gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)]/50">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      isMissed
                        ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                        : call.direction === 'inbound'
                        ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                        : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {isMissed ? (
                      <PhoneMissed className="w-4 h-4" />
                    ) : call.direction === 'inbound' ? (
                      <PhoneIncoming className="w-4 h-4" />
                    ) : (
                      <PhoneOutgoing className="w-4 h-4" />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleExpand(call)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-sm font-medium truncate ${
                          isMissed
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {displayName}
                      </span>
                      {call.recording && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-rose-500/12 text-rose-700 dark:text-rose-400 shrink-0">
                          <Disc className="w-2.5 h-2.5" />
                          {call.recording.ext}
                        </span>
                      )}
                      {call.aiReview && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-violet-500/15 text-violet-700 dark:text-violet-300 shrink-0">
                          <Sparkles className="w-2.5 h-2.5" />
                          {call.aiReview.score}/10
                        </span>
                      )}
                      {call.disposition && (
                        <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0">
                          {call.disposition}
                        </span>
                      )}
                      {call.isDemo && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide bg-amber-500/15 text-amber-700 dark:text-amber-400 shrink-0">
                          Demo
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-0.5">
                      <span className="font-mono truncate">
                        {formatPhoneDisplay(call.remoteNumber)}
                      </span>
                      <span>·</span>
                      <span className="shrink-0">{formatRelativeTime(call.startedAt)}</span>
                      {call.durationSec > 0 && (
                        <>
                          <span className="hidden sm:inline">·</span>
                          <span className="hidden sm:inline font-mono tabular-nums">
                            {formatDuration(call.durationSec)}
                          </span>
                        </>
                      )}
                      {call.callerId && (
                        <>
                          <span className="hidden md:inline">·</span>
                          <span className="hidden md:inline font-mono text-[11px] opacity-80">
                            via {formatPhoneDisplay(call.callerId)}
                          </span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {!matched && (
                      <button
                        type="button"
                        onClick={() => onSaveAsContact(call.remoteNumber, call.remoteName)}
                        title="Save to contacts"
                        className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-blue-600 hover:bg-blue-500/10 transition"
                      >
                        <UserPlus className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onCall(call.remoteNumber, matched?.name || call.remoteName)}
                      title="Call back"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/12 transition"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleExpand(call)}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] transition"
                      aria-label="Toggle call details"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Recording Player + Disposition & Notes Drawer */}
                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 bg-[var(--bg-subtle)]/40 border-t border-[var(--border-subtle)]/70 space-y-3">
                    {call.recording && (
                      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                            <Disc className="w-3.5 h-3.5 text-rose-500" />
                            <span>Recording</span>
                            <span className="font-mono text-[var(--text-muted)]">
                              {call.recording.codecLabel || call.recording.ext.toUpperCase()} · {formatBytes(call.recording.sizeBytes)}
                            </span>
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)] truncate max-w-full">
                            {call.recording.relativePath}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <audio
                            controls
                            preload="metadata"
                            playsInline
                            src={api.recordingAudioUrl(call.id)}
                            className="h-9 flex-1 min-w-0"
                          />
                          <a
                            href={api.recordingDownloadUrl(call.id)}
                            className="p-2 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-blue-600 transition shrink-0"
                            title="Download recording"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm('Delete this audio recording?')) {
                                void onDeleteRecording(call.id);
                              }
                            }}
                            className="p-2 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-rose-500 transition shrink-0"
                            title="Delete recording"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleAnalyze(call.id)}
                            disabled={analyzingId === call.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition disabled:opacity-50"
                          >
                            <Sparkles className={`w-3.5 h-3.5 ${analyzingId === call.id ? 'animate-spin' : ''}`} />
                            <span>
                              {analyzingId === call.id
                                ? 'Gemini is listening…'
                                : call.aiReview
                                ? 'Re-analyze with Gemini'
                                : 'Analyze with Gemini'}
                            </span>
                          </button>
                          {analyzeError[call.id] && (
                            <span className="text-[11px] text-rose-600 dark:text-rose-400">
                              {analyzeError[call.id]}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Gemini Post-Call Coaching Review */}
                    {call.aiReview && (
                      <div className="rounded-2xl bg-[var(--bg-surface)] border border-violet-500/25 p-3.5 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                            <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                            <span>Gemini Call Review</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-full font-semibold bg-violet-500/15 text-violet-700 dark:text-violet-300">
                              Score {call.aiReview.score}/10
                            </span>
                            <span className="px-2 py-0.5 rounded-full font-medium capitalize bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                              {call.aiReview.interestLevel}
                            </span>
                          </div>
                        </div>

                        <p className="text-[var(--text-primary)] leading-relaxed">
                          {call.aiReview.summary}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {call.aiReview.positives.length > 0 && (
                            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/15 p-2.5">
                              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1">
                                <ThumbsUp className="w-3 h-3" />
                                <span>Positives</span>
                              </div>
                              <ul className="space-y-1 list-disc pl-3.5 text-[var(--text-secondary)]">
                                {call.aiReview.positives.map((p, i) => (
                                  <li key={i}>{p}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {call.aiReview.negatives.length > 0 && (
                            <div className="rounded-xl bg-rose-500/8 border border-rose-500/15 p-2.5">
                              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400 mb-1">
                                <AlertTriangle className="w-3 h-3" />
                                <span>Improve</span>
                              </div>
                              <ul className="space-y-1 list-disc pl-3.5 text-[var(--text-secondary)]">
                                {call.aiReview.negatives.map((n, i) => (
                                  <li key={i}>{n}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>

                        {call.aiReview.nextTimeTips.length > 0 && (
                          <div className="rounded-xl bg-amber-500/8 border border-amber-500/15 p-2.5">
                            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-1">
                              <Lightbulb className="w-3 h-3" />
                              <span>Keep in Mind Next Time</span>
                            </div>
                            <ul className="space-y-1 list-disc pl-3.5 text-[var(--text-secondary)]">
                              {call.aiReview.nextTimeTips.map((t, i) => (
                                <li key={i}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {call.aiReview.objections.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                              Objections &amp; Stronger Responses
                            </div>
                            {call.aiReview.objections.map((o, i) => (
                              <div key={i} className="rounded-xl bg-[var(--bg-subtle)] p-2">
                                <div className="font-medium text-[var(--text-primary)]">&ldquo;{o.objection}&rdquo;</div>
                                <div className="text-[var(--text-secondary)] mt-0.5">→ {o.betterResponse}</div>
                              </div>
                            ))}
                          </div>
                        )}

                        {call.aiReview.suggestedFollowUp && (
                          <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-subtle)]/70 rounded-xl px-2.5 py-2">
                            <span className="font-semibold text-[var(--text-primary)]">Next Step: </span>
                            {call.aiReview.suggestedFollowUp}
                          </div>
                        )}

                        {call.aiReview.transcript && (
                          <details className="pt-1">
                            <summary className="cursor-pointer text-[11px] font-medium text-blue-600 dark:text-blue-400">
                              View transcript
                            </summary>
                            <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-[var(--text-secondary)] bg-[var(--bg-subtle)] rounded-xl p-2.5 max-h-48 overflow-y-auto">
                              {call.aiReview.transcript}
                            </pre>
                          </details>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                          Disposition
                        </label>
                        <select
                          value={draftDisposition}
                          onChange={(e) => setDraftDisposition(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        >
                          <option value="">None</option>
                          {DISPOSITION_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                          Call Notes
                        </label>
                        <input
                          value={draftNotes}
                          onChange={(e) => setDraftNotes(e.target.value)}
                          placeholder="Add lead outcome or next steps..."
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between mt-3">
                      <button
                        type="button"
                        onClick={() => void onDeleteCall(call.id)}
                        className="inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete entry
                      </button>

                      <div className="flex items-center gap-2">
                        <a
                          href={buildDemoEmailHref({
                            demoNumber: demoAiNumber,
                            demoName: demoAiName,
                            recipientEmail: matched?.email,
                            recipientName: matched?.name || call.remoteName,
                          })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-blue-600 transition"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Email Demo</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleSaveMeta(call.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:opacity-95 transition"
                        >
                          {savedId === call.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Saved
                            </>
                          ) : (
                            <span>Save notes</span>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
