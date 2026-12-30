import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Grid3X3,
  Clock,
  Users,
  Settings,
  PhoneCall,
  Sun,
  Moon,
  Sparkles,
  BarChart3,
} from 'lucide-react';
import { api, ApiError } from './lib/api';
import { findContactByNumber, phoneMatchKey } from './lib/phone';
import { detectUsTimeZone } from './lib/usTimezones';
import { CallerIdMismatchModal } from './components/CallerIdMismatchModal';
import { MuseIntakeModal } from './components/MuseIntakeModal';
import { useSoftphone } from './hooks/useSoftphone';
import { AuthGate } from './components/AuthGate';
import { DialerView } from './components/DialerView';
import { QueueView } from './components/QueueView';
import { RecentsView } from './components/RecentsView';
import { ContactsView } from './components/ContactsView';
import { UsageView } from './components/UsageView';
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
  ProductConfig,
  ProductId,
  SalesPlaybook,
  ServerStatus,
} from './types';

const SETTINGS_KEY = 'pulsedial_settings_v1';
const PRODUCT_KEY = 'pulsedial_active_product_v1';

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

function makeFallbackProductConfig(productId: ProductId, defaultCallerId = ''): ProductConfig {
  const ts = new Date().toISOString();
  if (productId === 'baydispatch') {
    return {
      productId: 'baydispatch',
      displayName: 'BayDispatch',
      accentColor: 'indigo',
      rotationNumbers: [],
      rotationMode: 'manual',
      activeCallerId: defaultCallerId,
      lastRotatedIndex: 0,
      demoBridgeEnabled: false,
      demoAiNumber: '',
      demoAiName: 'BayDispatch AI Demo',
      updatedAt: ts,
    };
  }
  return {
    productId: 'enamelsoft',
    displayName: 'EnamelSoft',
    accentColor: 'emerald',
    rotationNumbers: defaultCallerId
      ? [{ phoneNumber: defaultCallerId, timeZone: 'ET', label: 'Primary', enabled: true }]
      : [],
    rotationMode: 'manual',
    activeCallerId: defaultCallerId,
    lastRotatedIndex: 0,
    demoBridgeEnabled: true,
    demoAiNumber: '+13343780005',
    demoAiName: 'EnamelSoft AI Receptionist',
    updatedAt: ts,
  };
}

function loadSettings(): LocalClientSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<LocalClientSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadActiveProduct(): ProductId {
  try {
    const raw = localStorage.getItem(PRODUCT_KEY);
    return raw === 'baydispatch' ? 'baydispatch' : 'enamelsoft';
  } catch {
    return 'enamelsoft';
  }
}

