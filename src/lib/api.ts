import type {
  CallAiReview,
  CallRecord,
  CallScript,
  Contact,
  DailyDebrief,
  DemoBridgeSession,
  ProductConfig,
  ProductId,
  SalesPlaybook,
  ServerStatus,
  UsageSummaryResponse,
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

  listContacts: async (productId?: ProductId | 'all') =>
    (
      await request<{ contacts: Contact[] }>(
        productId ? `/api/contacts?productId=${encodeURIComponent(productId)}` : '/api/contacts'
      )
    ).contacts,
  createContact: async (payload: Partial<Contact> & { name: string; phone: string; productId?: ProductId }) =>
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
  importContacts: (
    contacts: Array<Partial<Contact> & { name: string; phone: string }>,
    productId: ProductId = 'enamelsoft'
  ) =>
    request<{ imported: number; contacts: Contact[] }>('/api/contacts/import', {
      method: 'POST',
      body: JSON.stringify({ contacts, productId }),
    }),

  listCalls: async (productId?: ProductId | 'all') =>
    (
      await request<{ calls: CallRecord[] }>(
        productId ? `/api/calls?productId=${encodeURIComponent(productId)}` : '/api/calls'
      )
    ).calls,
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
  clearCalls: (productId?: ProductId) =>
    request<{ ok: boolean }>(
      productId ? `/api/calls?productId=${encodeURIComponent(productId)}` : '/api/calls',
      { method: 'DELETE' }
    ),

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

  getProducts: () =>
    request<{
      configs: Record<ProductId, ProductConfig>;
      playbooks: Record<ProductId, SalesPlaybook>;
      geminiConfigured: boolean;
      geminiModel: string;
    }>('/api/products'),

  saveProductConfig: async (productId: ProductId, patch: Partial<ProductConfig>) =>
    (
      await request<{ config: ProductConfig }>(`/api/products/${encodeURIComponent(productId)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      })
    ).config,

  getPlaybook: (productId: ProductId = 'enamelsoft') =>
    request<{ playbook: SalesPlaybook; productId: ProductId; geminiConfigured: boolean; geminiModel: string }>(
      `/api/playbook?productId=${encodeURIComponent(productId)}`
    ),

  savePlaybook: async (
    productId: ProductId,
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ) =>
    (
      await request<{ playbook: SalesPlaybook }>('/api/playbook', {
        method: 'PUT',
        body: JSON.stringify({ productId, ...patch }),
      })
    ).playbook,

  parseMuseCallList: (
    markdown: string,
    opts?: { targetProduct?: ProductId | 'auto'; batchDate?: string; batchName?: string }
  ) =>
    request<{
      count: number;
      breakdown: { enamelsoft: number; baydispatch: number };
      batchDate: string;
      batchName: string;
      contacts: Contact[];
    }>('/api/ai/parse-list', {
      method: 'POST',
      body: JSON.stringify({
        markdown,
        targetProduct: opts?.targetProduct || 'auto',
        batchDate: opts?.batchDate,
        batchName: opts?.batchName,
      }),
    }),

  generateDailyDebrief: (payload: { productId?: ProductId; date?: string; saveToPlaybook?: boolean }) =>
    request<{ debrief: DailyDebrief; playbook: SalesPlaybook }>('/api/ai/daily-debrief', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportCallsCsvUrl: (opts?: { productId?: ProductId; date?: string }) => {
    const qs = new URLSearchParams();
    if (opts?.productId) qs.set('productId', opts.productId);
    if (opts?.date) qs.set('date', opts.date);
    const s = qs.toString();
    return s ? `/api/export/calls.csv?${s}` : '/api/export/calls.csv';
  },

  exportCallsMdUrl: (opts?: { productId?: ProductId; date?: string }) => {
    const qs = new URLSearchParams();
    if (opts?.productId) qs.set('productId', opts.productId);
    if (opts?.date) qs.set('date', opts.date);
    const s = qs.toString();
    return s ? `/api/export/calls.md?${s}` : '/api/export/calls.md';
  },

  generateScript: (payload: {
    productId?: ProductId;
    contactId?: string;
    phone?: string;
    name?: string;
    company?: string;
    customNote?: string;
  }) =>
    request<{ script: CallScript; productId?: ProductId; contactId?: string }>('/api/ai/script', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeCallRecording: (callId: string) =>
    request<{ call: CallRecord; aiReview: CallAiReview }>(
      `/api/calls/${encodeURIComponent(callId)}/analyze`,
      { method: 'POST', body: '{}' }
    ),

  getUsage: (params?: {
    range?: 'today' | '7d' | '30d' | 'all';
    productId?: ProductId | 'all';
    includeDemo?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.productId) qs.set('productId', params.productId);
    if (params?.includeDemo !== undefined) qs.set('includeDemo', String(params.includeDemo));
    const s = qs.toString();
    return request<UsageSummaryResponse>(s ? `/api/usage?${s}` : '/api/usage');
  },

  clearGeminiUsage: () =>
    request<{ ok: boolean }>('/api/usage/gemini', { method: 'DELETE' }),
};
