import { useState } from 'react';
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Pause,
  Play,
  Grid3X3,
  Minimize2,
  Maximize2,
  Sparkles,
  Disc,
  Bot,
  Mail,
  Share2,
  Check,
  PhoneOff as DropIcon,
} from 'lucide-react';
import { formatDuration, formatPhoneDisplay, getInitials } from '../lib/phone';
import { buildDemoEmailHref, downloadDemoVCard, shareDemoNumber } from '../lib/demoShare';
import type { ActiveCallState } from '../types';

const DTMF_PAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

interface CallOverlayProps {
  call: ActiveCallState;
  demoAiNumber: string;
  demoAiName: string;
  onAnswer: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onToggleHold: () => void;
  onToggleRecording: () => void;
  onInviteAi: () => void;
  onDropAi: () => void;
  onOpenTeleprompter: () => void;
  onSendDtmf: (digit: string) => void;
}

export function CallOverlay({
  call,
  demoAiNumber,
  demoAiName,
  onAnswer,
  onHangup,
  onToggleMute,
  onToggleHold,
  onToggleRecording,
  onInviteAi,
  onDropAi,
  onOpenTeleprompter,
  onSendDtmf,
}: CallOverlayProps) {
  const [showDtmf, setShowDtmf] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<'shared' | 'copied' | null>(null);

  const canUseAiBridge =
    (call.phase === 'active' || call.phase === 'held') &&
    (Boolean(call.bridgeSessionId) || call.isDemo);

  const handleShareDemo = async () => {
    const result = await shareDemoNumber({
      demoNumber: demoAiNumber,
      demoName: demoAiName,
      recipientName: call.remoteName,
    });
    setShareFeedback(result);
    window.setTimeout(() => setShareFeedback(null), 1800);
  };

  const label = call.remoteName || formatPhoneDisplay(call.remoteNumber);
  const subtitle = call.remoteName ? formatPhoneDisplay(call.remoteNumber) : call.direction === 'inbound' ? 'Inbound Call' : 'Outbound Call';

  const statusText = (() => {
    if (call.errorMessage) return call.errorMessage;
    switch (call.phase) {
      case 'ringing_in':
        return 'Incoming call…';
      case 'dialing':
        return 'Dialing…';
      case 'ringing_out':
        return 'Ringing…';
      case 'held':
        return `On hold · ${formatDuration(call.durationSec)}`;
      case 'active':
        return formatDuration(call.durationSec);
      case 'ended':
        return call.durationSec > 0 ? `Call ended · ${formatDuration(call.durationSec)}` : 'Call ended';
      default:
        return '';
    }
  })();

  // Minimized floating bar (so you can browse contacts/recents while on a call!)
  if (minimized && call.phase !== 'ringing_in') {
    return (
      <div className="fixed bottom-20 lg:bottom-6 right-4 left-4 lg:left-auto lg:w-[340px] z-40">
        <div className="bg-slate-900 dark:bg-slate-800 text-white rounded-2xl px-4 py-3 shadow-2xl border border-white/10 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-3 min-w-0 flex-1 text-left"
          >
            <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <Phone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{label}</div>
              <div className="text-xs text-slate-300 font-mono tabular-nums">{statusText}</div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                call.muted ? 'bg-amber-500 text-white' : 'bg-white/10 hover:bg-white/20'
              }`}
              aria-label="Toggle mute"
            >
              {call.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition"
              aria-label="Expand call"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onHangup}
              className="w-9 h-9 rounded-full bg-rose-500 hover:bg-rose-600 flex items-center justify-center transition"
              aria-label="End call"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-0 sm:p-4">
      <div className="w-full h-full sm:h-auto sm:max-w-sm bg-gradient-to-b from-slate-900 to-slate-950 text-white sm:rounded-[2rem] shadow-2xl border border-white/10 flex flex-col justify-between p-6 sm:p-7 safe-top safe-bottom">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-medium text-slate-200">
              {call.isDemo ? (
                <>
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>Demo Call</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Telnyx WebRTC</span>
                </>
              )}
            </div>
            {call.isRecording && (
              <div
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-rose-500/20 border border-rose-500/30 text-[10px] font-semibold tracking-wider uppercase text-rose-300"
                title={call.recordingFormatLabel ? `Silent background recording (${call.recordingFormatLabel})` : 'Silent background recording'}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                <span>REC</span>
              </div>
            )}
          </div>
          {call.phase !== 'ringing_in' && call.phase !== 'ended' && (
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 transition"
              title="Minimize call"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Caller Identity */}
        <div className="flex flex-col items-center text-center my-8">
          <div className="relative mb-5">
            {(call.phase === 'ringing_in' || call.phase === 'ringing_out' || call.phase === 'dialing') && (
              <span className="absolute inset-0 rounded-full bg-emerald-500/35 animate-pulse-ring" />
            )}
            <div className="relative w-24 h-24 rounded-full bg-gradient-to-br from-slate-700 to-slate-800 border border-white/15 flex items-center justify-center text-2xl font-semibold tracking-tight">
              {call.remoteName ? getInitials(call.remoteName) : <Phone className="w-9 h-9 text-slate-300" />}
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight leading-snug break-all">
            {label}
          </h2>
          <p className="text-sm text-slate-400 font-mono mt-1">{subtitle}</p>
          <p
            className={`text-sm font-medium mt-3 font-mono tabular-nums ${
              call.errorMessage
                ? 'text-rose-400'
                : call.phase === 'held'
                ? 'text-amber-400'
                : call.phase === 'active'
                ? 'text-emerald-400'
                : 'text-slate-300'
            }`}
          >
            {statusText}
          </p>
        </div>

        {/* In-call DTMF Keypad */}
        {showDtmf && call.phase !== 'ringing_in' ? (
          <div className="mb-6">
            {call.dtmfHistory && (
              <div className="text-center font-mono text-lg tracking-[0.25em] text-slate-200 mb-3 min-h-[28px]">
                {call.dtmfHistory}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
              {DTMF_PAD.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => onSendDtmf(digit)}
                  className="h-12 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 font-mono text-lg font-medium transition"
                >
                  {digit}
                </button>
              ))}
            </div>
          </div>
        ) : (
          call.phase !== 'ringing_in' &&
          call.phase !== 'ended' && (
            <div className="grid grid-cols-4 gap-3 max-w-[320px] mx-auto mb-8 w-full">
              <ControlButton
                active={call.muted}
                activeClass="bg-white text-slate-900"
                icon={call.muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                label={call.muted ? 'Unmute' : 'Mute'}
                onClick={onToggleMute}
              />
              <ControlButton
                active={showDtmf}
                activeClass="bg-white text-slate-900"
                icon={<Grid3X3 className="w-5 h-5" />}
                label="Keypad"
                onClick={() => setShowDtmf(true)}
              />
              <ControlButton
                active={call.held}
                activeClass="bg-amber-400 text-slate-950"
                icon={call.held ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                label={call.held ? 'Resume' : 'Hold'}
                onClick={onToggleHold}
              />
              <ControlButton
                active={call.isRecording}
                activeClass="bg-rose-500 text-white"
                icon={<Disc className={`w-5 h-5 ${call.isRecording ? 'animate-pulse' : ''}`} />}
                label={call.isRecording ? 'Rec On' : 'Record'}
                onClick={onToggleRecording}
              />
            </div>
          )
        )}

        {/* In-call AI Demo Bridge Status & Controls */}
        {!showDtmf && call.phase === 'active' && (
          <div className="mb-5 space-y-2.5 max-w-[320px] mx-auto w-full">
            {canUseAiBridge && (
              <>
                {call.aiState === 'connected' ? (
                  <button
                    type="button"
                    onClick={onDropAi}
                    className="w-full py-2.5 px-4 rounded-2xl bg-violet-600 hover:bg-violet-500 active:scale-[0.99] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-lg shadow-violet-600/30 transition"
                  >
                    <DropIcon className="w-4 h-4" />
                    <span>Drop AI &amp; Unmute to Close</span>
                  </button>
                ) : call.aiState === 'dialing' ? (
                  <div className="w-full py-2.5 px-4 rounded-2xl bg-violet-500/20 border border-violet-400/30 text-violet-200 text-xs font-medium flex items-center justify-center gap-2">
                    <Bot className="w-4 h-4 animate-pulse" />
                    <span>Bringing in AI Receptionist (you&apos;re muted)…</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onInviteAi}
                    className="w-full py-2.5 px-4 rounded-2xl bg-white/12 hover:bg-violet-600 active:scale-[0.99] border border-white/15 text-white text-xs font-semibold flex items-center justify-center gap-2 transition"
                  >
                    <Bot className="w-4 h-4 text-violet-300" />
                    <span>Bring in AI Receptionist ({formatPhoneDisplay(demoAiNumber)})</span>
                  </button>
                )}

                {call.aiState === 'connected' && (
                  <div className="text-center text-[11px] text-violet-200/90">
                    {call.muted
                      ? 'Listening silently — dentist hears only AI'
                      : 'Unmuted — all 3 can hear each other'}
                  </div>
                )}
              </>
            )}

            {/* Zero-SMS backup sharing + Live Teleprompter */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenTeleprompter}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/25 text-[11px] font-medium text-violet-100 transition"
              >
                <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                <span>Script</span>
              </button>
              <a
                href={buildDemoEmailHref({
                  demoNumber: demoAiNumber,
                  demoName: demoAiName,
                  recipientEmail: call.remoteEmail,
                  recipientName: call.remoteName,
                })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-[11px] font-medium text-slate-200 transition"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email Demo</span>
              </a>
              <button
                type="button"
                onClick={() => void handleShareDemo()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-[11px] font-medium text-slate-200 transition"
              >
                {shareFeedback ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                <span>{shareFeedback === 'copied' ? 'Copied' : shareFeedback === 'shared' ? 'Shared' : 'Share'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadDemoVCard(demoAiNumber, demoAiName)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-[11px] font-medium text-slate-300 transition"
                title="Download contact card (.vcf)"
              >
                <span>.vcf</span>
              </button>
            </div>
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className="flex flex-col items-center gap-3">
          {showDtmf && call.phase !== 'ringing_in' && (
            <button
              type="button"
              onClick={() => setShowDtmf(false)}
              className="text-xs font-medium text-slate-300 hover:text-white transition"
            >
              Hide keypad
            </button>
          )}

          {call.phase === 'ringing_in' ? (
            <div className="flex items-center justify-center gap-12 w-full py-2">
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onHangup}
                  className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 active:scale-95 flex items-center justify-center shadow-lg shadow-rose-500/30 transition"
                  aria-label="Decline call"
                >
                  <PhoneOff className="w-7 h-7" />
                </button>
                <span className="text-xs text-slate-300">Decline</span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onAnswer}
                  className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-95 flex items-center justify-center shadow-lg shadow-emerald-500/30 transition"
                  aria-label="Answer call"
                >
                  <Phone className="w-7 h-7 fill-current" />
                </button>
                <span className="text-xs text-slate-300">Answer</span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={onHangup}
              disabled={call.phase === 'ended'}
              className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 active:scale-95 flex items-center justify-center shadow-lg shadow-rose-500/30 transition disabled:opacity-50"
              aria-label="End call"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ControlButton({
  icon,
  label,
  active,
  activeClass,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  activeClass: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1.5 group"
    >
      <div
        className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
          active ? activeClass : 'bg-white/10 group-hover:bg-white/20 text-white'
        }`}
      >
        {icon}
      </div>
      <span className="text-[11px] font-medium text-slate-300">{label}</span>
    </button>
  );
}
