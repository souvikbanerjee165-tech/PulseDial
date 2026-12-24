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
  callerId: string;
  callerName: string;
  defaultCountryCode: string;
  storageMode: 'file' | 'firestore';
  authRequired: boolean;
  recordingsDir: string;
}
