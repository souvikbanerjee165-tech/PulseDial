import { useCallback, useEffect, useState } from 'react';
import {
  Grid3X3,
  Clock,
  Users,
  Settings,
  PhoneCall,
  Sun,
  Moon,
  Sparkles,
} from 'lucide-react';
import { api, ApiError } from './lib/api';
import { findContactByNumber, phoneMatchKey } from './lib/phone';
import { CallerIdMismatchModal } from './components/CallerIdMismatchModal';
import { useSoftphone } from './hooks/useSoftphone';
import { AuthGate } from './components/AuthGate';
import { DialerView } from './components/DialerView';
import { QueueView } from './components/QueueView';
import { RecentsView } from './components/RecentsView';
import { ContactsView } from './components/ContactsView';
import { SettingsView } from './components/SettingsView';
import { ContactModal } from './components/ContactModal';
import { CallOverlay } from './components/CallOverlay';
import { TeleprompterSheet } from './components/TeleprompterSheet';
import type {
  CallRecord,
  CallScript,
  Contact,
  LocalClientSettings,
  NavTab,
  ServerStatus,
} from './types';

const SETTINGS_KEY = 'pulsedial_settings_v1';

const DEFAULT_SETTINGS: LocalClientSettings = {
  callerIdOverride: '',
  callerNameOverride: '',
  defaultCountryCode: '+1',
  sipUsernameOverride: '',
  sipPasswordOverride: '',
  forceDemoMode: false,
  dtmfSounds: true,
  micDeviceId: '',
  speakerDeviceId: '',
  autoRecordCalls: true,
  recordingQuality: 'balanced',
  demoBridgeEnabled: true,
  demoAiNumber: '+13343780005',
  demoAiName: 'EnamelSoft AI Receptionist',
  theme: 'light',
};

