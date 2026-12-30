import { useEffect, useState } from 'react';
import {
  Wifi,
  RefreshCw,
  ShieldCheck,
  Database,
  Mic,
  Volume2,
  Moon,
  Sun,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Cloud,
  Sparkles,
  KeyRound,
  Disc,
  FolderOpen,
  Bot,
  Plus,
  Trash2,
  ArrowLeftRight,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatPhoneDisplay } from '../lib/phone';
import { selectRecorderFormat } from '../lib/recorder';
import type {
  ConnectionStatus,
  LocalClientSettings,
  ProductConfig,
  ProductId,
  RecordingQuality,
  RotationMode,
  RotationNumberSlot,
  SalesPlaybook,
  ServerStatus,
  UsTimeZone,
  VerifyResponse,
} from '../types';

interface SettingsViewProps {
  activeProduct: ProductId;
  productConfig: ProductConfig;
  playbook: SalesPlaybook | null;
  availableNumbers: Array<{ phoneNumber: string; connectionName?: string }>;
  serverStatus: ServerStatus | null;
  connectionStatus: ConnectionStatus;
  connectionMessage: string;
  settings: LocalClientSettings;
  audioDevices: { inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] };
  onUpdateSettings: (patch: Partial<LocalClientSettings>) => void;
  onSaveProductConfig: (patch: Partial<ProductConfig>) => Promise<void>;
  onSavePlaybook: (patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>) => Promise<void>;
  onReconnect: () => void;
  onRefreshDevices: () => void;
  onLogout: () => void;
}

