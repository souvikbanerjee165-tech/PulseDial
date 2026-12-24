import { config, getTelnyxMode } from './config.js';

const TELNYX_BASE = 'https://api.telnyx.com/v2';

export interface MintTokenResult {
  mode: 'token' | 'sip' | 'demo';
  loginToken?: string;
  login?: string;
  password?: string;
  callerId: string;
  callerName: string;
  expiresInSec?: number;
  message?: string;
}

async function telnyxFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!config.telnyxApiKey) {
    throw new Error('TELNYX_API_KEY is not configured on the server.');
  }
  return fetch(`${TELNYX_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.telnyxApiKey}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
}

export async function mintWebRtcCredentials(overrides?: {
  apiKey?: string;
  credentialId?: string;
  callerId?: string;
  callerName?: string;
}): Promise<MintTokenResult> {
  const apiKey = overrides?.apiKey?.trim() || config.telnyxApiKey;
  const credentialId = overrides?.credentialId?.trim() || config.telnyxCredentialId;
  const callerId = overrides?.callerId?.trim() || config.telnyxCallerId;
  const callerName = overrides?.callerName?.trim() || config.telnyxCallerName;

  if (apiKey && credentialId) {
    const res = await fetch(`${TELNYX_BASE}/telephony_credentials/${encodeURIComponent(credentialId)}/token`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Telnyx token error (${res.status}): ${errText || res.statusText}`);
    }

    const rawBody = await res.text();
    let token = rawBody.trim();
    if (token.startsWith('{')) {
      try {
        const parsed = JSON.parse(token) as { data?: { token?: string } | string; token?: string };
        if (typeof parsed.data === 'string') token = parsed.data;
        else if (parsed.data?.token) token = parsed.data.token;
        else if (parsed.token) token = parsed.token;
      } catch {
        // Leave raw text as token
      }
    }

    if (!token) {
      throw new Error('Telnyx returned an empty login token.');
    }

    return {
      mode: 'token',
      loginToken: token,
      callerId,
      callerName,
      expiresInSec: 86400,
    };
  }

  const mode = getTelnyxMode();
  if (mode === 'sip') {
    return {
      mode: 'sip',
      login: config.telnyxSipUsername,
      password: config.telnyxSipPassword,
      callerId,
      callerName,
    };
  }

  return {
    mode: 'demo',
    callerId: callerId || '+15550100199',
    callerName,
    message: 'Running in Demo Mode. Add Telnyx credentials in .env or Settings to place real PSTN calls.',
  };
}

export async function listOwnedNumbers(apiKeyOverride?: string): Promise<Array<{ phoneNumber: string; connectionName?: string; status?: string }>> {
  const apiKey = apiKeyOverride?.trim() || config.telnyxApiKey;
  if (!apiKey) return [];

  const res = await fetch(`${TELNYX_BASE}/phone_numbers?page[size]=50`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Failed to fetch Telnyx phone numbers (${res.status}): ${errText || res.statusText}`);
  }

  const json = (await res.json()) as {
    data?: Array<{ phone_number?: string; connection_name?: string; status?: string }>;
  };

  return (json.data || [])
    .filter((item) => item.phone_number)
    .map((item) => ({
      phoneNumber: item.phone_number as string,
      connectionName: item.connection_name,
      status: item.status,
    }));
}

export async function listRecentCredentials(apiKeyOverride?: string): Promise<Array<{ id: string; name?: string; sipUsername?: string; connectionId?: string }>> {
  const apiKey = apiKeyOverride?.trim() || config.telnyxApiKey;
  if (!apiKey) return [];

  const res = await fetch(`${TELNYX_BASE}/telephony_credentials?page[size]=25`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Failed to fetch telephony credentials (${res.status}): ${errText || res.statusText}`);
  }

  const json = (await res.json()) as {
    data?: Array<{ id?: string; name?: string; sip_username?: string; connection_id?: string }>;
  };

  return (json.data || [])
    .filter((item) => item.id)
    .map((item) => ({
      id: item.id as string,
      name: item.name,
      sipUsername: item.sip_username,
      connectionId: item.connection_id,
    }));
}

export async function verifyTelnyxConnection(): Promise<{
  ok: boolean;
  mode: 'token' | 'sip' | 'demo';
  numbers: Array<{ phoneNumber: string; connectionName?: string; status?: string }>;
  credentials: Array<{ id: string; name?: string; sipUsername?: string; connectionId?: string }>;
  error?: string;
}> {
  const mode = getTelnyxMode();
  if (!config.telnyxApiKey) {
    return {
      ok: mode === 'sip',
      mode,
      numbers: config.telnyxCallerId ? [{ phoneNumber: config.telnyxCallerId, status: 'configured' }] : [],
      credentials: [],
      error: mode === 'demo' ? 'No Telnyx credentials configured yet.' : undefined,
    };
  }

  try {
    const [numbers, credentials] = await Promise.all([
      listOwnedNumbers(),
      listRecentCredentials(),
    ]);
    return { ok: true, mode, numbers, credentials };
  } catch (err) {
    return {
      ok: false,
      mode,
      numbers: [],
      credentials: [],
      error: err instanceof Error ? err.message : 'Unable to reach Telnyx API',
    };
  }
}

export { telnyxFetch };
