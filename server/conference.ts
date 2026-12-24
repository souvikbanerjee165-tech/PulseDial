import crypto from 'node:crypto';
import { config } from './config.js';
import { telnyxFetch } from './telnyx.js';

export type DemoLegRole = 'agent' | 'dentist' | 'ai';

export interface DemoBridgeSession {
  id: string;
  conferenceId?: string;
  conferenceName: string;
  status: 'dialing_agent' | 'dialing_dentist' | 'live' | 'ended' | 'error';
  aiState: 'idle' | 'dialing' | 'connected' | 'dropped';
  dentistNumber: string;
  callerId: string;
  demoNumber: string;
  demoName: string;
  agentCallControlId?: string;
  dentistCallControlId?: string;
  aiCallControlId?: string;
  agentMuted: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

interface ClientStatePayload {
  sessionId: string;
  role: DemoLegRole;
}

function encodeClientState(payload: ClientStatePayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function decodeClientState(raw: unknown): ClientStatePayload | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as Partial<ClientStatePayload>;
    if (parsed.sessionId && (parsed.role === 'agent' || parsed.role === 'dentist' || parsed.role === 'ai')) {
      return { sessionId: parsed.sessionId, role: parsed.role };
    }
  } catch {
    // ignore malformed state
  }
  return null;
}

async function readTelnyxError(res: Response): Promise<string> {
  const txt = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(txt) as { errors?: Array<{ detail?: string; title?: string }> };
    const first = parsed.errors?.[0];
    if (first?.detail || first?.title) return first.detail || first.title || res.statusText;
  } catch {
    // fall back to raw text
  }
  return txt || res.statusText;
}

export function isDemoBridgeConfigured(): boolean {
  return Boolean(
    config.telnyxApiKey &&
      config.telnyxCallControlAppId &&
      config.telnyxWebRtcSipUri &&
      config.demoAiNumber
  );
}

class DemoConferenceManager {
  private sessions = new Map<string, DemoBridgeSession>();

  private touch(session: DemoBridgeSession): DemoBridgeSession {
    session.updatedAt = new Date().toISOString();
    return session;
  }

  private pruneOldSessions(): void {
    const cutoff = Date.now() - 1000 * 60 * 60 * 2; // 2 hours
    for (const [id, s] of this.sessions.entries()) {
      if (new Date(s.updatedAt).getTime() < cutoff) {
        this.sessions.delete(id);
      }
    }
  }

  getSession(id: string): DemoBridgeSession | null {
    return this.sessions.get(id) || null;
  }

  getActiveSessionExpectingAgent(): DemoBridgeSession | null {
    for (const s of this.sessions.values()) {
      if (s.status === 'dialing_agent' && Date.now() - new Date(s.createdAt).getTime() < 30_000) {
        return s;
      }
    }
    return null;
  }

  async startSession(params: {
    toNumber: string;
    callerId?: string;
    demoNumber?: string;
    demoName?: string;
  }): Promise<DemoBridgeSession> {
    this.pruneOldSessions();
    if (!isDemoBridgeConfigured()) {
      throw new Error(
        'Demo Bridge requires TELNYX_API_KEY, TELNYX_CALL_CONTROL_APP_ID, TELNYX_WEBRTC_SIP_URI, and DEMO_AI_NUMBER.'
      );
    }

    const id = crypto.randomUUID().slice(0, 12);
    const ts = new Date().toISOString();
    const session: DemoBridgeSession = {
      id,
      conferenceName: `pulsedial-demo-${id}`,
      status: 'dialing_agent',
      aiState: 'idle',
      dentistNumber: params.toNumber.trim(),
      callerId: (params.callerId || config.telnyxCallerId).trim(),
      demoNumber: (params.demoNumber || config.demoAiNumber).trim(),
      demoName: (params.demoName || config.demoAiName).trim(),
      agentMuted: false,
      createdAt: ts,
      updatedAt: ts,
    };
    this.sessions.set(id, session);

    // Step 1: Call the user's PulseDial WebRTC browser leg (auto-answered silently by the app)
    const agentCallRes = await telnyxFetch('/calls', {
      method: 'POST',
      body: JSON.stringify({
        connection_id: config.telnyxCallControlAppId,
        to: config.telnyxWebRtcSipUri,
        from: session.callerId,
        client_state: encodeClientState({ sessionId: id, role: 'agent' }),
        timeout_secs: 25,
      }),
    });

    if (!agentCallRes.ok) {
      const msg = await readTelnyxError(agentCallRes);
      session.status = 'error';
      session.error = `Failed to connect your browser: ${msg}`;
      this.touch(session);
      throw new Error(session.error);
    }

    const agentJson = (await agentCallRes.json()) as { data?: { call_control_id?: string } };
    session.agentCallControlId = agentJson.data?.call_control_id;
    this.touch(session);
    return session;
  }

