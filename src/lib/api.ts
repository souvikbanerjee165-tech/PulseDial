import type {
  CallAiReview,
  CallRecord,
  CallScript,
  Contact,
  DailyDebrief,
  DemoBridgeSession,
  SalesPlaybook,
  ServerStatus,
  VerifyResponse,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    let msg = res.statusText || 'Request failed';
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) msg = body.error;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, msg);
  }

  return res.json() as Promise<T>;
}

export const api = {
  authStatus: () => request<{ authRequired: boolean; authenticated: boolean }>('/api/auth/status'),
  login: (passcode: string) =>
    request<{ authenticated: boolean; token?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  telnyxStatus: () => request<ServerStatus>('/api/telnyx/status'),
  telnyxVerify: () => request<VerifyResponse>('/api/telnyx/verify'),
  telnyxToken: (callerId?: string, callerName?: string) =>
    request<{
      mode: 'token' | 'sip' | 'demo';
      loginToken?: string;
      login?: string;
      password?: string;
      callerId: string;
      callerName: string;
      message?: string;
    }>('/api/telnyx/token', {
      method: 'POST',
      body: JSON.stringify({ callerId, callerName }),
    }),

  listContacts: async () => (await request<{ contacts: Contact[] }>('/api/contacts')).contacts,
  createContact: async (payload: Partial<Contact> & { name: string; phone: string }) =>
    (await request<{ contact: Contact }>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    })).contact,
  updateContact: async (id: string, patch: Partial<Contact>) =>
    (await request<{ contact: Contact }>(`/api/contacts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })).contact,
  deleteContact: (id: string) =>
    request<{ ok: boolean }>(`/api/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importContacts: (contacts: Array<Partial<Contact> & { name: string; phone: string }>) =>
    request<{ imported: number; contacts: Contact[] }>('/api/contacts/import', {
      method: 'POST',
      body: JSON.stringify({ contacts }),
    }),

  listCalls: async () => (await request<{ calls: CallRecord[] }>('/api/calls')).calls,
  createCall: async (payload: Omit<CallRecord, 'id' | 'createdAt'>) =>
    (await request<{ call: CallRecord }>('/api/calls', {
      method: 'POST',
      body: JSON.stringify(payload),
    })).call,
  updateCall: async (id: string, patch: Partial<Pick<CallRecord, 'disposition' | 'notes' | 'remoteName'>>) =>
    (await request<{ call: CallRecord }>(`/api/calls/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })).call,
  deleteCall: (id: string) =>
    request<{ ok: boolean }>(`/api/calls/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearCalls: () => request<{ ok: boolean }>('/api/calls', { method: 'DELETE' }),

  uploadRecording: async (
    callId: string,
    blob: Blob,
    meta: { mimeType: string; durationSec: number; bitrateBps?: number; codecLabel?: string }
  ): Promise<{ call: CallRecord; recording: CallRecord['recording'] }> => {
    const qs = new URLSearchParams({
      mimeType: meta.mimeType,
      durationSec: String(Math.max(0, Math.round(meta.durationSec))),
      ...(meta.bitrateBps ? { bitrateBps: String(meta.bitrateBps) } : {}),
      ...(meta.codecLabel ? { codecLabel: meta.codecLabel } : {}),
    });
    const res = await fetch(`/api/calls/${encodeURIComponent(callId)}/recording?${qs.toString()}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': meta.mimeType.split(';')[0] || 'audio/webm',
      },
      body: blob,
    });
    if (!res.ok) {
      let msg = res.statusText || 'Recording upload failed';
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) msg = body.error;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return res.json() as Promise<{ call: CallRecord; recording: CallRecord['recording'] }>;
  },

  deleteRecording: (callId: string) =>
    request<{ ok: boolean; call: CallRecord }>(`/api/recordings/${encodeURIComponent(callId)}`, {
      method: 'DELETE',
    }),

  recordingAudioUrl: (callId: string) => `/api/recordings/${encodeURIComponent(callId)}/audio`,
  recordingDownloadUrl: (callId: string) => `/api/recordings/${encodeURIComponent(callId)}/download`,

  startDemoBridgeCall: async (payload: {
    toNumber: string;
    callerId?: string;
    demoNumber?: string;
    demoName?: string;
  }) =>
    (
      await request<{ session: DemoBridgeSession }>('/api/demo-call/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    ).session,

  getDemoBridgeSession: async (sessionId: string) =>
    (await request<{ session: DemoBridgeSession }>(`/api/demo-call/${encodeURIComponent(sessionId)}`)).session,

  inviteDemoAi: async (sessionId: string) =>
    (
      await request<{ session: DemoBridgeSession }>(
        `/api/demo-call/${encodeURIComponent(sessionId)}/invite-ai`,
        { method: 'POST', body: '{}' }
      )
    ).session,

  dropDemoAi: async (sessionId: string) =>
    (
      await request<{ session: DemoBridgeSession }>(
        `/api/demo-call/${encodeURIComponent(sessionId)}/drop-ai`,
        { method: 'POST', body: '{}' }
      )
    ).session,

  setDemoBridgeMute: async (sessionId: string, muted: boolean) =>
    (
      await request<{ session: DemoBridgeSession }>(
        `/api/demo-call/${encodeURIComponent(sessionId)}/mute-agent`,
        { method: 'POST', body: JSON.stringify({ muted }) }
      )
    ).session,

  endDemoBridgeSession: (sessionId: string) =>
    request<{ ok: boolean }>(`/api/demo-call/${encodeURIComponent(sessionId)}/end`, {
      method: 'POST',
      body: '{}',
    }),

  getPlaybook: () =>
    request<{ playbook: SalesPlaybook; geminiConfigured: boolean; geminiModel: string }>('/api/playbook'),

  savePlaybook: async (
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ) =>
    (
      await request<{ playbook: SalesPlaybook }>('/api/playbook', {
        method: 'PUT',
        body: JSON.stringify(patch),
      })
    ).playbook,

  parseMuseCallList: (markdown: string, batchDate?: string, batchName?: string) =>
    request<{ count: number; batchDate: string; batchName: string; contacts: Contact[] }>(
      '/api/ai/parse-list',
      {
        method: 'POST',
        body: JSON.stringify({ markdown, batchDate, batchName }),
      }
    ),

  generateDailyDebrief: (payload: { date?: string; saveToPlaybook?: boolean }) =>
    request<{ debrief: DailyDebrief; playbook: SalesPlaybook }>('/api/ai/daily-debrief', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportCallsCsvUrl: (date?: string) =>
    date ? `/api/export/calls.csv?date=${encodeURIComponent(date)}` : '/api/export/calls.csv',

  exportCallsMdUrl: (date?: string) =>
    date ? `/api/export/calls.md?date=${encodeURIComponent(date)}` : '/api/export/calls.md',

  generateScript: (payload: {
    contactId?: string;
    phone?: string;
    name?: string;
    company?: string;
    customNote?: string;
  }) =>
    request<{ script: CallScript; contactId?: string }>('/api/ai/script', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeCallRecording: (callId: string) =>
    request<{ call: CallRecord; aiReview: CallAiReview }>(
      `/api/calls/${encodeURIComponent(callId)}/analyze`,
      { method: 'POST', body: '{}' }
    ),
};
