import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  Delete,
  UserPlus,
  PhoneIncoming,
  Wifi,
  Sparkles,
  AlertTriangle,
  Copy,
  Check,
  Bot,
  Mail,
  Share2,
  RefreshCw,
  Clock,
} from 'lucide-react';
import { playDtmfTone } from '../lib/audio';
import { buildDemoEmailHref, shareDemoNumber } from '../lib/demoShare';
import { detectUsTimeZone, getUsClockTimes } from '../lib/usTimezones';
import {
  cleanDialInput,
  findContactByNumber,
  formatPhoneDisplay,
  getInitials,
} from '../lib/phone';
import type { ConnectionStatus, Contact, ProductId, RotationMode, RotationNumberSlot } from '../types';

const KEYPAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

interface DialerViewProps {
  activeProduct: ProductId;
  productLabel: string;
  dialNumber: string;
  setDialNumber: (val: string) => void;
  contacts: Contact[];
  callerId: string;
  rotationNumbers: RotationNumberSlot[];
  rotationMode: RotationMode;
  availableNumbers: Array<{ phoneNumber: string; connectionName?: string }>;
  demoAiNumber: string;
  connectionStatus: ConnectionStatus;
  dtmfSounds: boolean;
  autoRecordCalls: boolean;
  demoBridgeReady: boolean;
  demoBridgeEnabled: boolean;
  demoAiName: string;
  onSelectCallerId: (phone: string) => void;
  onRotateNext: () => void;
  onToggleAutoRecord: () => void;
  onToggleDemoBridge: () => void;
  onCall: (number: string, name?: string, city?: string) => void;
  onSimulateIncoming: () => void;
  onAddContact: (phone: string) => void;
  onOpenSettings: () => void;
}