  async inviteAi(sessionId: string): Promise<DemoBridgeSession> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error('Demo bridge session not found.');
    if (!session.conferenceId) throw new Error('Conference is not ready yet — wait until call connects.');
    if (session.aiState === 'dialing' || session.aiState === 'connected') return session;

    session.aiState = 'dialing';
    this.touch(session);

    // Automatically mute the salesperson so the prospect hears ONLY the AI receptionist clearly
    if (session.agentCallControlId) {
      await this.setAgentMuted(sessionId, true).catch((err) => {
        console.warn('Auto-mute agent warning:', err);
      });
    }

    const res = await telnyxFetch('/calls', {
      method: 'POST',
      body: JSON.stringify({
        connection_id: config.telnyxCallControlAppId,
        to: session.demoNumber,
        from: session.callerId,
        client_state: encodeClientState({ sessionId, role: 'ai' }),
        timeout_secs: 30,
      }),
    });

    if (!res.ok) {
      const msg = await readTelnyxError(res);
      session.aiState = 'idle';
      session.error = `Failed to dial AI demo line: ${msg}`;
      this.touch(session);
      await this.setAgentMuted(sessionId, false).catch(() => {});
      throw new Error(session.error);
    }

    const json = (await res.json()) as { data?: { call_control_id?: string } };
    session.aiCallControlId = json.data?.call_control_id;
    this.touch(session);
    return session;
  }

  async dropAiAndUnmute(sessionId: string): Promise<DemoBridgeSession> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error('Demo bridge session not found.');

    if (session.aiCallControlId) {
      await telnyxFetch(`/calls/${encodeURIComponent(session.aiCallControlId)}/actions/hangup`, {
        method: 'POST',
        body: JSON.stringify({}),
      }).catch(() => {});
    }

    session.aiCallControlId = undefined;
    session.aiState = 'dropped';
    this.touch(session);

    // Immediately bring the salesperson back live to close the deal!
    await this.setAgentMuted(sessionId, false).catch(() => {});
    return session;
  }

  async setAgentMuted(sessionId: string, muted: boolean): Promise<DemoBridgeSession> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error('Demo bridge session not found.');
    if (!session.conferenceId || !session.agentCallControlId) {
      session.agentMuted = muted;
      return this.touch(session);
    }

    const action = muted ? 'mute' : 'unmute';
    const res = await telnyxFetch(
      `/conferences/${encodeURIComponent(session.conferenceId)}/actions/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({ call_control_ids: [session.agentCallControlId] }),
      }
    );

    if (!res.ok) {
      const msg = await readTelnyxError(res);
      throw new Error(`Failed to ${action} agent: ${msg}`);
    }

    session.agentMuted = muted;
    return this.touch(session);
  }

  async endSession(sessionId: string): Promise<DemoBridgeSession | null> {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    const legs = [session.aiCallControlId, session.dentistCallControlId, session.agentCallControlId].filter(
      Boolean
    ) as string[];

    await Promise.all(
      legs.map((callControlId) =>
        telnyxFetch(`/calls/${encodeURIComponent(callControlId)}/actions/hangup`, {
          method: 'POST',
          body: JSON.stringify({}),
        }).catch(() => {})
      )
    );

    session.status = 'ended';
    session.aiState = session.aiState === 'connected' ? 'dropped' : session.aiState;
    return this.touch(session);
  }

  async handleWebhookEvent(eventType: string, payload: Record<string, unknown>): Promise<boolean> {
    const state = decodeClientState(payload?.client_state);
    if (!state) return false;

    const session = this.sessions.get(state.sessionId);
    if (!session) return true;

    const callControlId = typeof payload.call_control_id === 'string' ? payload.call_control_id : undefined;

    if (eventType === 'call.answered' && callControlId) {
      if (state.role === 'agent') {
        session.agentCallControlId = callControlId;
        session.status = 'dialing_dentist';
        this.touch(session);

        // Create a silent conference (beep_enabled: never) with the agent leg
        const confRes = await telnyxFetch('/conferences', {
          method: 'POST',
          body: JSON.stringify({
            call_control_id: callControlId,
            name: session.conferenceName,
            beep_enabled: 'never',
            start_conference_on_create: true,
          }),
        });

        if (!confRes.ok) {
          session.status = 'error';
          session.error = `Conference error: ${await readTelnyxError(confRes)}`;
          this.touch(session);
          return true;
        }

        const confJson = (await confRes.json()) as { data?: { id?: string } };
        session.conferenceId = confJson.data?.id;
        this.touch(session);

        // Immediately dial the dentist into the same Call Control app
        const dentistRes = await telnyxFetch('/calls', {
          method: 'POST',
          body: JSON.stringify({
            connection_id: config.telnyxCallControlAppId,
            to: session.dentistNumber,
            from: session.callerId,
            client_state: encodeClientState({ sessionId: session.id, role: 'dentist' }),
            timeout_secs: 45,
          }),
        });

        if (!dentistRes.ok) {
          session.status = 'error';
          session.error = `Failed to dial ${session.dentistNumber}: ${await readTelnyxError(dentistRes)}`;
          this.touch(session);
          await this.endSession(session.id);
          return true;
        }

        const dentistJson = (await dentistRes.json()) as { data?: { call_control_id?: string } };
        session.dentistCallControlId = dentistJson.data?.call_control_id;
        this.touch(session);
        return true;
      }

      if (state.role === 'dentist' && session.conferenceId) {
        session.dentistCallControlId = callControlId;
        await telnyxFetch(`/conferences/${encodeURIComponent(session.conferenceId)}/actions/join`, {
          method: 'POST',
          body: JSON.stringify({
            call_control_id: callControlId,
            beep_enabled: 'never',
            end_conference_on_exit: false,
          }),
        });
        session.status = 'live';
        this.touch(session);
        return true;
      }

      if (state.role === 'ai' && session.conferenceId) {
        session.aiCallControlId = callControlId;
        await telnyxFetch(`/conferences/${encodeURIComponent(session.conferenceId)}/actions/join`, {
          method: 'POST',
          body: JSON.stringify({
            call_control_id: callControlId,
            beep_enabled: 'never',
            end_conference_on_exit: false,
          }),
        });
        session.aiState = 'connected';
        this.touch(session);
        return true;
      }
    }

    if (eventType === 'call.hangup') {
      if (state.role === 'ai') {
        session.aiCallControlId = undefined;
        session.aiState = 'dropped';
        this.touch(session);
        // If AI hung up first, automatically unmute the salesperson so they seamlessly continue
        if (session.status === 'live' && session.agentMuted) {
          await this.setAgentMuted(session.id, false).catch(() => {});
        }
        return true;
      }

      if (state.role === 'dentist' || state.role === 'agent') {
        await this.endSession(session.id);
        return true;
      }
    }

    return true;
  }
}

export const demoConferenceManager = new DemoConferenceManager();
