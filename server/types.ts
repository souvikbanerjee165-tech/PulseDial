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
  name: string;
  phone: string;
  company?: string;
  email?: string;
  city?: string;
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
