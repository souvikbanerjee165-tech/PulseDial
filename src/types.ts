export type NavTab = 'dialer' | 'recents' | 'contacts' | 'settings';

export type TelnyxMode = 'token' | 'sip' | 'demo';

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'ready'
  | 'demo'
  | 'error';

export type ActiveCallPhase =
  | 'idle'
  | 'ringing_in'
  | 'dialing'
  | 'ringing_out'
  | 'active'
  | 'held'
  | 'ended';

export interface Contact {
  id: string;
  name: string;
  phone: string;
  company?: string;
  email?: string;
  tags: string[];
  notes?: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CallDirection = 'inbound' | 'outbound';
export type CallStatus = 'completed' | 'missed' | 'declined' | 'failed' | 'canceled';

export type RecordingQuality = 'ultra_light' | 'balanced' | 'high';

export interface CallRecordingMeta {
  fileName: string;
  relativePath: string;
  dateFolder: string;
  phoneFolder: string;
  mimeType: string;
  ext: string;
  sizeBytes: number;
  durationSec: number;
  bitrateBps?: number;
  codecLabel?: string;
  recordedAt: string;
}

export interface CallRecord {
  id: string;
  callControlId?: string;
  telnyxCallId?: string;
  direction: CallDirection;
  status: CallStatus;
  remoteNumber: string;
  remoteName?: string;
  callerId?: string;
  startedAt: string;
  endedAt?: string;
  durationSec: number;
  disposition?: string;
  notes?: string;
  isDemo?: boolean;
  recording?: CallRecordingMeta;
  createdAt: string;
}

export interface ServerStatus {
  mode: TelnyxMode;
  hasApiKey: boolean;
  hasCredentialId: boolean;
  hasConnectionId: boolean;
  hasSipCredentials: boolean;
  demoBridgeReady?: boolean;
  demoAiNumber?: string;
  demoAiName?: string;
  callerId: string;
  callerName: string;
  defaultCountryCode: string;
  storageMode: 'file' | 'firestore';
  authRequired: boolean;
  recordingsDir?: string;
}

export interface VerifyResponse {
  ok: boolean;
  mode: TelnyxMode;
  numbers: Array<{ phoneNumber: string; connectionName?: string; status?: string }>;
  credentials: Array<{ id: string; name?: string; sipUsername?: string; connectionId?: string }>;
  error?: string;
}

export interface LocalClientSettings {
  callerIdOverride: string;
  callerNameOverride: string;
  defaultCountryCode: string;
  sipUsernameOverride: string;
  sipPasswordOverride: string;
  forceDemoMode: boolean;
  dtmfSounds: boolean;
  micDeviceId: string;
  speakerDeviceId: string;
  autoRecordCalls: boolean;
  recordingQuality: RecordingQuality;
  demoBridgeEnabled: boolean;
  demoAiNumber: string;
  demoAiName: string;
  theme: 'light' | 'dark';
}

export type DemoBridgeAiState = 'idle' | 'dialing' | 'connected' | 'dropped';

export interface DemoBridgeSession {
  id: string;
  conferenceId?: string;
  conferenceName: string;
  status: 'dialing_agent' | 'dialing_dentist' | 'live' | 'ended' | 'error';
  aiState: DemoBridgeAiState;
  dentistNumber: string;
  callerId: string;
  demoNumber: string;
  demoName: string;
  agentMuted: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveCallState {
  phase: ActiveCallPhase;
  direction: CallDirection;
  remoteNumber: string;
  remoteName?: string;
  remoteEmail?: string;
  callerId?: string;
  startedAt: number;
  connectedAt?: number;
  durationSec: number;
  muted: boolean;
  held: boolean;
  isRecording: boolean;
  recordingFormatLabel?: string;
  isDemo: boolean;
  bridgeSessionId?: string;
  aiState?: DemoBridgeAiState;
  dtmfHistory: string;
  callId?: string;
  errorMessage?: string;
}

export const DISPOSITION_OPTIONS = [
  'Connected',
  'Callback Scheduled',
  'Voicemail',
  'No Answer',
  'Interested',
  'Not Interested',
  'Wrong Number',
] as const;
