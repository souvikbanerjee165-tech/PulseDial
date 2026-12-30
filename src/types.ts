export type NavTab = 'dialer' | 'queue' | 'recents' | 'contacts' | 'usage' | 'settings';
export type ProductId = 'enamelsoft' | 'baydispatch';
export type UsTimeZone = 'ET' | 'CT' | 'PT';
export type RotationMode = 'manual' | 'round_robin' | 'timezone_match';

export interface RotationNumberSlot {
  phoneNumber: string;
  timeZone: UsTimeZone | 'ANY';
  label?: string;
  enabled: boolean;
}

export interface ProductConfig {
  productId: ProductId;
  displayName: string;
  accentColor: 'emerald' | 'indigo';
  rotationNumbers: RotationNumberSlot[];
  rotationMode: RotationMode;
  activeCallerId: string;
  lastRotatedIndex: number;
  demoBridgeEnabled: boolean;
  demoAiNumber: string;
  demoAiName: string;
  updatedAt: string;
}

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

export interface CallScript {
  opener: string;
  discoveryQuestions: string[];
  valuePitch: string;
  aiDemoTransition: string;
  objections: Array<{ label: string; rebuttal: string }>;
  generatedAt: string;
  source: 'gemini' | 'template';
}

export interface CallAiReview {
  score: number;
  interestLevel: 'hot' | 'warm' | 'cold' | 'unknown';
  summary: string;
  positives: string[];
  negatives: string[];
  objections: Array<{ objection: string; betterResponse: string }>;
  nextTimeTips: string[];
  suggestedFollowUp: string;
  transcript?: string;
  model: string;
  analyzedAt: string;
}

export interface DailyDebrief {
  productId?: ProductId;
  date: string;
  totalCallsAnalyzed: number;
  headline: string;
  winningPatterns: string[];
  topObjections: Array<{ objection: string; bestResponse: string; count?: number }>;
  improvements: string[];
  playbookAdditions: string;
  generatedAt: string;
}

export interface SalesPlaybook {
  productId?: ProductId;
  productName: string;
  demoNumber: string;
  details: string;
  learnedInsights?: string;
  updatedAt: string;
}

export interface Contact {
  id: string;
  productId: ProductId;
  name: string;
  phone: string;
  company?: string;
  email?: string;
  city?: string;
  timeZone?: UsTimeZone;
  priority?: 'high' | 'medium' | 'low';
  queueOrder?: number;
  queueBatchDate?: string;
  queueBatchName?: string;
  queueStatus?: 'pending' | 'called' | 'skipped' | 'interested' | 'booked';
  aiContext?: string;
  aiScript?: CallScript;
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

export type GeminiOperation = 'parse_list' | 'script' | 'analyze_call' | 'daily_debrief';

export interface GeminiUsageEvent {
  id: string;
  productId: ProductId | 'auto';
  operation: GeminiOperation;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  hasAudio?: boolean;
  createdAt: string;
}

export interface UsageRates {
  telnyxOutboundPerMin: number;
  telnyxInboundPerMin: number;
  telnyxDemoBridgePerMin: number;
  telnyxNumberMonthlyUsd: number;
  geminiInputPer1M: number;
  geminiOutputPer1M: number;
}

export interface UsageSummaryResponse {
  range: 'today' | '7d' | '30d' | 'all';
  productId: ProductId | 'all';
  includeDemo: boolean;
  rates: UsageRates;
  telnyx: {
    totalCalls: number;
    connectedCalls: number;
    connectedSeconds: number;
    exactMinutes: number;
    billedMinutes: number;
    outboundBilledMinutes: number;
    inboundBilledMinutes: number;
    demoBridgeBilledMinutes: number;
    estimatedCallCostUsd: number;
    byProduct: Record<
      ProductId,
      {
        totalCalls: number;
        connectedCalls: number;
        connectedSeconds: number;
        billedMinutes: number;
        estimatedCallCostUsd: number;
      }
    >;
  };
  gemini: {
    totalRequests: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    audioRequests: number;
    estimatedCostUsd: number;
    byOperation: Record<
      GeminiOperation,
      {
        requests: number;
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        estimatedCostUsd: number;
      }
    >;
    byProduct: Record<
      ProductId | 'auto',
      {
        requests: number;
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        estimatedCostUsd: number;
      }
    >;
    recentEvents: GeminiUsageEvent[];
  };
  combinedEstimatedCostUsd: number;
}

export interface CallRecord {
  id: string;
  productId: ProductId;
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
  usedDemoBridge?: boolean;
  recording?: CallRecordingMeta;
  aiReview?: CallAiReview;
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
  geminiConfigured?: boolean;
  geminiModel?: string;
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