function loadSettings(): LocalClientSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<LocalClientSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [tab, setTab] = useState<NavTab>('dialer');
  const [dialNumber, setDialNumber] = useState('');
  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [availableNumbers, setAvailableNumbers] = useState<Array<{ phoneNumber: string; connectionName?: string }>>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [settings, setSettings] = useState<LocalClientSettings>(loadSettings);

  const [pendingMismatchCall, setPendingMismatchCall] = useState<{
    targetNumber: string;
    targetName?: string;
    previousCallerId: string;
    previousCalledAt?: string;
    currentCallerId: string;
  } | null>(null);

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Partial<Contact> | null>(null);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [teleprompterTarget, setTeleprompterTarget] = useState<{
    contact?: Contact | null;
    phone?: string;
    name?: string;
  }>({});

  // Sync theme class on document root
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  const updateSettings = useCallback((patch: Partial<LocalClientSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [status, contactList, callList] = await Promise.all([
        api.telnyxStatus(),
        api.listContacts(),
        api.listCalls(),
      ]);
      setServerStatus(status);
      setContacts(contactList);
      setCalls(callList);
      // Load all owned Telnyx numbers for the instant Keypad Caller ID dropdown
      api
        .telnyxVerify()
        .then((res) => {
          if (res.numbers?.length > 0) setAvailableNumbers(res.numbers);
        })
        .catch(() => {});
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthenticated(false);
        setAuthRequired(true);
      } else {
        console.error('Failed to load workspace data:', err);
      }
    }
  }, []);

  useEffect(() => {
    api
      .authStatus()
      .then((res) => {
        setAuthRequired(res.authRequired);
        setAuthenticated(res.authenticated);
        setAuthChecked(true);
        if (res.authenticated) {
          void loadWorkspaceData();
        }
      })
      .catch(() => {
        setAuthChecked(true);
        setAuthenticated(true);
        void loadWorkspaceData();
      });
  }, [loadWorkspaceData]);

  const handleCallLogged = useCallback((record: CallRecord) => {
    setCalls((prev) => [record, ...prev.filter((c) => c.id !== record.id)]);
  }, []);

  const softphone = useSoftphone({
    contacts,
    serverStatus,
    settings,
    onCallLogged: handleCallLogged,
  });

  // Update speaker device when changed
  useEffect(() => {
    if (settings.speakerDeviceId) {
      void softphone.setSpeakerOutput(settings.speakerDeviceId);
    }
  }, [settings.speakerDeviceId, softphone.setSpeakerOutput]);

  const handleSaveContact = async (payload: {
    id?: string;
    name: string;
    phone: string;
    company?: string;
    email?: string;
    tags: string[];
    notes?: string;
    favorite: boolean;
  }) => {
    if (payload.id) {
      const updated = await api.updateContact(payload.id, payload);
      setContacts((prev) =>
        prev
          .map((c) => (c.id === updated.id ? updated : c))
          .sort((a, b) => (a.favorite === b.favorite ? a.name.localeCompare(b.name) : a.favorite ? -1 : 1))
      );
    } else {
      const created = await api.createContact(payload);
      setContacts((prev) =>
        [...prev, created].sort((a, b) =>
          a.favorite === b.favorite ? a.name.localeCompare(b.name) : a.favorite ? -1 : 1
        )
      );
    }
  };

  const handleDeleteContact = async (id: string) => {
    await api.deleteContact(id);
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const handleToggleFavorite = async (contact: Contact) => {
    const updated = await api.updateContact(contact.id, { favorite: !contact.favorite });
    setContacts((prev) =>
      prev
        .map((c) => (c.id === updated.id ? updated : c))
        .sort((a, b) => (a.favorite === b.favorite ? a.name.localeCompare(b.name) : a.favorite ? -1 : 1))
    );
  };

  const handleImportCsv = async (
    items: Array<{ name: string; phone: string; company?: string; email?: string; tags?: string[]; notes?: string }>
  ) => {
    const res = await api.importContacts(items);
    if (res.contacts.length > 0) {
      setContacts((prev) =>
        [...prev, ...res.contacts].sort((a, b) =>
          a.favorite === b.favorite ? a.name.localeCompare(b.name) : a.favorite ? -1 : 1
        )
      );
    }
    return res.imported;
  };

  const handleUpdateCall = async (id: string, patch: { disposition?: string; notes?: string }) => {
    const updated = await api.updateCall(id, patch);
    setCalls((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleDeleteCall = async (id: string) => {
    await api.deleteCall(id);
    setCalls((prev) => prev.filter((c) => c.id !== id));
  };

  const handleDeleteRecording = async (callId: string) => {
    const res = await api.deleteRecording(callId);
    setCalls((prev) => prev.map((c) => (c.id === callId ? res.call : c)));
  };

  const handleClearCalls = async () => {
    await api.clearCalls();
    setCalls([]);
  };

  const handleAnalyzeCall = async (callId: string) => {
    const res = await api.analyzeCallRecording(callId);
    setCalls((prev) => prev.map((c) => (c.id === callId ? res.call : c)));
  };

  const handlePatchContact = async (id: string, patch: Partial<Contact>) => {
    const updated = await api.updateContact(id, patch);
    setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleQueueImported = (imported: Contact[]) => {
    setContacts((prev) => {
      const byId = new Map(prev.map((c) => [c.id, c]));
      for (const c of imported) byId.set(c.id, c);
      return Array.from(byId.values()).sort((a, b) =>
        a.favorite === b.favorite ? a.name.localeCompare(b.name) : a.favorite ? -1 : 1
      );
    });
  };

  const handleScriptSaved = (contactId: string, script: CallScript) => {
    setContacts((prev) => prev.map((c) => (c.id === contactId ? { ...c, aiScript: script } : c)));
  };

  const openTeleprompterFor = (opts: { contact?: Contact | null; phone?: string; name?: string }) => {
    const matched =
      opts.contact ||
      (opts.phone ? findContactByNumber(contacts, opts.phone) : undefined) ||
      null;
    setTeleprompterTarget({ contact: matched, phone: opts.phone, name: opts.name });
    setTeleprompterOpen(true);
  };

  const handleLogout = async () => {
    softphone.disconnect();
    await api.logout();
    setAuthenticated(false);
  };

  const activeCallerIdDisplay =
    settings.callerIdOverride || softphone.activeCallerId || serverStatus?.callerId || '';

  const requestCall = useCallback(
    (num: string, name?: string) => {
      const targetKey = phoneMatchKey(num);
      const currentCidKey = phoneMatchKey(activeCallerIdDisplay);
      if (targetKey && currentCidKey) {
        const lastOutbound = calls.find(
          (c) =>
            c.direction === 'outbound' &&
            Boolean(c.callerId) &&
            phoneMatchKey(c.remoteNumber) === targetKey
        );
        if (lastOutbound?.callerId && phoneMatchKey(lastOutbound.callerId) !== currentCidKey) {
          setPendingMismatchCall({
            targetNumber: num,
            targetName: name || lastOutbound.remoteName,
            previousCallerId: lastOutbound.callerId,
            previousCalledAt: lastOutbound.startedAt,
            currentCallerId: activeCallerIdDisplay,
          });
          return;
        }
      }
      void softphone.placeCall(num, name);
    },
    [activeCallerIdDisplay, calls, softphone]
  );

  const openNewContact = (prefill?: Partial<Contact>) => {
    setEditingContact(prefill || null);
    setContactModalOpen(true);
  };

  if (!authChecked) {
    return (
      <div className="h-full flex items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
        Loading PulseDial…
      </div>
    );
  }

  if (authRequired && !authenticated) {
    return (
      <AuthGate
        onUnlocked={() => {
          setAuthenticated(true);
          void loadWorkspaceData();
        }}
      />
    );
  }

  const missedBadge = calls.filter((c) => c.status === 'missed').length;
  const pendingQueueBadge = contacts.filter(
    (c) => Boolean(c.queueOrder || c.queueStatus) && (c.queueStatus || 'pending') === 'pending'
  ).length;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dialer', label: 'Keypad', icon: <Grid3X3 className="w-5 h-5" /> },
    {
      id: 'queue',
      label: 'Queue',
      icon: <Sparkles className="w-5 h-5" />,
      badge: pendingQueueBadge > 0 ? pendingQueueBadge : undefined,
    },
    {
      id: 'recents',
      label: 'Recents',
      icon: <Clock className="w-5 h-5" />,
      badge: missedBadge > 0 ? missedBadge : undefined,
    },
    { id: 'contacts', label: 'Contacts', icon: <Users className="w-5 h-5" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-5 h-5" /> },
  ];

  const statusDotClass =
    softphone.connectionStatus === 'ready'
      ? 'bg-emerald-500'
      : softphone.connectionStatus === 'error'
      ? 'bg-rose-500'
      : softphone.connectionStatus === 'connecting'
      ? 'bg-blue-500 animate-pulse'
      : 'bg-amber-500';

  return (
    <div className="h-full flex flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {/* Hidden audio element for remote WebRTC audio (playsInline required for iOS Safari) */}
      <audio id="pulsedial-remote-audio" ref={softphone.remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-2.5 px-2 py-1.5 mb-6">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <PhoneCall className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight leading-none">PulseDial</div>
            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--text-muted)]">
              <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
              <span>
                {softphone.connectionStatus === 'ready'
                  ? 'Telnyx Live'
                  : softphone.connectionStatus === 'error'
                  ? 'Error'
                  : softphone.connectionStatus === 'connecting'
                  ? 'Connecting'
                  : 'Demo Mode'}
              </span>
            </div>
          </div>
        </div>

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-slate-900 dark:bg-blue-600 text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
          className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition mt-2"
        >
          {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{settings.theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
      </aside>

      {/* Mobile Compact Header */}
      <header className="lg:hidden flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 safe-top">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
            <PhoneCall className="w-3.5 h-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight">PulseDial</span>
        </div>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-secondary)]"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
          <span>
            {softphone.connectionStatus === 'ready'
              ? 'Live'
              : softphone.connectionStatus === 'error'
              ? 'Error'
              : 'Demo'}
          </span>
        </button>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto overscroll-contain">
        {tab === 'dialer' && (
          <DialerView
            dialNumber={dialNumber}
            setDialNumber={setDialNumber}
            contacts={contacts}
            callerId={activeCallerIdDisplay}
            availableNumbers={availableNumbers}
            connectionStatus={softphone.connectionStatus}
            dtmfSounds={settings.dtmfSounds}
            autoRecordCalls={settings.autoRecordCalls}
            demoBridgeReady={Boolean(serverStatus?.demoBridgeReady)}
            demoBridgeEnabled={settings.demoBridgeEnabled}
            demoAiNumber={settings.demoAiNumber || serverStatus?.demoAiNumber || '+13343780005'}
            demoAiName={settings.demoAiName || serverStatus?.demoAiName || 'EnamelSoft AI Receptionist'}
            onSelectCallerId={(phone) => updateSettings({ callerIdOverride: phone })}
            onToggleAutoRecord={() => updateSettings({ autoRecordCalls: !settings.autoRecordCalls })}
            onToggleDemoBridge={() => updateSettings({ demoBridgeEnabled: !settings.demoBridgeEnabled })}
            onCall={requestCall}
            onSimulateIncoming={() => softphone.simulateIncomingCall()}
            onAddContact={(phone) => openNewContact({ phone })}
            onOpenSettings={() => setTab('settings')}
          />
        )}

        {tab === 'queue' && (
          <QueueView
            contacts={contacts}
            geminiConfigured={Boolean(serverStatus?.geminiConfigured)}
            onContactsImported={handleQueueImported}
            onUpdateContact={handlePatchContact}
            onCall={requestCall}
            onOpenTeleprompter={(c) => openTeleprompterFor({ contact: c })}
          />
        )}

        {tab === 'recents' && (
          <RecentsView
            calls={calls}
            contacts={contacts}
            demoAiNumber={settings.demoAiNumber || serverStatus?.demoAiNumber || '+13343780005'}
            demoAiName={settings.demoAiName || serverStatus?.demoAiName || 'EnamelSoft AI Receptionist'}
            onCall={requestCall}
            onSaveAsContact={(phone, name) => openNewContact({ phone, name })}
            onUpdateCall={handleUpdateCall}
            onDeleteCall={handleDeleteCall}
            onDeleteRecording={handleDeleteRecording}
            onAnalyzeCall={handleAnalyzeCall}
            onClearCalls={handleClearCalls}
          />
        )}

        {tab === 'contacts' && (
          <ContactsView
            contacts={contacts}
            onCall={requestCall}
            onAdd={() => openNewContact()}
            onEdit={(c) => openNewContact(c)}
            onToggleFavorite={handleToggleFavorite}
            onDelete={handleDeleteContact}
            onImportCsv={handleImportCsv}
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            serverStatus={serverStatus}
            connectionStatus={softphone.connectionStatus}
            connectionMessage={softphone.connectionMessage}
            settings={settings}
            audioDevices={softphone.audioDevices}
            onUpdateSettings={updateSettings}
            onReconnect={() => void softphone.connect()}
            onRefreshDevices={() => void softphone.refreshAudioDevices()}
            onLogout={() => void handleLogout()}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="lg:hidden grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 safe-bottom pt-1.5 px-1">
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition ${
                active ? 'text-blue-600 dark:text-blue-400' : 'text-[var(--text-muted)]'
              }`}
            >
              <div className="relative">
                {item.icon}
                {item.badge !== undefined && (
                  <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-semibold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Add / Edit Contact Modal */}
      <ContactModal
        open={contactModalOpen}
        initial={editingContact}
        onClose={() => setContactModalOpen(false)}
        onSave={handleSaveContact}
      />

      {/* Active / Incoming Call Overlay */}
      {softphone.activeCall && (
        <CallOverlay
          call={softphone.activeCall}
          demoAiNumber={settings.demoAiNumber || serverStatus?.demoAiNumber || '+13343780005'}
          demoAiName={settings.demoAiName || serverStatus?.demoAiName || 'EnamelSoft AI Receptionist'}
          onAnswer={softphone.answerCall}
          onHangup={softphone.hangupCall}
          onToggleMute={softphone.toggleMute}
          onToggleHold={() => void softphone.toggleHold()}
          onToggleRecording={() => void softphone.toggleRecording()}
          onInviteAi={() => void softphone.inviteAiDemo()}
          onDropAi={() => void softphone.dropAiDemo()}
          onOpenTeleprompter={() =>
            openTeleprompterFor({
              phone: softphone.activeCall?.remoteNumber,
              name: softphone.activeCall?.remoteName,
            })
          }
          onSendDtmf={softphone.sendDtmf}
        />
      )}

      {/* Tailored AI Teleprompter Drawer / Modal */}
      <TeleprompterSheet
        open={teleprompterOpen}
        contact={teleprompterTarget.contact}
        phone={teleprompterTarget.phone}
        name={teleprompterTarget.name}
        onClose={() => setTeleprompterOpen(false)}
        onScriptSaved={handleScriptSaved}
      />

      {/* Caller ID Mismatch Reminder Modal */}
      <CallerIdMismatchModal
        open={Boolean(pendingMismatchCall)}
        targetNumber={pendingMismatchCall?.targetNumber || ''}
        targetName={pendingMismatchCall?.targetName}
        previousCallerId={pendingMismatchCall?.previousCallerId || ''}
        previousCalledAt={pendingMismatchCall?.previousCalledAt}
        currentCallerId={pendingMismatchCall?.currentCallerId || ''}
        onUsePrevious={() => {
          const req = pendingMismatchCall;
          setPendingMismatchCall(null);
          if (!req) return;
          updateSettings({ callerIdOverride: req.previousCallerId });
          void softphone.placeCall(req.targetNumber, req.targetName, req.previousCallerId);
        }}
        onContinueCurrent={() => {
          const req = pendingMismatchCall;
          setPendingMismatchCall(null);
          if (!req) return;
          void softphone.placeCall(req.targetNumber, req.targetName);
        }}
        onCancel={() => setPendingMismatchCall(null)}
      />
    </div>
  );
}
