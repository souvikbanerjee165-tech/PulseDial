import { useCallback, useEffect, useRef, useState } from 'react';
import { TelnyxRTC } from '@telnyx/webrtc';
import { api } from '../lib/api';
import { playDtmfTone, startRingtone, stopRingtone } from '../lib/audio';
import { findContactByNumber, normalizeE164 } from '../lib/phone';
import { DualStreamCallRecorder, type RecordedAudioResult } from '../lib/recorder';
import type {
  ActiveCallState,
  CallDirection,
  CallRecord,
  CallStatus,
  ConnectionStatus,
  Contact,
  LocalClientSettings,
  ProductId,
  ServerStatus,
} from '../types';

interface TelnyxCallLike {
  id?: string;
  state?: string;
  direction?: string;
  localStream?: MediaStream;
  remoteStream?: MediaStream;
  peer?: {
    instance?: RTCPeerConnection;
  };
  options?: {
    remoteCallerNumber?: string;
    remoteCallerName?: string;
    destinationNumber?: string;
    callerNumber?: string;
  };
  answer: () => void;
  hangup: () => void;
  toggleAudioMute?: () => void;
  muteAudio?: () => void;
  unmuteAudio?: () => void;
  toggleHold?: () => Promise<void> | void;
  hold?: () => Promise<void> | void;
  unhold?: () => Promise<void> | void;
  dtmf?: (digit: string) => void;
  setAudioInDevice?: (deviceId: string) => Promise<void>;
  setAudioOutDevice?: (deviceId: string) => Promise<void>;
}

interface UseSoftphoneOptions {
  activeProduct: ProductId;
  demoBridgeConfig: {
    enabled: boolean;
    number: string;
    name: string;
  };
  contacts: Contact[];
  serverStatus: ServerStatus | null;
  settings: LocalClientSettings;
  onCallLogged: (record: CallRecord) => void;
}