export function DialerView({
  activeProduct,
  productLabel,
  dialNumber,
  setDialNumber,
  contacts,
  callerId,
  rotationNumbers,
  rotationMode,
  availableNumbers,
  demoAiNumber,
  connectionStatus,
  dtmfSounds,
  autoRecordCalls,
  demoBridgeReady,
  demoBridgeEnabled,
  demoAiName,
  onSelectCallerId,
  onRotateNext,
  onToggleAutoRecord,
  onToggleDemoBridge,
  onCall,
  onSimulateIncoming,
  onAddContact,
  onOpenSettings,
}: DialerViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const longPressRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const [copiedCaller, setCopiedCaller] = useState(false);
  const [clocks, setClocks] = useState(() => getUsClockTimes());
  const isBay = activeProduct === 'baydispatch';

  useEffect(() => {
    const id = window.setInterval(() => setClocks(getUsClockTimes()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const enabledPool = useMemo(
    () => rotationNumbers.filter((n) => n.enabled && n.phoneNumber.trim()),
    [rotationNumbers]
  );

  const dropdownOptions = useMemo(() => {
    if (enabledPool.length > 0) {
      return enabledPool.map((slot) => ({
        phoneNumber: slot.phoneNumber,
        tag: `${slot.timeZone}${slot.label ? ` · ${slot.label}` : ''}`,
      }));
    }
    return availableNumbers.map((n) => {
      const isAiDemo =
        Boolean(demoAiNumber) &&
        n.phoneNumber.replace(/\D/g, '').slice(-10) ===
          demoAiNumber.replace(/\D/g, '').slice(-10);
      return {
        phoneNumber: n.phoneNumber,
        tag: isAiDemo ? 'AI Demo' : '',
      };
    });
  }, [availableNumbers, demoAiNumber, enabledPool]);

  const matchedContact = useMemo(
    () => (dialNumber ? findContactByNumber(contacts, dialNumber) : undefined),
    [contacts, dialNumber]
  );

  const detectedTz = useMemo(
    () => matchedContact?.timeZone || detectUsTimeZone({ phone: dialNumber, city: matchedContact?.city }),
    [dialNumber, matchedContact?.city, matchedContact?.timeZone]
  );

  const suggestions = useMemo(() => {
    const q = dialNumber.trim().replace(/\D/g, '');
    if (!q || q.length < 2) return [];
    return contacts
      .filter((c) => c.phone.replace(/\D/g, '').includes(q))
      .slice(0, 3);
  }, [contacts, dialNumber]);

  const appendDigit = (digit: string) => {
    if (dtmfSounds) playDtmfTone(digit, 85);
    setDialNumber(cleanDialInput(dialNumber + digit));
  };

  const handleBackspace = () => {
    setDialNumber(dialNumber.slice(0, -1));
  };

  const handleDialSubmit = () => {
    if (!dialNumber.trim()) return;
    onCall(dialNumber.trim(), matchedContact?.name, matchedContact?.city);
  };

  // Support desktop keyboard dialing when focus is not inside another form input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          (target.tagName === 'INPUT' && target !== inputRef.current));
      if (isInput || e.metaKey || e.ctrlKey || e.altKey) return;

      if (target === inputRef.current) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleDialSubmit();
        }
        return;
      }

      if (/^[0-9*#+]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && dialNumber.trim()) {
        e.preventDefault();
        handleDialSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleZeroDown = () => {
    longPressFiredRef.current = false;
    longPressRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      appendDigit('+');
    }, 450);
  };

  const handleZeroUp = () => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    if (!longPressFiredRef.current) {
      appendDigit('0');
    }
  };

  const copyCallerId = () => {
    if (!callerId) return;
    navigator.clipboard?.writeText(callerId).catch(() => {});
    setCopiedCaller(true);
    window.setTimeout(() => setCopiedCaller(false), 1500);
  };

  const statusPill = () => {
    if (connectionStatus === 'ready') {
      return (
        <button
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <Wifi className="w-3 h-3" />
          <span>Telnyx Live</span>
        </button>
      );
    }
    if (connectionStatus === 'connecting') {
      return (
        <button
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-500/10 text-blue-700 dark:text-blue-400"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
          <span>Connecting…</span>
        </button>
      );
    }
    if (connectionStatus === 'error') {
      return (
        <button
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-500/10 text-rose-700 dark:text-rose-400"
        >
          <AlertTriangle className="w-3 h-3" />
          <span>Connection Error</span>
        </button>
      );
    }
    return (
      <button
        onClick={onOpenSettings}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400"
      >
        <Sparkles className="w-3 h-3" />
        <span>Demo Mode</span>
      </button>
    );
  };

  return (
    <div className="h-full flex flex-col lg:flex-row lg:items-start lg:justify-center gap-6 px-4 pt-3 pb-6 sm:px-6 lg:py-8 max-w-5xl mx-auto w-full">
      {/* Main Keypad Card */}
      <div
        className={`w-full max-w-[390px] mx-auto lg:mx-0 flex flex-col flex-1 lg:flex-none justify-between lg:surface-card lg:rounded-3xl lg:p-6 lg:shadow-sm lg:border-t-4 ${
          isBay ? 'lg:border-t-indigo-500' : 'lg:border-t-emerald-500'
        }`}
      >
        {/* Active Product Banner + Live US Time Zone Clocks */}
        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                isBay
                  ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isBay ? 'bg-indigo-500' : 'bg-emerald-500'}`}
              />
              {productLabel} Dialer
            </span>
            <span className="text-[10px] font-medium text-[var(--text-muted)]">
              {rotationMode === 'timezone_match'
                ? 'Auto TZ Rotate'
                : rotationMode === 'round_robin'
                ? 'Auto Round-Robin'
                : 'Manual Line'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {clocks.map((clk) => (
              <div
                key={clk.zone}
                className="flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-subtle)] text-[10px] font-mono"
                title={`${clk.label} Time (${clk.isBusinessHours ? 'Business hours' : 'Outside 9–5:30'})`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    clk.isBusinessHours ? 'bg-emerald-500' : 'bg-slate-400/70'
                  }`}
                />
                <span className="font-semibold text-[var(--text-primary)]">{clk.zone}</span>
                <span className="text-[var(--text-muted)] truncate">{clk.timeText}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Caller ID Selector + Connection Status Row */}
        <div className="flex items-center justify-between gap-2 mb-3">
          {statusPill()}
          <div className="inline-flex items-center gap-1 min-w-0">
            {dropdownOptions.length > 0 ? (
              <select
                value={callerId}
                onChange={(e) => onSelectCallerId(e.target.value)}
                aria-label="Outbound Caller ID"
                title="Switch your active Telnyx Caller ID number"
                className="px-2.5 py-1 rounded-full text-xs font-mono text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-transparent hover:border-[var(--border-subtle)] focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer max-w-[195px]"
              >
                {dropdownOptions.map((opt) => (
                  <option key={opt.phoneNumber} value={opt.phoneNumber}>
                    {formatPhoneDisplay(opt.phoneNumber)}
                    {opt.tag ? ` (${opt.tag})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="button"
                onClick={copyCallerId}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono text-[var(--text-secondary)] bg-[var(--bg-subtle)] hover:opacity-85 transition"
                title="Copy your Telnyx caller ID"
              >
                <span>{callerId ? formatPhoneDisplay(callerId) : 'No Caller ID'}</span>
                {copiedCaller ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3 text-[var(--text-muted)]" />
                )}
              </button>
            )}
            {enabledPool.length > 1 && (
              <button
                type="button"
                onClick={onRotateNext}
                title="Rotate to next number in pool"
                className="p-1.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Silent Auto-Record + Live AI Demo Bridge Toggles */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-2">
          <button
            type="button"
            onClick={onToggleAutoRecord}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition ${
              autoRecordCalls
                ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-400'
                : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
            title="Toggle automatic silent background recording when calls connect"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                autoRecordCalls ? 'bg-rose-500' : 'bg-slate-400/70'
              }`}
            />
            <span>{autoRecordCalls ? 'Auto-Rec On' : 'Auto-Rec Off'}</span>
          </button>

          {demoBridgeReady && (
            <button
              type="button"
              onClick={onToggleDemoBridge}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition ${
                demoBridgeEnabled
                  ? 'bg-violet-500/10 border-violet-500/25 text-violet-700 dark:text-violet-300'
                  : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
              title="Enable 3-way AI Receptionist Demo Bridge (bring in 005, listen muted, drop AI & close)"
            >
              <Bot className="w-3 h-3" />
              <span>{demoBridgeEnabled ? 'AI Demo Bridge' : 'Direct Call'}</span>
            </button>
          )}
        </div>

        {/* Display Area */}
        <div className="min-h-[86px] flex flex-col items-center justify-center mb-3 px-2">
          <div className="w-full relative flex items-center justify-center">
            <input
              ref={inputRef}
              type="tel"
              inputMode="none"
              value={dialNumber}
              onChange={(e) => setDialNumber(cleanDialInput(e.target.value))}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (text) {
                  e.preventDefault();
                  setDialNumber(cleanDialInput(text));
                }
              }}
              placeholder="Enter number"
              className="w-full text-center bg-transparent font-mono font-medium tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none tabular-nums"
              style={{
                fontSize:
                  dialNumber.length > 14 ? '1.35rem' : dialNumber.length > 11 ? '1.65rem' : '2rem',
              }}
            />
          </div>

          <div className="min-h-[26px] mt-1 flex flex-wrap items-center justify-center gap-2">
            {detectedTz && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[10px] font-semibold font-mono">
                <Clock className="w-2.5 h-2.5" />
                {detectedTz}
              </span>
            )}
            {matchedContact ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">
                <span className="w-4 h-4 rounded-full bg-blue-500/15 text-[9px] flex items-center justify-center font-semibold">
                  {getInitials(matchedContact.name)}
                </span>
                {matchedContact.name}
                {matchedContact.company ? ` · ${matchedContact.company}` : ''}
              </span>
            ) : dialNumber.length >= 4 ? (
              <button
                type="button"
                onClick={() => onAddContact(dialNumber)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Save to contacts
              </button>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">
                Tip: Hold 0 for + · Paste any number
              </span>
            )}
          </div>
        </div>

        {/* Autocomplete matches while typing */}
        {!matchedContact && suggestions.length > 0 && (
          <div className="mb-3 space-y-1">
            {suggestions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setDialNumber(c.phone)}
                className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-left transition"
              >
                <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                  {c.name}
                </span>
                <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0 ml-2">
                  {formatPhoneDisplay(c.phone)}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Keypad Grid */}
        <div className="grid grid-cols-3 gap-x-5 gap-y-3 sm:gap-y-3.5 max-w-[300px] mx-auto w-full my-auto">
          {KEYPAD_KEYS.map(({ digit, letters }) => {
            const isZero = digit === '0';
            return (
              <button
                key={digit}
                type="button"
                onMouseDown={isZero ? handleZeroDown : undefined}
                onMouseUp={isZero ? handleZeroUp : undefined}
                onMouseLeave={
                  isZero
                    ? () => {
                        if (longPressRef.current !== null) {
                          window.clearTimeout(longPressRef.current);
                          longPressRef.current = null;
                        }
                      }
                    : undefined
                }
                onTouchStart={
                  isZero
                    ? (e) => {
                        e.preventDefault();
                        handleZeroDown();
                      }
                    : undefined
                }
                onTouchEnd={
                  isZero
                    ? (e) => {
                        e.preventDefault();
                        handleZeroUp();
                      }
                    : undefined
                }
                onClick={!isZero ? () => appendDigit(digit) : undefined}
                className="w-[72px] h-[72px] mx-auto rounded-full bg-[var(--bg-subtle)] hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 transition flex flex-col items-center justify-center select-none shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
              >
                <span className="text-2xl font-medium leading-none text-[var(--text-primary)] tabular-nums">
                  {digit}
                </span>
                {letters ? (
                  <span className="text-[9px] font-semibold tracking-[0.18em] text-[var(--text-muted)] mt-1">
                    {letters}
                  </span>
                ) : (
                  <span className="h-[11px] mt-1" />
                )}
              </button>
            );
          })}
        </div>

        {/* Bottom Action Row */}
        <div className="grid grid-cols-3 items-center max-w-[300px] mx-auto w-full mt-5 gap-x-5">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onSimulateIncoming}
              title="Test incoming call UI"
              className="w-12 h-12 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition"
            >
              <PhoneIncoming className="w-5 h-5" />
            </button>
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleDialSubmit}
              disabled={!dialNumber.trim()}
              aria-label="Call"
              className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white flex items-center justify-center shadow-lg shadow-emerald-500/30 transition disabled:opacity-40 disabled:shadow-none"
            >
              <Phone className="w-7 h-7 fill-current" />
            </button>
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleBackspace}
              onDoubleClick={() => setDialNumber('')}
              disabled={!dialNumber}
              aria-label="Backspace"
              title="Backspace (double-click to clear)"
              className="w-12 h-12 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] active:scale-95 transition disabled:opacity-25"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Right Companion Panel — Favorites / Quick Dial */}
      <div className="hidden lg:flex flex-col w-[300px] gap-4">
        <div className="surface-card rounded-3xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Speed Dial</h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              {contacts.filter((c) => c.favorite).length} starred
            </span>
          </div>

          <div className="space-y-2">
            {(contacts.filter((c) => c.favorite).length > 0
              ? contacts.filter((c) => c.favorite)
              : contacts
            )
              .slice(0, 5)
              .map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2.5 p-2 rounded-2xl hover:bg-[var(--bg-subtle)] transition group"
                >
                  <button
                    type="button"
                    onClick={() => setDialNumber(c.phone)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <div className="w-9 h-9 rounded-full bg-blue-500/12 text-blue-700 dark:text-blue-400 text-xs font-semibold flex items-center justify-center shrink-0">
                      {getInitials(c.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {c.name}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                        {formatPhoneDisplay(c.phone)}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCall(c.phone, c.name)}
                    className="w-8 h-8 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-white flex items-center justify-center transition shrink-0"
                    title={`Call ${c.name}`}
                  >
                    <Phone className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
          </div>
        </div>

        <div className="surface-card rounded-3xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-1.5">
            <Bot className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              EnamelSoft AI Demo
            </h3>
          </div>
          <p className="text-xs text-[var(--text-muted)] font-mono mb-3">
            {formatPhoneDisplay(demoAiNumber)}
          </p>
          <div className="flex items-center gap-2">
            <a
              href={buildDemoEmailHref({ demoNumber: demoAiNumber, demoName: demoAiName })}
              className="flex-1 py-2 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email</span>
            </a>
            <button
              type="button"
              onClick={() => void shareDemoNumber({ demoNumber: demoAiNumber, demoName: demoAiName })}
              className="flex-1 py-2 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
          </div>
        </div>

        <div className="surface-card rounded-3xl p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1.5">
            Test Incoming Call
          </h3>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed mb-3.5">
            Preview the ringing screen, answer controls, mute, hold, and call logging even before
            linking your Telnyx SIP keys.
          </p>
          <button
            type="button"
            onClick={onSimulateIncoming}
            className="w-full py-2.5 rounded-xl bg-[var(--bg-subtle)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] flex items-center justify-center gap-2 transition"
          >
            <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Simulate Incoming Call</span>
          </button>
        </div>
      </div>
    </div>
  );
}
