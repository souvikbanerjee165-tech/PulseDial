import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  appPasscode: string;
  sessionSecret: string;
  telnyxApiKey: string;
  telnyxCredentialId: string;
  telnyxConnectionId: string;
  telnyxCallerId: string;
  telnyxCallerName: string;
  telnyxSipUsername: string;
  telnyxSipPassword: string;
  defaultCountryCode: string;
  storageMode: 'file' | 'firestore';
  dataFile: string;
  recordingsDir: string;
  firestorePrefix: string;
  gcpProjectId?: string;
}

const storageEnv = (process.env.STORAGE_MODE || '').toLowerCase().trim();
const isCloudRun = Boolean(process.env.K_SERVICE);
const storageMode: 'file' | 'firestore' =
  storageEnv === 'firestore' || (storageEnv === '' && isCloudRun && process.env.FIRESTORE_ENABLED === 'true')
    ? 'firestore'
    : 'file';

export const config: AppConfig = {
  port: Number(process.env.PORT) || 8080,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  appPasscode: (process.env.APP_PASSCODE || '').trim(),
  sessionSecret: (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex'),
  telnyxApiKey: (process.env.TELNYX_API_KEY || '').trim(),
  telnyxCredentialId: (process.env.TELNYX_CREDENTIAL_ID || '').trim(),
  telnyxConnectionId: (process.env.TELNYX_CONNECTION_ID || '').trim(),
  telnyxCallerId: (process.env.TELNYX_CALLER_ID || '').trim(),
  telnyxCallerName: (process.env.TELNYX_CALLER_NAME || 'PulseDial').trim(),
  telnyxSipUsername: (process.env.TELNYX_SIP_USERNAME || '').trim(),
  telnyxSipPassword: (process.env.TELNYX_SIP_PASSWORD || '').trim(),
  defaultCountryCode: (process.env.DEFAULT_COUNTRY_CODE || '+1').trim(),
  storageMode,
  dataFile: path.resolve(process.env.DATA_FILE || './data/store.json'),
  recordingsDir: path.resolve(process.env.RECORDINGS_DIR || './data/recordings'),
  firestorePrefix: (process.env.FIRESTORE_COLLECTION_PREFIX || 'pulsedial').trim(),
  gcpProjectId: (process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT || '').trim() || undefined,
};

export function getTelnyxMode(): 'token' | 'sip' | 'demo' {
  if (config.telnyxApiKey && config.telnyxCredentialId) return 'token';
  if (config.telnyxSipUsername && config.telnyxSipPassword) return 'sip';
  return 'demo';
}