export function useSoftphone({
  activeProduct,
  demoBridgeConfig,
  contacts,
  serverStatus,
  settings,
  onCallLogged,
}: UseSoftphoneOptions) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [connectionMessage, setConnectionMessage] = useState<string>('');
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [activeCallerId, setActiveCallerId] = useState<string>('');
  const [audioDevices, setAudioDevices] = useState<{
    inputs: MediaDeviceInfo[];
    outputs: MediaDeviceInfo[];
  }>({ inputs: [], outputs: [] });

  const clientRef = useRef<TelnyxRTC | null>(null);
  const currentCallRef = useRef<TelnyxCallLike | null>(null);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const contactsRef = useRef<Contact[]>(contacts);
  const settingsRef = useRef<LocalClientSettings>(settings);
  const activeProductRef = useRef<ProductId>(activeProduct);
  const demoBridgeConfigRef = useRef(demoBridgeConfig);
  const demoTimersRef = useRef<number[]>([]);
  const loggedCallRef = useRef<boolean>(false);

  // Silent call recording state
  const recorderRef = useRef<DualStreamCallRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const trackAttachTimerRef = useRef<number | null>(null);
  const savedRecordingResultRef = useRef<RecordedAudioResult | null>(null);

  // 3-way AI Demo Bridge state
  const bridgeSessionIdRef = useRef<string | null>(null);
  const bridgePollRef = useRef<number | null>(null);
  const expectingBridgeAgentRef = useRef<boolean>(false);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    activeProductRef.current = activeProduct;
  }, [activeProduct]);

  useEffect(() => {
    demoBridgeConfigRef.current = demoBridgeConfig;
  }, [demoBridgeConfig]);

  const clearDemoTimers = useCallback(() => {
    for (const id of demoTimersRef.current) {
      window.clearTimeout(id);
    }
    demoTimersRef.current = [];
  }, []);

  const stopTrackAttachPolling = useCallback(() => {
    if (trackAttachTimerRef.current !== null) {
      window.clearInterval(trackAttachTimerRef.current);
      trackAttachTimerRef.current = null;
    }
  }, []);

  const stopBridgePolling = useCallback(() => {
    if (bridgePollRef.current !== null) {
      window.clearInterval(bridgePollRef.current);
      bridgePollRef.current = null;
    }
  }, []);

  const getActiveStreams = useCallback(() => {
    const call = currentCallRef.current;
    const remoteElStream =
      remoteAudioRef.current?.srcObject instanceof MediaStream
        ? remoteAudioRef.current.srcObject
        : null;
    return {
      localStream: call?.localStream || null,
      remoteStream: call?.remoteStream || remoteElStream,
      peerConnection: call?.peer?.instance || null,
    };
  }, []);

  // Starts silent recording without emitting any beep, tone, or announcement
  const startSilentRecording = useCallback(
    async (isDemo: boolean) => {
      if (recorderRef.current?.isActive) return;

      const recorder = new DualStreamCallRecorder(settingsRef.current.recordingQuality || 'balanced');
      recorderRef.current = recorder;

      const streams = getActiveStreams();
      const started = await recorder.start({
        ...streams,
        audioContext: audioCtxRef.current,
        isDemo,
      });

      if (!started) {
        recorderRef.current = null;
        setActiveCall((prev) => (prev ? { ...prev, isRecording: false } : prev));
        return;
      }

      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              isRecording: true,
              recordingFormatLabel: recorder.formatInfo.codecLabel,
            }
          : prev
      );

      // Attach late-arriving remote/local audio tracks (common on mobile WebRTC ICE establishment)
      if (!isDemo) {
        stopTrackAttachPolling();
        let attempts = 0;
        trackAttachTimerRef.current = window.setInterval(() => {
          attempts += 1;
          if (!recorderRef.current?.isActive || attempts > 20) {
            stopTrackAttachPolling();
            return;
          }
          recorderRef.current.attachTracks(getActiveStreams());
        }, 400);
      }
    },
    [getActiveStreams, stopTrackAttachPolling]
  );

  const stopSilentRecording = useCallback(async (): Promise<RecordedAudioResult | null> => {
    stopTrackAttachPolling();
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (!rec) return null;

    const result = await rec.stop();
    setActiveCall((prev) => (prev ? { ...prev, isRecording: false } : prev));
    return result;
  }, [stopTrackAttachPolling]);

  const toggleRecording = useCallback(async () => {
    const curr = activeCallRef.current;
    if (!curr || (curr.phase !== 'active' && curr.phase !== 'held')) return;

    if (recorderRef.current?.isActive) {
      const partial = await stopSilentRecording();
      if (partial) {
        savedRecordingResultRef.current = partial;
      }
      return;
    }

    await startSilentRecording(curr.isDemo);
  }, [startSilentRecording, stopSilentRecording]);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices({
        inputs: devices.filter((d) => d.kind === 'audioinput'),
        outputs: devices.filter((d) => d.kind === 'audiooutput'),
      });
    } catch {
      // Ignore permission/enumeration errors
    }
  }, []);

  useEffect(() => {
    refreshAudioDevices();
  }, [refreshAudioDevices]);

  const finalizeAndLogCall = useCallback(
    async (
      state: ActiveCallState,
      statusOverride?: CallStatus,
      delayResetMs = 1400
    ) => {
      stopRingtone();
      clearDemoTimers();
      stopBridgePolling();
      expectingBridgeAgentRef.current = false;
      const activeBridgeId = state.bridgeSessionId || bridgeSessionIdRef.current;
      bridgeSessionIdRef.current = null;
      if (activeBridgeId && !state.isDemo) {
        void api.endDemoBridgeSession(activeBridgeId).catch(() => {});
      }

      // Stop and flush recording right away before tearing down the call UI
      const stoppedRecording = await stopSilentRecording();
      const recordingToUpload = stoppedRecording || savedRecordingResultRef.current;
      savedRecordingResultRef.current = null;

      const endedAtMs = Date.now();
      const durationSec = state.connectedAt
        ? Math.max(0, Math.round((endedAtMs - state.connectedAt) / 1000))
        : state.durationSec;

      let status: CallStatus = statusOverride || 'completed';
      if (!statusOverride) {
        if (state.connectedAt || durationSec > 0) status = 'completed';
        else if (state.direction === 'inbound') status = 'missed';
        else status = 'canceled';
      }

      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              phase: 'ended',
              isRecording: false,
              durationSec,
            }
          : null
      );

      if (!loggedCallRef.current) {
        loggedCallRef.current = true;
        try {
          const matched = findContactByNumber(contactsRef.current, state.remoteNumber);
          let record = await api.createCall({
            productId: activeProductRef.current,
            direction: state.direction,
            status,
            remoteNumber: state.remoteNumber,
            remoteName: state.remoteName || matched?.name,
            callerId: state.callerId || activeCallerId || undefined,
            startedAt: new Date(state.startedAt).toISOString(),
            endedAt: new Date(endedAtMs).toISOString(),
            durationSec,
            isDemo: state.isDemo,
            usedDemoBridge: Boolean(state.bridgeSessionId),
            telnyxCallId: state.callId,
          });
          onCallLogged(record);

          // Upload silent recording organized by date & phone number on the server
          if (recordingToUpload && recordingToUpload.blob.size > 0) {
            try {
              const uploadRes = await api.uploadRecording(record.id, recordingToUpload.blob, {
                mimeType: recordingToUpload.mimeType,
                durationSec: recordingToUpload.durationSec || durationSec,
                bitrateBps: recordingToUpload.bitrateBps,
                codecLabel: recordingToUpload.codecLabel,
              });
              record = uploadRes.call;
              onCallLogged(record);
            } catch (uploadErr) {
              console.error('Failed to upload call recording:', uploadErr);
            }
          }
        } catch (err) {
          console.error('Failed to persist call log:', err);
        }
      }

      currentCallRef.current = null;
      window.setTimeout(() => {
        setActiveCall((curr) => (curr?.phase === 'ended' ? null : curr));
      }, delayResetMs);
    },
    [activeCallerId, clearDemoTimers, onCallLogged, stopSilentRecording]
  );

  // Live call duration timer
  useEffect(() => {
    if (!activeCall || (activeCall.phase !== 'active' && activeCall.phase !== 'held')) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveCall((prev) => {
        if (!prev || !prev.connectedAt) return prev;
        return {
          ...prev,
          durationSec: Math.max(0, Math.floor((Date.now() - prev.connectedAt) / 1000)),
        };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.phase, activeCall?.connectedAt]);

  const disconnect = useCallback(() => {
    stopRingtone();
    clearDemoTimers();
    void stopSilentRecording();
    if (clientRef.current) {
      try {
        clientRef.current.disconnect();
      } catch {
        // ignore disconnect errors
      }
      clientRef.current = null;
    }
    currentCallRef.current = null;
    setConnectionStatus('disconnected');
    setConnectionMessage('Disconnected');
  }, [clearDemoTimers, stopSilentRecording]);

  const connect = useCallback(async () => {
    disconnect();
    setConnectionStatus('connecting');
    setConnectionMessage('Connecting to Telnyx...');

    const curSettings = settingsRef.current;

    if (curSettings.forceDemoMode) {
      setActiveCallerId(curSettings.callerIdOverride || serverStatus?.callerId || '+15550100199');
      setConnectionStatus('demo');
      setConnectionMessage('Demo Mode active — simulated calls & full contact/history sync');
      return;
    }

    const hasLocalSip =
      curSettings.sipUsernameOverride.trim() && curSettings.sipPasswordOverride.trim();

    let rtcOptions: Record<string, unknown> | null = null;
    let resolvedCallerId = curSettings.callerIdOverride || serverStatus?.callerId || '';

    if (hasLocalSip) {
      rtcOptions = {
        login: curSettings.sipUsernameOverride.trim(),
        password: curSettings.sipPasswordOverride.trim(),
      };
    } else {
      try {
        const creds = await api.telnyxToken(
          curSettings.callerIdOverride || undefined,
          curSettings.callerNameOverride || undefined
        );
        resolvedCallerId = curSettings.callerIdOverride || creds.callerId || '';
        setActiveCallerId(resolvedCallerId);

        if (creds.mode === 'demo') {
          setConnectionStatus('demo');
          setConnectionMessage(creds.message || 'Demo Mode — configure Telnyx credentials to call PSTN');
          return;
        }
        if (creds.mode === 'token' && creds.loginToken) {
          rtcOptions = { login_token: creds.loginToken };
        } else if (creds.mode === 'sip' && creds.login && creds.password) {
          rtcOptions = { login: creds.login, password: creds.password };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch Telnyx credentials';
        setConnectionStatus('error');
        setConnectionMessage(msg);
        return;
      }
    }

    if (!rtcOptions) {
      setConnectionStatus('demo');
      setConnectionMessage('Demo Mode active — add Telnyx credentials in .env or Settings');
      return;
    }

    setActiveCallerId(resolvedCallerId);

    try {
      const client = new TelnyxRTC(rtcOptions as ConstructorParameters<typeof TelnyxRTC>[0]);
      if (remoteAudioRef.current) {
        client.remoteElement = remoteAudioRef.current;
      } else {
        client.remoteElement = 'pulsedial-remote-audio';
      }

      client.on('telnyx.ready', () => {
        setConnectionStatus('ready');
        setConnectionMessage('Connected to Telnyx WebRTC');
        refreshAudioDevices();
      });

      client.on('telnyx.error', (event: { error?: { message?: string; code?: string | number } }) => {
        const msg = event?.error?.message || 'Telnyx WebRTC connection error';
        setConnectionStatus('error');
        setConnectionMessage(msg);
        const curr = activeCallRef.current;
        if (curr && curr.phase !== 'ended') {
          void finalizeAndLogCall(curr, 'failed');
        }
      });

      client.on('telnyx.socket.close', () => {
        setConnectionStatus((prev) => (prev === 'error' ? prev : 'disconnected'));
        setConnectionMessage('Socket closed');
      });

      client.on('telnyx.notification', (notification: { type?: string; call?: TelnyxCallLike }) => {
        if (notification?.type !== 'callUpdate' || !notification.call) return;
        const call = notification.call;
        const state = call.state || '';
        const isInbound = call.direction === 'inbound';

        if (state === 'ringing' && isInbound) {
          currentCallRef.current = call;

          // Auto-answer silently when this incoming leg is our own 3-Way Demo Bridge browser connection
          if (expectingBridgeAgentRef.current && bridgeSessionIdRef.current) {
            expectingBridgeAgentRef.current = false;
            try {
              call.answer();
            } catch (err) {
              console.error('Failed to auto-answer bridge agent leg:', err);
            }
            return;
          }

          loggedCallRef.current = false;
          savedRecordingResultRef.current = null;
          const remoteNumber = call.options?.remoteCallerNumber || 'Unknown';
          const matched = findContactByNumber(contactsRef.current, remoteNumber);
          startRingtone('inbound');
          setActiveCall({
            phase: 'ringing_in',
            direction: 'inbound',
            remoteNumber,
            remoteName: matched?.name || call.options?.remoteCallerName,
            remoteEmail: matched?.email,
            callerId: call.options?.destinationNumber || resolvedCallerId,
            startedAt: Date.now(),
            durationSec: 0,
            muted: false,
            held: false,
            isRecording: false,
            isDemo: false,
            aiState: 'idle',
            dtmfHistory: '',
            callId: call.id,
          });
          return;
        }

        if (state === 'new' || state === 'trying' || state === 'requesting') {
          currentCallRef.current = call;
          setActiveCall((prev) => (prev ? { ...prev, phase: 'dialing', callId: call.id } : prev));
          return;
        }

        if (state === 'early' || state === 'ringing') {
          currentCallRef.current = call;
          if (!isInbound) {
            setActiveCall((prev) => (prev ? { ...prev, phase: 'ringing_out', callId: call.id } : prev));
          }
          return;
        }

        if (state === 'active') {
          currentCallRef.current = call;
          stopRingtone();
          // For 3-way Demo Bridge calls, wait until the dentist answers to flip timer to active
          if (bridgeSessionIdRef.current) {
            if (recorderRef.current?.isActive) {
              recorderRef.current.attachTracks(getActiveStreams());
            }
            return;
          }
          const wasAlreadyConnected = Boolean(activeCallRef.current?.connectedAt);
          setActiveCall((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'active',
                  held: false,
                  connectedAt: prev.connectedAt || Date.now(),
                  callId: call.id,
                }
              : prev
          );
          // Silently auto-start recording the moment the call connects (if enabled)
          if (!wasAlreadyConnected && settingsRef.current.autoRecordCalls) {
            void startSilentRecording(false);
          } else if (recorderRef.current?.isActive) {
            recorderRef.current.attachTracks(getActiveStreams());
          }
          return;
        }

        if (state === 'held') {
          setActiveCall((prev) => (prev ? { ...prev, phase: 'held', held: true } : prev));
          return;
        }

        if (state === 'hangup' || state === 'destroy' || state === 'purge') {
          const curr = activeCallRef.current;
          if (curr && curr.phase !== 'ended') {
            void finalizeAndLogCall(curr);
          } else {
            stopRingtone();
            void stopSilentRecording();
            currentCallRef.current = null;
          }
        }
      });

      clientRef.current = client;
      client.connect();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to initialize TelnyxRTC client';
      setConnectionStatus('error');
      setConnectionMessage(msg);
    }
  }, [
    disconnect,
    finalizeAndLogCall,
    getActiveStreams,
    refreshAudioDevices,
    serverStatus?.callerId,
    startSilentRecording,
    stopSilentRecording,
  ]);

  // Auto-connect when server status loads or Demo Mode toggle changes
  useEffect(() => {
    if (!serverStatus) return;
    void connect();
    return () => {
      stopRingtone();
      clearDemoTimers();
      stopTrackAttachPolling();
      if (clientRef.current) {
        try {
          clientRef.current.disconnect();
        } catch {
          // ignore
        }
        clientRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverStatus?.mode, settings.forceDemoMode]);

  const placeCall = useCallback(
    async (rawNumber: string, displayNameOverride?: string, callerIdOverrideForCall?: string) => {
      const normalized = normalizeE164(
        rawNumber,
        settingsRef.current.defaultCountryCode || serverStatus?.defaultCountryCode || '+1'
      );
      if (!normalized) return;
      if (activeCallRef.current && activeCallRef.current.phase !== 'ended') return;

      // Unlock AudioContext inside user gesture (critical for iPhone 12 Safari recording!)
      audioCtxRef.current = DualStreamCallRecorder.warmAudioContext(audioCtxRef.current);

      const matched = findContactByNumber(contactsRef.current, normalized);
      const remoteName = displayNameOverride || matched?.name;
      const remoteEmail = matched?.email;
      const callerId =
        callerIdOverrideForCall ||
        settingsRef.current.callerIdOverride ||
        activeCallerId ||
        serverStatus?.callerId ||
        '+15550100199';

      loggedCallRef.current = false;
      savedRecordingResultRef.current = null;

      // Demo simulation mode
      if (connectionStatus !== 'ready' || !clientRef.current) {
        const startTs = Date.now();
        setActiveCall({
          phase: 'ringing_out',
          direction: 'outbound',
          remoteNumber: normalized,
          remoteName,
          remoteEmail,
          callerId,
          startedAt: startTs,
          durationSec: 0,
          muted: false,
          held: false,
          isRecording: false,
          isDemo: true,
          aiState: 'idle',
          dtmfHistory: '',
          callId: `demo-${startTs}`,
        });
        startRingtone('outbound');

        const connectTimer = window.setTimeout(() => {
          stopRingtone();
          setActiveCall((prev) =>
            prev && prev.phase === 'ringing_out'
              ? { ...prev, phase: 'active', connectedAt: Date.now() }
              : prev
          );
          if (settingsRef.current.autoRecordCalls) {
            void startSilentRecording(true);
          }
        }, 2200);
        demoTimersRef.current.push(connectTimer);
        return;
      }

      // Real Telnyx WebRTC outbound call
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          void refreshAudioDevices();
        }
      } catch {
        setActiveCall({
          phase: 'ended',
          direction: 'outbound',
          remoteNumber: normalized,
          remoteName,
          remoteEmail,
          callerId,
          startedAt: Date.now(),
          durationSec: 0,
          muted: false,
          held: false,
          isRecording: false,
          isDemo: false,
          dtmfHistory: '',
          errorMessage: 'Microphone permission denied. Please allow mic access to call.',
        });
        window.setTimeout(() => setActiveCall(null), 2600);
        return;
      }

      // 3-Way Live AI Demo Bridge mode (uses Telnyx Call Control Conference so you can bring in the product demo line, listen muted, then drop AI & close!)
      const bridgeCfg = demoBridgeConfigRef.current;
      if (bridgeCfg.enabled && bridgeCfg.number && serverStatus?.demoBridgeReady) {
        const startTs = Date.now();
        expectingBridgeAgentRef.current = true;
        setActiveCall({
          phase: 'dialing',
          direction: 'outbound',
          remoteNumber: normalized,
          remoteName,
          remoteEmail,
          callerId,
          startedAt: startTs,
          durationSec: 0,
          muted: false,
          held: false,
          isRecording: false,
          isDemo: false,
          aiState: 'idle',
          dtmfHistory: '',
        });

        try {
          const session = await api.startDemoBridgeCall({
            toNumber: normalized,
            callerId,
            demoNumber: bridgeCfg.number,
            demoName: bridgeCfg.name,
          });
          bridgeSessionIdRef.current = session.id;
          setActiveCall((prev) =>
            prev ? { ...prev, bridgeSessionId: session.id, aiState: session.aiState } : prev
          );

          stopBridgePolling();
          bridgePollRef.current = window.setInterval(async () => {
            const sid = bridgeSessionIdRef.current;
            if (!sid) {
              stopBridgePolling();
              return;
            }
            try {
              const s = await api.getDemoBridgeSession(sid);
              if (s.status === 'dialing_dentist') {
                setActiveCall((prev) =>
                  prev && prev.phase === 'dialing' ? { ...prev, phase: 'ringing_out' } : prev
                );
              } else if (s.status === 'live') {
                const alreadyLive = Boolean(activeCallRef.current?.connectedAt);
                setActiveCall((prev) =>
                  prev
                    ? {
                        ...prev,
                        phase: 'active',
                        connectedAt: prev.connectedAt || Date.now(),
                        aiState: s.aiState,
                        muted: s.agentMuted,
                      }
                    : prev
                );
                if (!alreadyLive && settingsRef.current.autoRecordCalls) {
                  void startSilentRecording(false);
                }
              } else if (s.status === 'ended' || s.status === 'error') {
                stopBridgePolling();
                const curr = activeCallRef.current;
                if (curr && curr.phase !== 'ended') {
                  void finalizeAndLogCall(
                    { ...curr, errorMessage: s.error },
                    s.status === 'error' ? 'failed' : undefined
                  );
                }
              }
            } catch {
              // Ignore transient network hiccup during poll
            }
          }, 1200);
          return;
        } catch (err) {
          expectingBridgeAgentRef.current = false;
          bridgeSessionIdRef.current = null;
          setActiveCall({
            phase: 'ended',
            direction: 'outbound',
            remoteNumber: normalized,
            remoteName,
            remoteEmail,
            callerId,
            startedAt: startTs,
            durationSec: 0,
            muted: false,
            held: false,
            isRecording: false,
            isDemo: false,
            dtmfHistory: '',
            errorMessage: err instanceof Error ? err.message : 'Failed to start Demo Bridge call.',
          });
          window.setTimeout(() => setActiveCall(null), 3200);
          return;
        }
      }

      const startTs = Date.now();
      setActiveCall({
        phase: 'dialing',
        direction: 'outbound',
        remoteNumber: normalized,
        remoteName,
        remoteEmail,
        callerId,
        startedAt: startTs,
        durationSec: 0,
        muted: false,
        held: false,
        isRecording: false,
        isDemo: false,
        dtmfHistory: '',
      });

      try {
        const call = clientRef.current.newCall({
          destinationNumber: normalized,
          callerName:
            settingsRef.current.callerNameOverride || serverStatus?.callerName || 'PulseDial',
          callerNumber: callerId,
          audio: true,
          video: false,
        }) as unknown as TelnyxCallLike;
        currentCallRef.current = call;

        if (settingsRef.current.speakerDeviceId && call.setAudioOutDevice) {
          call.setAudioOutDevice(settingsRef.current.speakerDeviceId).catch(() => {});
        }
        if (settingsRef.current.micDeviceId && call.setAudioInDevice) {
          call.setAudioInDevice(settingsRef.current.micDeviceId).catch(() => {});
        }
      } catch (err) {
        const curr = activeCallRef.current;
        if (curr) {
          await finalizeAndLogCall(
            {
              ...curr,
              errorMessage: err instanceof Error ? err.message : 'Failed to place call',
            },
            'failed',
            2200
          );
        }
      }
    },
    [
      activeCallerId,
      connectionStatus,
      finalizeAndLogCall,
      refreshAudioDevices,
      serverStatus?.callerId,
      serverStatus?.callerName,
      serverStatus?.defaultCountryCode,
      startSilentRecording,
    ]
  );

  const simulateIncomingCall = useCallback(
    (sampleNumber?: string, sampleName?: string) => {
      if (activeCallRef.current && activeCallRef.current.phase !== 'ended') return;
      const firstContact = contactsRef.current[0];
      const remoteNumber = sampleNumber || firstContact?.phone || '+14155550142';
      const remoteName = sampleName || firstContact?.name || 'Maya Patel';
      loggedCallRef.current = false;
      savedRecordingResultRef.current = null;
      startRingtone('inbound');

      setActiveCall({
        phase: 'ringing_in',
        direction: 'inbound' as CallDirection,
        remoteNumber,
        remoteName,
        callerId: activeCallerId || serverStatus?.callerId || '+15550100199',
        startedAt: Date.now(),
        durationSec: 0,
        muted: false,
        held: false,
        isRecording: false,
        isDemo: true,
        dtmfHistory: '',
        callId: `demo-in-${Date.now()}`,
      });
    },
    [activeCallerId, serverStatus?.callerId]
  );

  const answerCall = useCallback(() => {
    const curr = activeCallRef.current;
    if (!curr || curr.phase !== 'ringing_in') return;

    // Unlock AudioContext inside user gesture (critical for iPhone 12 Safari recording!)
    audioCtxRef.current = DualStreamCallRecorder.warmAudioContext(audioCtxRef.current);

    stopRingtone();
    if (curr.isDemo || !currentCallRef.current) {
      setActiveCall((prev) =>
        prev ? { ...prev, phase: 'active', connectedAt: Date.now() } : prev
      );
      if (settingsRef.current.autoRecordCalls) {
        void startSilentRecording(true);
      }
      return;
    }
    try {
      currentCallRef.current.answer();
    } catch (err) {
      console.error('Failed to answer call:', err);
    }
  }, [startSilentRecording]);

  const hangupCall = useCallback(() => {
    const curr = activeCallRef.current;
    if (!curr) return;
    const statusOverride: CallStatus | undefined =
      curr.phase === 'ringing_in' ? 'declined' : undefined;

    if (!curr.isDemo && currentCallRef.current) {
      try {
        currentCallRef.current.hangup();
      } catch {
        // still finalize UI cleanly
      }
    }
    void finalizeAndLogCall(curr, statusOverride);
  }, [finalizeAndLogCall]);

  const toggleMute = useCallback(() => {
    const curr = activeCallRef.current;
    if (!curr) return;
    const nextMuted = !curr.muted;
    if (curr.bridgeSessionId && !curr.isDemo) {
      void api.setDemoBridgeMute(curr.bridgeSessionId, nextMuted).catch(() => {});
    }
    if (!curr.isDemo && currentCallRef.current) {
      if (currentCallRef.current.toggleAudioMute) {
        currentCallRef.current.toggleAudioMute();
      } else if (nextMuted) {
        currentCallRef.current.muteAudio?.();
      } else {
        currentCallRef.current.unmuteAudio?.();
      }
    }
    setActiveCall((prev) => (prev ? { ...prev, muted: nextMuted } : prev));
  }, []);

  const inviteAiDemo = useCallback(async () => {
    const curr = activeCallRef.current;
    if (!curr || curr.phase !== 'active') return;
    if (curr.isDemo) {
      setActiveCall((prev) => (prev ? { ...prev, aiState: 'dialing', muted: true } : prev));
      const t = window.setTimeout(() => {
        setActiveCall((prev) => (prev ? { ...prev, aiState: 'connected', muted: true } : prev));
      }, 1500);
      demoTimersRef.current.push(t);
      return;
    }
    if (!curr.bridgeSessionId) return;
    setActiveCall((prev) => (prev ? { ...prev, aiState: 'dialing', muted: true } : prev));
    try {
      const s = await api.inviteDemoAi(curr.bridgeSessionId);
      setActiveCall((prev) => (prev ? { ...prev, aiState: s.aiState, muted: s.agentMuted } : prev));
    } catch (err) {
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              aiState: 'idle',
              muted: false,
              errorMessage: err instanceof Error ? err.message : 'Could not join AI receptionist.',
            }
          : prev
      );
    }
  }, []);

  const dropAiDemo = useCallback(async () => {
    const curr = activeCallRef.current;
    if (!curr) return;
    if (curr.isDemo) {
      setActiveCall((prev) => (prev ? { ...prev, aiState: 'dropped', muted: false } : prev));
      return;
    }
    if (!curr.bridgeSessionId) return;
    try {
      const s = await api.dropDemoAi(curr.bridgeSessionId);
      setActiveCall((prev) => (prev ? { ...prev, aiState: s.aiState, muted: s.agentMuted } : prev));
    } catch {
      setActiveCall((prev) => (prev ? { ...prev, aiState: 'dropped', muted: false } : prev));
    }
  }, []);

  const toggleHold = useCallback(async () => {
    const curr = activeCallRef.current;
    if (!curr || (curr.phase !== 'active' && curr.phase !== 'held')) return;
    const nextHeld = !curr.held;
    if (!curr.isDemo && currentCallRef.current) {
      try {
        if (currentCallRef.current.toggleHold) {
          await currentCallRef.current.toggleHold();
        } else if (nextHeld) {
          await currentCallRef.current.hold?.();
        } else {
          await currentCallRef.current.unhold?.();
        }
      } catch (err) {
        console.error('Hold toggle error:', err);
        return;
      }
    }
    setActiveCall((prev) =>
      prev ? { ...prev, held: nextHeld, phase: nextHeld ? 'held' : 'active' } : prev
    );
  }, []);

  const sendDtmf = useCallback((digit: string) => {
    if (settingsRef.current.dtmfSounds) {
      playDtmfTone(digit);
    }
    const curr = activeCallRef.current;
    if (!curr) return;
    if (!curr.isDemo && currentCallRef.current?.dtmf) {
      try {
        currentCallRef.current.dtmf(digit);
      } catch {
        // ignore
      }
    }
    setActiveCall((prev) =>
      prev ? { ...prev, dtmfHistory: `${prev.dtmfHistory}${digit}`.slice(-24) } : prev
    );
  }, []);

  const setSpeakerOutput = useCallback(async (deviceId: string) => {
    const el = remoteAudioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el?.setSinkId && deviceId) {
      try {
        await el.setSinkId(deviceId);
      } catch {
        // ignore unsupported browser
      }
    }
  }, []);

  return {
    connectionStatus,
    connectionMessage,
    activeCall,
    activeCallerId,
    audioDevices,
    remoteAudioRef,
    connect,
    disconnect,
    placeCall,
    simulateIncomingCall,
    answerCall,
    hangupCall,
    toggleMute,
    toggleHold,
    toggleRecording,
    inviteAiDemo,
    dropAiDemo,
    sendDtmf,
    setSpeakerOutput,
    refreshAudioDevices,
  };
}