export default function App() {
  const [activeProduct, setActiveProductState] = useState<ProductId>(loadActiveProduct);
  const [tab, setTab] = useState<NavTab>('dialer');
  const [dialNumber, setDialNumber] = useState('');
  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [productConfigs, setProductConfigs] = useState<Record<ProductId, ProductConfig>>({
    enamelsoft: makeFallbackProductConfig('enamelsoft'),
    baydispatch: makeFallbackProductConfig('baydispatch'),
  });
  const [playbooks, setPlaybooks] = useState<Partial<Record<ProductId, SalesPlaybook>>>({});
  const [availableNumbers, setAvailableNumbers] = useState<Array<{ phoneNumber: string; connectionName?: string }>>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [settings, setSettings] = useState<LocalClientSettings>(loadSettings);

  const [museIntakeOpen, setMuseIntakeOpen] = useState(false);
  const [pendingMismatchCall, setPendingMismatchCall] = useState<{
    targetNumber: string;
    targetName?: string;
    targetCity?: string;
    previousCallerId: string;
    previousCalledAt?: string;
    previousProduct?: ProductId;
    intendedCallerId: string;
    advanceRotationIndex?: number;
  } | null>(null);

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Partial<Contact> | null>(null);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [teleprompterTarget, setTeleprompterTarget] = useState<{
    contact?: Contact | null;
    phone?: string;
    name?: string;
  }>({});

  const setActiveProduct = useCallback((pid: ProductId) => {
    setActiveProductState(pid);
    try {
      localStorage.setItem(PRODUCT_KEY, pid);
    } catch {
      // ignore storage errors
    }
  }, []);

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
      const [status, productsRes, contactList, callList] = await Promise.all([
        api.telnyxStatus(),
        api.getProducts(),
        api.listContacts('all'),
        api.listCalls('all'),
      ]);
      setServerStatus(status);
      setProductConfigs(productsRes.configs);
      setPlaybooks(productsRes.playbooks);
      setContacts(contactList);
      setCalls(callList);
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

  // Isolated contacts & calls per active product workspace
  const productContacts = useMemo(
    () => contacts.filter((c) => (c.productId || 'enamelsoft') === activeProduct),
    [contacts, activeProduct]
  );

  const productCalls = useMemo(
    () => calls.filter((c) => (c.productId || 'enamelsoft') === activeProduct),
    [calls, activeProduct]
  );

  const activeConfig = productConfigs[activeProduct];
  const activePlaybook = playbooks[activeProduct] || null;
  const isBay = activeProduct === 'baydispatch';

  const handleCallLogged = useCallback((record: CallRecord) => {
    setCalls((prev) => [record, ...prev.filter((c) => c.id !== record.id)]);
  }, []);

  const demoBridgeConfig = useMemo(
    () => ({
      enabled: activeConfig.demoBridgeEnabled,
      number: activeConfig.demoAiNumber,
      name: activeConfig.demoAiName || `${activeConfig.displayName} AI Demo`,
    }),
    [activeConfig.demoBridgeEnabled, activeConfig.demoAiNumber, activeConfig.demoAiName, activeConfig.displayName]
  );

  const softphone = useSoftphone({
    activeProduct,
    demoBridgeConfig,
    contacts: productContacts,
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

  const handleSaveProductConfig = useCallback(
    async (patch: Partial<ProductConfig>) => {
      const updated = await api.saveProductConfig(activeProduct, patch);
      setProductConfigs((prev) => ({ ...prev, [activeProduct]: updated }));
    },
    [activeProduct]
  );

  const handleSavePlaybook = useCallback(
    async (patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>) => {
      const updated = await api.savePlaybook(activeProduct, patch);
      setPlaybooks((prev) => ({ ...prev, [activeProduct]: updated }));
    },
    [activeProduct]
  );

  const handleSelectCallerId = useCallback(
    (phone: string) => {
      setProductConfigs((prev) => ({
        ...prev,
        [activeProduct]: { ...prev[activeProduct], activeCallerId: phone },
      }));
      void api
        .saveProductConfig(activeProduct, { activeCallerId: phone })
        .then((updated) => setProductConfigs((prev) => ({ ...prev, [activeProduct]: updated })))
        .catch(() => {});
    },
    [activeProduct]
  );

  const handleRotateNext = useCallback(() => {
    const enabled = activeConfig.rotationNumbers.filter((n) => n.enabled && n.phoneNumber.trim());
    if (enabled.length < 2) return;
    const currentIdx = enabled.findIndex(
      (n) => phoneMatchKey(n.phoneNumber) === phoneMatchKey(activeConfig.activeCallerId)
    );
    const nextIdx = (currentIdx + 1) % enabled.length;
    handleSelectCallerId(enabled[nextIdx].phoneNumber);
  }, [activeConfig.activeCallerId, activeConfig.rotationNumbers, handleSelectCallerId]);

  const activeCallerIdDisplay =
    activeConfig.activeCallerId ||
    activeConfig.rotationNumbers.find((n) => n.enabled)?.phoneNumber ||
    settings.callerIdOverride ||
    softphone.activeCallerId ||
    serverStatus?.callerId ||
    '';

  const resolveCallerIdForCall = useCallback(
    (targetNumber: string, targetCity?: string): { callerId: string; nextIndex?: number } => {
      const enabled = activeConfig.rotationNumbers.filter((n) => n.enabled && n.phoneNumber.trim());
      if (enabled.length === 0) {
        return { callerId: activeCallerIdDisplay };
      }

      if (activeConfig.rotationMode === 'timezone_match') {
        const matchedContact = findContactByNumber(productContacts, targetNumber);
        const targetTz =
          matchedContact?.timeZone ||
          detectUsTimeZone({ phone: targetNumber, city: targetCity || matchedContact?.city });
        if (targetTz) {
          const tzPool = enabled.filter((s) => s.timeZone === targetTz);
          const pool = tzPool.length > 0 ? tzPool : enabled;
          const idx = activeConfig.lastRotatedIndex % pool.length;
          return { callerId: pool[idx].phoneNumber, nextIndex: activeConfig.lastRotatedIndex + 1 };
        }
        const idx = activeConfig.lastRotatedIndex % enabled.length;
        return { callerId: enabled[idx].phoneNumber, nextIndex: activeConfig.lastRotatedIndex + 1 };
      }

      if (activeConfig.rotationMode === 'round_robin') {
        const idx = activeConfig.lastRotatedIndex % enabled.length;
        return { callerId: enabled[idx].phoneNumber, nextIndex: activeConfig.lastRotatedIndex + 1 };
      }

      return { callerId: activeCallerIdDisplay };
    },
    [activeCallerIdDisplay, activeConfig.lastRotatedIndex, activeConfig.rotationMode, activeConfig.rotationNumbers, productContacts]
  );

  const commitRotationIndex = useCallback(
    (nextIndex?: number, chosenCallerId?: string) => {
      if (nextIndex === undefined) return;
      const patch: Partial<ProductConfig> = { lastRotatedIndex: nextIndex };
      if (chosenCallerId) patch.activeCallerId = chosenCallerId;
      setProductConfigs((prev) => ({
        ...prev,
        [activeProduct]: { ...prev[activeProduct], ...patch },
      }));
      void api
        .saveProductConfig(activeProduct, patch)
        .then((updated) => setProductConfigs((prev) => ({ ...prev, [activeProduct]: updated })))
        .catch(() => {});
    },
    [activeProduct]
  );

  const requestCall = useCallback(
    (num: string, name?: string, city?: string) => {
      const targetKey = phoneMatchKey(num);
      const { callerId: intendedCallerId, nextIndex } = resolveCallerIdForCall(num, city);
      const intendedKey = phoneMatchKey(intendedCallerId);

      if (targetKey && intendedKey) {
        // Check active product's history first, then across both products so you never accidentally surprise a prospect!
        const lastOutbound =
          productCalls.find(
            (c) =>
              c.direction === 'outbound' &&
              Boolean(c.callerId) &&
              phoneMatchKey(c.remoteNumber) === targetKey
          ) ||
          calls.find(
            (c) =>
              c.direction === 'outbound' &&
              Boolean(c.callerId) &&
              phoneMatchKey(c.remoteNumber) === targetKey
          );

        if (lastOutbound?.callerId && phoneMatchKey(lastOutbound.callerId) !== intendedKey) {
          setPendingMismatchCall({
            targetNumber: num,
            targetName: name || lastOutbound.remoteName,
            targetCity: city,
            previousCallerId: lastOutbound.callerId,
            previousCalledAt: lastOutbound.startedAt,
            previousProduct: lastOutbound.productId || 'enamelsoft',
            intendedCallerId,
            advanceRotationIndex: nextIndex,
          });
          return;
        }
      }

      commitRotationIndex(nextIndex, intendedCallerId);
      void softphone.placeCall(num, name, intendedCallerId);
    },
    [calls, commitRotationIndex, productCalls, resolveCallerIdForCall, softphone]
  );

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
      const created = await api.createContact({ ...payload, productId: activeProduct });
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
    const res = await api.importContacts(items, activeProduct);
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
    await api.clearCalls(activeProduct);
    setCalls((prev) => prev.filter((c) => (c.productId || 'enamelsoft') !== activeProduct));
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
      (opts.phone ? findContactByNumber(productContacts, opts.phone) : undefined) ||
      null;
    setTeleprompterTarget({ contact: matched, phone: opts.phone, name: opts.name });
    setTeleprompterOpen(true);
  };

  const handleLogout = async () => {
    softphone.disconnect();
    await api.logout();
    setAuthenticated(false);
  };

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

  const missedBadge = productCalls.filter((c) => c.status === 'missed').length;
  const pendingQueueBadge = productContacts.filter(
    (c) => Boolean(c.queueOrder || c.queueStatus) && (c.queueStatus || 'pending') === 'pending'
  ).length;

  const enamelPending = contacts.filter(
    (c) => (c.productId || 'enamelsoft') === 'enamelsoft' && Boolean(c.queueOrder || c.queueStatus) && (c.queueStatus || 'pending') === 'pending'
  ).length;
  const bayPending = contacts.filter(
    (c) => c.productId === 'baydispatch' && Boolean(c.queueOrder || c.queueStatus) && (c.queueStatus || 'pending') === 'pending'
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
    { id: 'usage', label: 'Usage', icon: <BarChart3 className="w-5 h-5" /> },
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

  const activeNavClass = isBay ? 'bg-indigo-600 text-white shadow-sm' : 'bg-emerald-600 text-white shadow-sm';
  const activeMobileTabClass = isBay
    ? 'text-indigo-600 dark:text-indigo-400'
    : 'text-emerald-600 dark:text-emerald-400';

  return (
    <div className="h-full flex flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {/* Hidden audio element for remote WebRTC audio (playsInline required for iOS Safari) */}
      <audio id="pulsedial-remote-audio" ref={softphone.remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-2.5 px-2 py-1.5 mb-4">
          <div
            className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shadow-sm transition ${
              isBay ? 'bg-indigo-600' : 'bg-emerald-600'
            }`}
          >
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

        {/* Distinct Dual-Product Workspace Switcher */}
        <div className="mb-4 space-y-1.5">
          <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Dialer Workspace
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => setActiveProduct('enamelsoft')}
              className={`py-2 px-1.5 rounded-lg text-[11px] font-semibold transition flex flex-col items-center gap-0.5 ${
                !isBay
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>EnamelSoft</span>
              {enamelPending > 0 && (
                <span className={`text-[9px] font-mono ${!isBay ? 'text-emerald-100' : 'text-[var(--text-muted)]'}`}>
                  {enamelPending} queued
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveProduct('baydispatch')}
              className={`py-2 px-1.5 rounded-lg text-[11px] font-semibold transition flex flex-col items-center gap-0.5 ${
                isBay
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>BayDispatch</span>
              {bayPending > 0 && (
                <span className={`text-[9px] font-mono ${isBay ? 'text-indigo-100' : 'text-[var(--text-muted)]'}`}>
                  {bayPending} queued
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Centralized Muse Lead Intake Trigger */}
        <button
          type="button"
          onClick={() => setMuseIntakeOpen(true)}
          className="w-full mb-4 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold shadow-sm transition"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Muse Lead Intake</span>
        </button>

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
                    ? activeNavClass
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

      {/* Mobile Compact Header with Workspace Switcher & Muse Intake */}
      <header className="lg:hidden flex flex-col gap-2 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 safe-top">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg text-white flex items-center justify-center shrink-0 ${
                isBay ? 'bg-indigo-600' : 'bg-emerald-600'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
            </div>
            <span className="text-sm font-semibold tracking-tight truncate">PulseDial</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMuseIntakeOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-600 text-white text-[11px] font-semibold"
              title="Centralized Muse Lead Intake"
            >
              <Sparkles className="w-3 h-3" />
              <span>Intake</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-secondary)]"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
              <span>
                {softphone.connectionStatus === 'ready'
                  ? 'Live'
                  : softphone.connectionStatus === 'error'
                  ? 'Err'
                  : 'Demo'}
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-[var(--bg-subtle)]">
          <button
            type="button"
            onClick={() => setActiveProduct('enamelsoft')}
            className={`py-1.5 rounded-lg text-[11px] font-semibold transition ${
              !isBay ? 'bg-emerald-600 text-white shadow-sm' : 'text-[var(--text-secondary)]'
            }`}
          >
            EnamelSoft{enamelPending > 0 ? ` (${enamelPending})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveProduct('baydispatch')}
            className={`py-1.5 rounded-lg text-[11px] font-semibold transition ${
              isBay ? 'bg-indigo-600 text-white shadow-sm' : 'text-[var(--text-secondary)]'
            }`}
          >
            BayDispatch{bayPending > 0 ? ` (${bayPending})` : ''}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto overscroll-contain">
        {tab === 'dialer' && (
          <DialerView
            activeProduct={activeProduct}
            productLabel={activeConfig.displayName}
            dialNumber={dialNumber}
            setDialNumber={setDialNumber}
            contacts={productContacts}
            callerId={activeCallerIdDisplay}
            rotationNumbers={activeConfig.rotationNumbers}
            rotationMode={activeConfig.rotationMode}
            availableNumbers={availableNumbers}
            connectionStatus={softphone.connectionStatus}
            dtmfSounds={settings.dtmfSounds}
            autoRecordCalls={settings.autoRecordCalls}
            demoBridgeReady={Boolean(serverStatus?.demoBridgeReady)}
            demoBridgeEnabled={activeConfig.demoBridgeEnabled}
            demoAiNumber={activeConfig.demoAiNumber || ''}
            demoAiName={activeConfig.demoAiName || `${activeConfig.displayName} AI Demo`}
            onSelectCallerId={handleSelectCallerId}
            onRotateNext={handleRotateNext}
            onToggleAutoRecord={() => updateSettings({ autoRecordCalls: !settings.autoRecordCalls })}
            onToggleDemoBridge={() =>
              void handleSaveProductConfig({ demoBridgeEnabled: !activeConfig.demoBridgeEnabled })
            }
            onCall={requestCall}
            onSimulateIncoming={() => softphone.simulateIncomingCall()}
            onAddContact={(phone) => openNewContact({ phone })}
            onOpenSettings={() => setTab('settings')}
          />
        )}

        {tab === 'queue' && (
          <QueueView
            activeProduct={activeProduct}
            productLabel={activeConfig.displayName}
            contacts={productContacts}
            geminiConfigured={Boolean(serverStatus?.geminiConfigured)}
            onContactsImported={handleQueueImported}
            onUpdateContact={handlePatchContact}
            onCall={requestCall}
            onOpenTeleprompter={(c) => openTeleprompterFor({ contact: c })}
            onOpenMuseIntake={() => setMuseIntakeOpen(true)}
          />
        )}

        {tab === 'recents' && (
          <RecentsView
            activeProduct={activeProduct}
            productLabel={activeConfig.displayName}
            calls={productCalls}
            contacts={productContacts}
            demoAiNumber={activeConfig.demoAiNumber || ''}
            demoAiName={activeConfig.demoAiName || `${activeConfig.displayName} AI Demo`}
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
            contacts={productContacts}
            onCall={requestCall}
            onAdd={() => openNewContact()}
            onEdit={(c) => openNewContact(c)}
            onToggleFavorite={handleToggleFavorite}
            onDelete={handleDeleteContact}
            onImportCsv={handleImportCsv}
          />
        )}

        {tab === 'usage' && (
          <UsageView
            activeProduct={activeProduct}
            activeProductLabel={activeConfig.displayName}
            ownedNumbersCount={availableNumbers.length}
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            activeProduct={activeProduct}
            productConfig={activeConfig}
            playbook={activePlaybook}
            availableNumbers={availableNumbers}
            serverStatus={serverStatus}
            connectionStatus={softphone.connectionStatus}
            connectionMessage={softphone.connectionMessage}
            settings={settings}
            audioDevices={softphone.audioDevices}
            onUpdateSettings={updateSettings}
            onSaveProductConfig={handleSaveProductConfig}
            onSavePlaybook={handleSavePlaybook}
            onReconnect={() => void softphone.connect()}
            onRefreshDevices={() => void softphone.refreshAudioDevices()}
            onLogout={() => void handleLogout()}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="lg:hidden grid grid-cols-6 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 safe-bottom pt-1.5 px-0.5">
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition ${
                active ? activeMobileTabClass : 'text-[var(--text-muted)]'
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

      {/* Centralized Muse Lead Intake Modal */}
      <MuseIntakeModal
        open={museIntakeOpen}
        defaultTarget="auto"
        geminiConfigured={Boolean(serverStatus?.geminiConfigured)}
        onClose={() => setMuseIntakeOpen(false)}
        onImported={(imported) => handleQueueImported(imported)}
        onSwitchProductQueue={(pid) => {
          setActiveProduct(pid);
          setTab('queue');
        }}
      />

      {/* Active / Incoming Call Overlay */}
      {softphone.activeCall && (
        <CallOverlay
          call={softphone.activeCall}
          demoAiNumber={activeConfig.demoAiNumber || ''}
          demoAiName={activeConfig.demoAiName || `${activeConfig.displayName} AI Demo`}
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
        productId={activeProduct}
        contact={teleprompterTarget.contact}
        phone={teleprompterTarget.phone}
        name={teleprompterTarget.name}
        onClose={() => setTeleprompterOpen(false)}
        onScriptSaved={handleScriptSaved}
      />

      {/* Caller ID Mismatch Reminder Modal (works across both EnamelSoft & BayDispatch!) */}
      <CallerIdMismatchModal
        open={Boolean(pendingMismatchCall)}
        targetNumber={pendingMismatchCall?.targetNumber || ''}
        targetName={pendingMismatchCall?.targetName}
        previousCallerId={pendingMismatchCall?.previousCallerId || ''}
        previousCalledAt={pendingMismatchCall?.previousCalledAt}
        previousProduct={pendingMismatchCall?.previousProduct}
        currentCallerId={pendingMismatchCall?.intendedCallerId || ''}
        onUsePrevious={() => {
          const req = pendingMismatchCall;
          setPendingMismatchCall(null);
          if (!req) return;
          handleSelectCallerId(req.previousCallerId);
          void softphone.placeCall(req.targetNumber, req.targetName, req.previousCallerId);
        }}
        onContinueCurrent={() => {
          const req = pendingMismatchCall;
          setPendingMismatchCall(null);
          if (!req) return;
          commitRotationIndex(req.advanceRotationIndex, req.intendedCallerId);
          void softphone.placeCall(req.targetNumber, req.targetName, req.intendedCallerId);
        }}
        onCancel={() => setPendingMismatchCall(null)}
      />
    </div>
  );
}
