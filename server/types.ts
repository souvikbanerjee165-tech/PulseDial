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
  rotationNumbers: RotationNumberSlot[]; // up to 5 numbers
  rotationMode: RotationMode;
  activeCallerId: string;
  lastRotatedIndex: number;
  demoBridgeEnabled: boolean;
  demoAiNumber: string;
  demoAiName: string;
  updatedAt: string;
}

export interface CallScript {
  opener: string;
  discoveryQuestions: string[];
  valuePitch: string;
  aiDemoTransition: string;
  objections: Array<{ label: string; rebuttal: string }>;
  generatedAt: string;
  source: 'gemini' | 'template';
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

export type CallDirection = 'inbound' | 'outbound';
export type CallStatus = 'completed' | 'missed' | 'declined' | 'failed' | 'canceled';

export interface CallRecordingMeta {
  fileName: string;
  relativePath: string; // YYYY-MM-DD/<phone>/<filename>
  dateFolder: string;   // YYYY-MM-DD
  phoneFolder: string;  // sanitized E.164 phone number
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

export interface ServerSettings {
  defaultCallerId: string;
  callerName: string;
  defaultCountryCode: string;
}

export interface TelnyxStatus {
  mode: 'token' | 'sip' | 'demo';
  hasApiKey: boolean;
  hasCredentialId: boolean;
  hasConnectionId: boolean;
  hasSipCredentials: boolean;
  demoBridgeReady: boolean;
  demoAiNumber: string;
  demoAiName: string;
  geminiConfigured: boolean;
  geminiModel: string;
  callerId: string;
  callerName: string;
  defaultCountryCode: string;
  storageMode: 'file' | 'firestore';
  authRequired: boolean;
  recordingsDir: string;
}