export function SettingsView({
  activeProduct,
  productConfig,
  playbook: externalPlaybook,
  availableNumbers,
  serverStatus,
  connectionStatus,
  connectionMessage,
  settings,
  audioDevices,
  onUpdateSettings,
  onSaveProductConfig,
  onSavePlaybook,
  onReconnect,
  onRefreshDevices,
  onLogout,
}: SettingsViewProps) {
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyResponse | null>(null);
  const [playbook, setPlaybook] = useState<SalesPlaybook | null>(externalPlaybook);
  const [playbookSaved, setPlaybookSaved] = useState(false);
  const [savingPlaybook, setSavingPlaybook] = useState(false);

  // Number rotation pool editor (per product, up to 5 numbers across ET/CT/PT)
  const [rotationNumbers, setRotationNumbers] = useState<RotationNumberSlot[]>(productConfig.rotationNumbers || []);
  const [rotationMode, setRotationMode] = useState<RotationMode>(productConfig.rotationMode || 'manual');
  const [newSlotPhone, setNewSlotPhone] = useState('');
  const [newSlotTz, setNewSlotTz] = useState<UsTimeZone | 'ANY'>('ET');
  const [newSlotLabel, setNewSlotLabel] = useState('');
  const [savingPool, setSavingPool] = useState(false);
  const [poolSaved, setPoolSaved] = useState(false);

  // Product-scoped Demo Bridge draft
  const [bridgeEnabled, setBridgeEnabled] = useState(productConfig.demoBridgeEnabled);
  const [bridgeNumber, setBridgeNumber] = useState(productConfig.demoAiNumber || '');
  const [bridgeName, setBridgeName] = useState(productConfig.demoAiName || '');
  const [bridgeSaved, setBridgeSaved] = useState(false);

  const recFormat = selectRecorderFormat(settings.recordingQuality);
  const isBay = activeProduct === 'baydispatch';

  useEffect(() => {
    setPlaybook(externalPlaybook);
  }, [externalPlaybook, activeProduct]);

  useEffect(() => {
    setRotationNumbers(productConfig.rotationNumbers || []);
    setRotationMode(productConfig.rotationMode || 'manual');
    setBridgeEnabled(productConfig.demoBridgeEnabled);
    setBridgeNumber(productConfig.demoAiNumber || '');
    setBridgeName(productConfig.demoAiName || '');
  }, [productConfig, activeProduct]);

  const handleSavePlaybook = async () => {
    if (!playbook) return;
    setSavingPlaybook(true);
    setPlaybookSaved(false);
    try {
      await onSavePlaybook({
        productName: playbook.productName,
        demoNumber: playbook.demoNumber,
        details: playbook.details,
        learnedInsights: playbook.learnedInsights || '',
      });
      setPlaybookSaved(true);
      window.setTimeout(() => setPlaybookSaved(false), 1800);
    } finally {
      setSavingPlaybook(false);
    }
  };

  const handleAddPoolNumber = () => {
    const phone = newSlotPhone.trim();
    if (!phone || rotationNumbers.length >= 5) return;
    if (rotationNumbers.some((n) => n.phoneNumber === phone)) return;
    setRotationNumbers((prev) => [
      ...prev,
      {
        phoneNumber: phone,
        timeZone: newSlotTz,
        label: newSlotLabel.trim() || undefined,
        enabled: true,
      },
    ]);
    setNewSlotPhone('');
    setNewSlotLabel('');
  };

  const handleSaveRotationPool = async () => {
    setSavingPool(true);
    setPoolSaved(false);
    try {
      const firstEnabled = rotationNumbers.find((n) => n.enabled)?.phoneNumber || productConfig.activeCallerId;
      await onSaveProductConfig({
        rotationNumbers,
        rotationMode,
        activeCallerId:
          rotationNumbers.some((n) => n.enabled && n.phoneNumber === productConfig.activeCallerId)
            ? productConfig.activeCallerId
            : firstEnabled,
      });
      setPoolSaved(true);
      window.setTimeout(() => setPoolSaved(false), 1800);
    } finally {
      setSavingPool(false);
    }
  };

  const handleSaveBridgeConfig = async () => {
    await onSaveProductConfig({
      demoBridgeEnabled: bridgeEnabled,
      demoAiNumber: bridgeNumber.trim(),
      demoAiName: bridgeName.trim() || `${productConfig.displayName} AI Demo`,
    });
    setBridgeSaved(true);
    window.setTimeout(() => setBridgeSaved(false), 1800);
  };

  const handleVerifyApi = async () => {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const res = await api.telnyxVerify();
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult({
        ok: false,
        mode: serverStatus?.mode || 'demo',
        numbers: [],
        credentials: [],
        error: err instanceof Error ? err.message : 'Verification failed',
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="px-4 py-4 sm:px-6 lg:py-8 max-w-3xl mx-auto w-full space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <span>Settings</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                isBay
                  ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {productConfig.displayName}
            </span>
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Number rotation, playbook, Telnyx connection &amp; audio devices
          </p>
        </div>

        <button
          type="button"
          onClick={() => onUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition"
        >
          {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{settings.theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      {/* Connection Status Card */}
      <div className="surface-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                connectionStatus === 'ready'
                  ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                  : connectionStatus === 'error'
                  ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                  : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
              }`}
            >
              {connectionStatus === 'ready' ? (
                <Wifi className="w-5 h-5" />
              ) : (
                <Sparkles className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)] capitalize">
                {connectionStatus === 'ready'
                  ? 'Connected to Telnyx WebRTC'
                  : connectionStatus === 'connecting'
                  ? 'Connecting to Telnyx…'
                  : connectionStatus === 'error'
                  ? 'Connection Error'
                  : 'Demo Mode Active'}
              </div>
              <div className="text-xs text-[var(--text-muted)]">{connectionMessage}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleVerifyApi}
              disabled={verifying}
              className="px-3 py-2 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] hover:opacity-90 transition disabled:opacity-50"
            >
              {verifying ? 'Checking…' : 'Verify API'}
            </button>
            <button
              type="button"
              onClick={onReconnect}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:opacity-95 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconnect</span>
            </button>
          </div>
        </div>

        {/* Server Flags Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
          <StatusBadge
            icon={<KeyRound className="w-3.5 h-3.5" />}
            label="Auth Mode"
            value={serverStatus?.mode === 'token' ? 'API Token' : serverStatus?.mode === 'sip' ? 'SIP Creds' : 'Demo'}
            ok={serverStatus?.mode !== 'demo'}
          />
          <StatusBadge
            icon={<Database className="w-3.5 h-3.5" />}
            label="Storage"
            value={serverStatus?.storageMode === 'firestore' ? 'Firestore' : 'Local File'}
            ok={true}
          />
          <StatusBadge
            icon={<ShieldCheck className="w-3.5 h-3.5" />}
            label="App Lock"
            value={serverStatus?.authRequired ? 'Passcode On' : 'Open (Dev)'}
            ok={Boolean(serverStatus?.authRequired)}
          />
          <StatusBadge
            icon={<Cloud className="w-3.5 h-3.5" />}
            label="Cloud Ready"
            value="Dockerfile"
            ok={true}
          />
        </div>

        {verifyResult && (
          <div
            className={`rounded-2xl p-3.5 text-xs border ${
              verifyResult.ok
                ? 'bg-emerald-500/8 border-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-500/8 border-rose-500/20 text-rose-800 dark:text-rose-300'
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium mb-1">
              {verifyResult.ok ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <AlertCircle className="w-4 h-4" />
              )}
              <span>
                {verifyResult.ok
                  ? `Telnyx API verified — ${verifyResult.numbers.length} number(s) found`
                  : verifyResult.error || 'Could not verify Telnyx credentials'}
              </span>
            </div>
            {verifyResult.numbers.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {verifyResult.numbers.map((n) => (
                  <button
                    key={n.phoneNumber}
                    type="button"
                    onClick={() => onUpdateSettings({ callerIdOverride: n.phoneNumber })}
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[11px] hover:border-emerald-500 transition"
                    title="Click to use as Caller ID"
                  >
                    {n.phoneNumber}
                    {n.connectionName ? ` (${n.connectionName})` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Per-Product Number Rotation Pool (Up to 5 Numbers across ET / CT / PT) */}
      <div className="surface-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <ArrowLeftRight className={`w-4 h-4 ${isBay ? 'text-indigo-500' : 'text-emerald-500'}`} />
              <span>{productConfig.displayName} Number Rotation Pool (Max 5)</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Rotate up to 5 Telnyx numbers across US time zones (ET, CT, PT). Shared across your PC &amp; iPhone.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            {rotationNumbers.length}/5 slots
          </span>
        </div>

        <label className="block">
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Rotation Mode
          </span>
          <select
            value={rotationMode}
            onChange={(e) => setRotationMode(e.target.value as RotationMode)}
            className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="manual">Manual — Use the number picked on Keypad</option>
            <option value="round_robin">Auto Round-Robin — Cycle through enabled numbers each call</option>
            <option value="timezone_match">Match Lead Time Zone (ET / CT / PT) — Pick local TZ number &amp; rotate</option>
          </select>
        </label>

        {rotationNumbers.length > 0 && (
          <div className="space-y-2">
            {rotationNumbers.map((slot, idx) => (
              <div
                key={`${slot.phoneNumber}-${idx}`}
                className="flex flex-wrap items-center gap-2 p-2.5 rounded-2xl bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)]"
              >
                <input
                  type="checkbox"
                  checked={slot.enabled}
                  onChange={(e) =>
                    setRotationNumbers((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                    )
                  }
                  className="w-4 h-4 accent-emerald-600"
                />
                <span className="font-mono text-xs font-semibold text-[var(--text-primary)] min-w-[135px]">
                  {formatPhoneDisplay(slot.phoneNumber)}
                </span>
                <select
                  value={slot.timeZone}
                  onChange={(e) =>
                    setRotationNumbers((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, timeZone: e.target.value as UsTimeZone | 'ANY' } : item
                      )
                    )
                  }
                  className="px-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-primary)]"
                >
                  <option value="ET">ET (Eastern)</option>
                  <option value="CT">CT (Central)</option>
                  <option value="PT">PT (Pacific)</option>
                  <option value="ANY">Any TZ</option>
                </select>
                <input
                  value={slot.label || ''}
                  onChange={(e) =>
                    setRotationNumbers((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                    )
                  }
                  placeholder="Label (e.g. NJ-1)"
                  className="flex-1 min-w-[90px] px-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="button"
                  onClick={() => setRotationNumbers((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 transition"
                  title="Remove number from pool"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {rotationNumbers.length < 5 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              list="telnyx-owned-numbers"
              value={newSlotPhone}
              onChange={(e) => setNewSlotPhone(e.target.value)}
              placeholder="+12015028379"
              className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <datalist id="telnyx-owned-numbers">
              {availableNumbers.map((n) => (
                <option key={n.phoneNumber} value={n.phoneNumber}>
                  {n.connectionName || n.phoneNumber}
                </option>
              ))}
            </datalist>
            <select
              value={newSlotTz}
              onChange={(e) => setNewSlotTz(e.target.value as UsTimeZone | 'ANY')}
              className="px-2.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)]"
            >
              <option value="ET">ET</option>
              <option value="CT">CT</option>
              <option value="PT">PT</option>
              <option value="ANY">Any</option>
            </select>
            <input
              value={newSlotLabel}
              onChange={(e) => setNewSlotLabel(e.target.value)}
              placeholder="Label"
              className="w-24 px-2.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={handleAddPoolNumber}
              disabled={!newSlotPhone.trim()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleSaveRotationPool()}
            disabled={savingPool}
            className={`px-4 py-2 rounded-xl text-white text-xs font-medium transition disabled:opacity-50 ${
              isBay ? 'bg-indigo-600 hover:bg-indigo-500' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {poolSaved ? 'Rotation Pool Saved ✓' : savingPool ? 'Saving…' : 'Save Rotation Pool'}
          </button>
        </div>
      </div>

      {/* Gemini Call Intelligence & Sales Playbook */}
      <div className="surface-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>{productConfig.displayName} Sales Playbook &amp; Gemini Intel</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Gemini reads this knowledge base when parsing Muse <code className="font-mono">.md</code> lists, writing teleprompter scripts, and reviewing call recordings.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
              serverStatus?.geminiConfigured
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                : 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
            }`}
          >
            {serverStatus?.geminiConfigured
              ? `Gemini Ready (${serverStatus.geminiModel || 'flash'})`
              : 'Add GEMINI_API_KEY in .env'}
          </span>
        </div>

        {playbook && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Product Name
                </span>
                <input
                  value={playbook.productName}
                  onChange={(e) => setPlaybook({ ...playbook, productName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Live Demo Line
                </span>
                <input
                  value={playbook.demoNumber}
                  onChange={(e) => setPlaybook({ ...playbook, demoNumber: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Product Details, Pricing, Pain Points &amp; Objection Notes
              </span>
              <textarea
                rows={6}
                value={playbook.details}
                onChange={(e) => setPlaybook({ ...playbook, details: e.target.value })}
                placeholder="Paste everything about EnamelSoft so Gemini knows how to pitch, handle objections, and coach your calls..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs leading-relaxed text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-violet-500/30 resize-y"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Learned Insights (auto-updated from daily call debriefs)
              </span>
              <textarea
                rows={4}
                value={playbook.learnedInsights || ''}
                onChange={(e) => setPlaybook({ ...playbook, learnedInsights: e.target.value })}
                placeholder="Click 'Learn & Save to Playbook' in Recents after calling — Gemini saves winning lines, objections, and lessons here automatically."
                className="w-full px-3.5 py-2.5 rounded-xl bg-violet-500/6 border border-violet-500/20 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-violet-500/30 resize-y"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleSavePlaybook()}
                disabled={savingPlaybook}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition disabled:opacity-50"
              >
                {playbookSaved ? 'Playbook Saved ✓' : savingPlaybook ? 'Saving…' : 'Save Playbook'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3-Way Live AI Receptionist Demo Bridge Settings */}
      <div className="surface-card rounded-3xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Bot className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>{productConfig.displayName} Live AI Demo Bridge</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              When enabled, outbound calls use a silent 3-way conference so you can bring in {productConfig.displayName}&apos;s demo line, listen muted, then drop AI &amp; close.
            </p>
          </div>
          <input
            type="checkbox"
            checked={bridgeEnabled}
            onChange={(e) => setBridgeEnabled(e.target.checked)}
            className="w-4 h-4 accent-violet-600 mt-0.5 shrink-0"
            aria-label="Enable AI Demo Bridge"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              AI Demo Phone Number
            </span>
            <input
              value={bridgeNumber}
              onChange={(e) => setBridgeNumber(e.target.value)}
              placeholder={activeProduct === 'enamelsoft' ? '+13343780005' : '+1...'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              AI Demo Label
            </span>
            <input
              value={bridgeName}
              onChange={(e) => setBridgeName(e.target.value)}
              placeholder={`${productConfig.displayName} AI Demo`}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="text-[11px] text-[var(--text-muted)]">
            Server status:{' '}
            <span className={serverStatus?.demoBridgeReady ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 font-medium'}>
              {serverStatus?.demoBridgeReady
                ? 'Call Control Demo Bridge Ready'
                : 'Not configured on server'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveBridgeConfig()}
            className="px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition"
          >
            {bridgeSaved ? 'Saved ✓' : 'Save Demo Line'}
          </button>
        </div>
      </div>

      {/* Silent Call Recording Settings */}
      <div className="surface-card rounded-3xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Disc className="w-4 h-4 text-rose-500" />
              <span>Silent Call Recording</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Records both sides of the call locally in the background without any announcement or beep.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.autoRecordCalls}
            onChange={(e) => onUpdateSettings({ autoRecordCalls: e.target.checked })}
            className="w-4 h-4 accent-rose-600 mt-0.5 shrink-0"
            aria-label="Auto-record calls"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Audio Quality (Mono)
            </span>
            <select
              value={settings.recordingQuality}
              onChange={(e) =>
                onUpdateSettings({ recordingQuality: e.target.value as RecordingQuality })
              }
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <option value="ultra_light">Ultra-Light (~7–11 MB/hr)</option>
              <option value="balanced">Balanced Voice — Recommended (~11–14 MB/hr)</option>
              <option value="high">High Voice (~22–29 MB/hr)</option>
            </select>
          </label>

          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)] mb-0.5">
              This Device Codec
            </div>
            <div className="text-xs font-semibold text-[var(--text-primary)] font-mono">
              {recFormat.ext.toUpperCase()} · {recFormat.codecLabel} (~{recFormat.approxMbPerHour} MB/hr)
            </div>
            {recFormat.isSafariOptimized && (
              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                iPhone / Safari native AAC-LC mode active
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--bg-subtle)]/70 px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="truncate font-mono">
            Saved by date &amp; number: recordings/YYYY-MM-DD/+12015028379/*.{recFormat.ext}
          </span>
        </div>
      </div>

      {/* Calling Preferences */}
      <div className="surface-card rounded-3xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Calling Preferences</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Outbound Caller ID (Telnyx Number)
            </span>
            <input
              value={settings.callerIdOverride}
              onChange={(e) => onUpdateSettings({ callerIdOverride: e.target.value })}
              placeholder={serverStatus?.callerId || '+15550100199'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Default Country Code
            </span>
            <input
              value={settings.defaultCountryCode}
              onChange={(e) => onUpdateSettings({ defaultCountryCode: e.target.value })}
              placeholder={serverStatus?.defaultCountryCode || '+1'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </label>
        </div>

        <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-[var(--text-primary)]">
              Force Demo Mode
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Simulate calls without connecting to Telnyx WebRTC
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.forceDemoMode}
            onChange={(e) => onUpdateSettings({ forceDemoMode: e.target.checked })}
            className="w-4 h-4 accent-blue-600"
          />
        </label>

        <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-[var(--text-primary)]">
              Keypad DTMF Tones
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Play soft touch tones when dialing digits
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.dtmfSounds}
            onChange={(e) => onUpdateSettings({ dtmfSounds: e.target.checked })}
            className="w-4 h-4 accent-blue-600"
          />
        </label>
      </div>

      {/* Optional Direct SIP Credentials Override (Local Browser Only) */}
      <div className="surface-card rounded-3xl p-5 space-y-3.5">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Quick SIP Login Override (Optional)
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            For production Cloud Run hosting, keep <code className="font-mono">TELNYX_API_KEY</code> and{' '}
            <code className="font-mono">TELNYX_CREDENTIAL_ID</code> on the server so passwords never reach the browser.
            For quick local testing, you can enter a Telnyx SIP username &amp; password below.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <input
            value={settings.sipUsernameOverride}
            onChange={(e) => onUpdateSettings({ sipUsernameOverride: e.target.value })}
            placeholder="SIP Username (e.g. gencred...)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
          <input
            type="password"
            value={settings.sipPasswordOverride}
            onChange={(e) => onUpdateSettings({ sipPasswordOverride: e.target.value })}
            placeholder="SIP Password"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
      </div>

      {/* Audio Devices */}
      <div className="surface-card rounded-3xl p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Audio Devices</h2>
          <button
            type="button"
            onClick={onRefreshDevices}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            Refresh devices
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="block">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1">
              <Mic className="w-3.5 h-3.5" />
              Microphone
            </span>
            <select
              value={settings.micDeviceId}
              onChange={(e) => onUpdateSettings({ micDeviceId: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <option value="">System Default</option>
              {audioDevices.inputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microphone (${d.deviceId.slice(0, 6)})`}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1">
              <Volume2 className="w-3.5 h-3.5" />
              Speaker
            </span>
            <select
              value={settings.speakerDeviceId}
              onChange={(e) => onUpdateSettings({ speakerDeviceId: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <option value="">System Default</option>
              {audioDevices.outputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Speaker (${d.deviceId.slice(0, 6)})`}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Sign out when passcode auth is enabled */}
      {serverStatus?.authRequired && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/15 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Lock Softphone</span>
          </button>
        </div>
      )}
    </div>
  );
}

function StatusBadge({
  icon,
  label,
  value,
  ok,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <div className="rounded-2xl bg-[var(--bg-subtle)] px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)] mb-1">
        {icon}
        <span>{label}</span>
      </div>
      <div
        className={`text-xs font-semibold truncate ${
          ok ? 'text-[var(--text-primary)]' : 'text-amber-600 dark:text-amber-400'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
