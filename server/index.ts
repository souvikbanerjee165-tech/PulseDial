import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, getTelnyxMode } from './config.js';
import {
  clearSessionCookie,
  createSessionToken,
  isRequestAuthenticated,
  requireAuth,
  setSessionCookie,
  verifyPasscode,
} from './auth.js';
import { createStore } from './store.js';
import { mintWebRtcCredentials, verifyTelnyxConnection } from './telnyx.js';
import {
  deleteRecordingFile,
  ensureRecordingsRoot,
  saveCallRecording,
  streamRecordingAudio,
} from './recordings.js';
import { demoConferenceManager, isDemoBridgeConfigured } from './conference.js';
import {
  analyzeCallRecording,
  generateCallScript,
  generateDailyDebrief,
  isGeminiConfigured,
  parseCallListMarkdown,
  setGeminiUsageReporter,
} from './gemini.js';
import { detectUsTimeZone } from './timezones.js';
import type {
  CallDirection,
  CallStatus,
  GeminiOperation,
  ProductId,
  TelnyxStatus,
} from './types.js';

const DEFAULT_USAGE_RATES = {
  telnyxOutboundPerMin: 0.007,
  telnyxInboundPerMin: 0.0052,
  telnyxDemoBridgePerMin: 0.027,
  telnyxNumberMonthlyUsd: 1.0,
  geminiInputPer1M: 0.75,
  geminiOutputPer1M: 3.0,
};

function parseProductId(value: unknown): ProductId {
  return value === 'baydispatch' ? 'baydispatch' : 'enamelsoft';
}

function parseOptionalProductId(value: unknown): ProductId | undefined {
  if (value === 'enamelsoft' || value === 'baydispatch') return value;
  return undefined;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrap() {
  const store = await createStore();
  setGeminiUsageReporter(async (ev) => {
    await store.recordGeminiUsage(ev);
  });
  await ensureRecordingsRoot();
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Public health check for Google Cloud Run probes
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'pulsedial',
      storage: store.mode,
      telnyxMode: getTelnyxMode(),
      timestamp: new Date().toISOString(),
    });
  });

  // Auth status & passcode login
  app.get('/api/auth/status', (req, res) => {
    res.json({
      authRequired: Boolean(config.appPasscode),
      authenticated: isRequestAuthenticated(req),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!config.appPasscode) {
      res.json({ authenticated: true, authRequired: false });
      return;
    }
    if (!verifyPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid passcode' });
      return;
    }
    const token = createSessionToken();
    setSessionCookie(res, token);
    res.json({ authenticated: true, token });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // Public webhook receiver for optional Telnyx Call Control / CDR events
  app.post('/api/telnyx/webhooks', async (req, res) => {
    try {
      const event = req.body?.data;
      const eventType = event?.event_type;
      const payload = event?.payload;

      // Route 3-way AI Demo Bridge events first
      if (typeof eventType === 'string' && payload) {
        const handled = await demoConferenceManager.handleWebhookEvent(eventType, payload);
        if (handled) {
          res.status(200).json({ received: true, bridge: true });
          return;
        }
      }

      if (eventType === 'call.hangup' && payload) {
        const direction: CallDirection = payload.direction === 'incoming' ? 'inbound' : 'outbound';
        const remoteNumber = direction === 'inbound' ? payload.from || 'Unknown' : payload.to || 'Unknown';
        const startMs = payload.start_time ? new Date(payload.start_time).getTime() : Date.now();
        const endMs = payload.end_time ? new Date(payload.end_time).getTime() : Date.now();
        const durationSec = Math.max(0, Math.round((endMs - startMs) / 1000));
        const status: CallStatus =
          durationSec > 0 ? 'completed' : direction === 'inbound' ? 'missed' : 'canceled';

        await store.createCall({
          productId: 'enamelsoft',
          callControlId: payload.call_control_id,
          telnyxCallId: payload.call_leg_id || payload.call_session_id,
          direction,
          status,
          remoteNumber,
          callerId: config.telnyxCallerId || (direction === 'inbound' ? payload.to : payload.from),
          startedAt: payload.start_time || new Date().toISOString(),
          endedAt: payload.end_time || new Date().toISOString(),
          durationSec,
          notes: payload.hangup_cause ? `Hangup: ${payload.hangup_cause}` : undefined,
        });
      }

      res.status(200).json({ received: true });
    } catch (err) {
      console.error('Webhook handling error:', err);
      res.status(200).json({ received: true });
    }
  });

  // Protected API routes
  const api = express.Router();
  api.use(requireAuth);

  // Telnyx status & token minting
  api.get('/telnyx/status', (_req, res) => {
    const status: TelnyxStatus = {
      mode: getTelnyxMode(),
      hasApiKey: Boolean(config.telnyxApiKey),
      hasCredentialId: Boolean(config.telnyxCredentialId),
      hasConnectionId: Boolean(config.telnyxConnectionId),
      hasSipCredentials: Boolean(config.telnyxSipUsername && config.telnyxSipPassword),
      demoBridgeReady: isDemoBridgeConfigured(),
      demoAiNumber: config.demoAiNumber,
      demoAiName: config.demoAiName,
      geminiConfigured: isGeminiConfigured(),
      geminiModel: config.geminiModel,
      callerId: config.telnyxCallerId,
      callerName: config.telnyxCallerName,
      defaultCountryCode: config.defaultCountryCode,
      storageMode: store.mode,
      authRequired: Boolean(config.appPasscode),
      recordingsDir: config.recordingsDir,
    };
    res.json(status);
  });

  api.post('/telnyx/token', async (req, res) => {
    try {
      const result = await mintWebRtcCredentials({
        callerId: typeof req.body?.callerId === 'string' ? req.body.callerId : undefined,
        callerName: typeof req.body?.callerName === 'string' ? req.body.callerName : undefined,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate Telnyx login token';
      res.status(502).json({ error: message });
    }
  });

  api.get('/telnyx/verify', async (_req, res) => {
    const result = await verifyTelnyxConnection();
    res.json(result);
  });

  // 3-Way Live AI Demo Bridge endpoints
  api.post('/demo-call/start', async (req, res) => {
    try {
      const toNumber = typeof req.body?.toNumber === 'string' ? req.body.toNumber.trim() : '';
      if (!toNumber) {
        res.status(400).json({ error: 'toNumber is required.' });
        return;
      }
      const session = await demoConferenceManager.startSession({
        toNumber,
        callerId: typeof req.body?.callerId === 'string' ? req.body.callerId : undefined,
        demoNumber: typeof req.body?.demoNumber === 'string' ? req.body.demoNumber : undefined,
        demoName: typeof req.body?.demoName === 'string' ? req.body.demoName : undefined,
      });
      res.status(201).json({ session });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to start AI Demo Bridge call.',
      });
    }
  });

  api.get('/demo-call/:sessionId', (req, res) => {
    const session = demoConferenceManager.getSession(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'Demo bridge session not found.' });
      return;
    }
    res.json({ session });
  });

  api.post('/demo-call/:sessionId/invite-ai', async (req, res) => {
    try {
      const session = await demoConferenceManager.inviteAi(req.params.sessionId);
      res.json({ session });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to bring AI receptionist into the call.',
      });
    }
  });

  api.post('/demo-call/:sessionId/drop-ai', async (req, res) => {
    try {
      const session = await demoConferenceManager.dropAiAndUnmute(req.params.sessionId);
      res.json({ session });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to drop AI receptionist.',
      });
    }
  });

  api.post('/demo-call/:sessionId/mute-agent', async (req, res) => {
    try {
      const muted = Boolean(req.body?.muted);
      const session = await demoConferenceManager.setAgentMuted(req.params.sessionId, muted);
      res.json({ session });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to update mute state.',
      });
    }
  });

  api.post('/demo-call/:sessionId/end', async (req, res) => {
    const session = await demoConferenceManager.endSession(req.params.sessionId);
    res.json({ ok: true, session });
  });

  // Multi-product workspace configs & playbooks (EnamelSoft + BayDispatch)
  api.get('/products', async (_req, res) => {
    const [configs, enamelPlaybook, bayPlaybook] = await Promise.all([
      store.getAllProductConfigs(),
      store.getPlaybook('enamelsoft'),
      store.getPlaybook('baydispatch'),
    ]);
    res.json({
      configs,
      playbooks: {
        enamelsoft: enamelPlaybook,
        baydispatch: bayPlaybook,
      },
      geminiConfigured: isGeminiConfigured(),
      geminiModel: config.geminiModel,
    });
  });

  api.put('/products/:productId', async (req, res) => {
    const productId = parseOptionalProductId(req.params.productId);
    if (!productId) {
      res.status(400).json({ error: 'Invalid productId. Use enamelsoft or baydispatch.' });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (Array.isArray(req.body?.rotationNumbers)) patch.rotationNumbers = req.body.rotationNumbers;
    if (
      req.body?.rotationMode === 'manual' ||
      req.body?.rotationMode === 'round_robin' ||
      req.body?.rotationMode === 'timezone_match'
    ) {
      patch.rotationMode = req.body.rotationMode;
    }
    if (typeof req.body?.activeCallerId === 'string') patch.activeCallerId = req.body.activeCallerId.trim();
    if (typeof req.body?.lastRotatedIndex === 'number' && Number.isFinite(req.body.lastRotatedIndex)) {
      patch.lastRotatedIndex = Math.max(0, Math.floor(req.body.lastRotatedIndex));
    }
    if (typeof req.body?.demoBridgeEnabled === 'boolean') patch.demoBridgeEnabled = req.body.demoBridgeEnabled;
    if (typeof req.body?.demoAiNumber === 'string') patch.demoAiNumber = req.body.demoAiNumber.trim();
    if (typeof req.body?.demoAiName === 'string') patch.demoAiName = req.body.demoAiName.trim();

    const updated = await store.saveProductConfig(productId, patch);
    res.json({ config: updated });
  });

  // Contacts CRUD (isolated per product; ?productId=enamelsoft|baydispatch|all)
  api.get('/contacts', async (req, res) => {
    const pid = parseOptionalProductId(req.query.productId);
    const contacts = await store.listContacts(pid || 'all');
    res.json({ contacts });
  });

  api.post('/contacts', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    if (!name || !phone) {
      res.status(400).json({ error: 'Name and phone number are required.' });
      return;
    }
    const productId = parseProductId(req.body?.productId);
    const city = typeof req.body?.city === 'string' ? req.body.city.trim() || undefined : undefined;
    const rawTz = req.body?.timeZone;
    const timeZone =
      rawTz === 'ET' || rawTz === 'CT' || rawTz === 'PT'
        ? rawTz
        : detectUsTimeZone({ phone, city });

    const contact = await store.createContact({
      productId,
      name,
      phone,
      company: typeof req.body?.company === 'string' ? req.body.company.trim() || undefined : undefined,
      email: typeof req.body?.email === 'string' ? req.body.email.trim() || undefined : undefined,
      city,
      timeZone,
      tags: Array.isArray(req.body?.tags)
        ? req.body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
        : [],
      notes: typeof req.body?.notes === 'string' ? req.body.notes.trim() || undefined : undefined,
      favorite: Boolean(req.body?.favorite),
    });
    res.status(201).json({ contact });
  });

  api.post('/contacts/import', async (req, res) => {
    const items = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
    if (items.length === 0) {
      res.status(400).json({ error: 'Provide a non-empty contacts array.' });
      return;
    }
    const defaultProductId = parseProductId(req.body?.productId);
    const added = await store.importContacts(items.slice(0, 500), defaultProductId);
    res.status(201).json({ imported: added.length, contacts: added });
  });

  api.patch('/contacts/:id', async (req, res) => {
    const { id } = req.params;
    const patch: Record<string, unknown> = {};
    if (parseOptionalProductId(req.body?.productId)) patch.productId = parseProductId(req.body?.productId);
    if (typeof req.body?.name === 'string') patch.name = req.body.name.trim();
    if (typeof req.body?.phone === 'string') patch.phone = req.body.phone.trim();
    if (typeof req.body?.company === 'string') patch.company = req.body.company.trim() || undefined;
    if (typeof req.body?.email === 'string') patch.email = req.body.email.trim() || undefined;
    if (typeof req.body?.city === 'string') patch.city = req.body.city.trim() || undefined;
    if (req.body?.timeZone === 'ET' || req.body?.timeZone === 'CT' || req.body?.timeZone === 'PT') {
      patch.timeZone = req.body.timeZone;
    }
    if (typeof req.body?.priority === 'string') patch.priority = req.body.priority;
    if (typeof req.body?.queueOrder === 'number') patch.queueOrder = req.body.queueOrder;
    if (typeof req.body?.queueBatchDate === 'string') patch.queueBatchDate = req.body.queueBatchDate.trim() || undefined;
    if (typeof req.body?.queueBatchName === 'string') patch.queueBatchName = req.body.queueBatchName.trim() || undefined;
    if (typeof req.body?.queueStatus === 'string') patch.queueStatus = req.body.queueStatus;
    if (typeof req.body?.aiContext === 'string') patch.aiContext = req.body.aiContext.trim() || undefined;
    if (typeof req.body?.notes === 'string') patch.notes = req.body.notes.trim() || undefined;
    if (Array.isArray(req.body?.tags)) {
      patch.tags = req.body.tags.map((t: unknown) => String(t).trim()).filter(Boolean);
    }
    if (typeof req.body?.favorite === 'boolean') patch.favorite = req.body.favorite;

    const contact = await store.updateContact(id, patch);
    if (!contact) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json({ contact });
  });

  api.delete('/contacts/:id', async (req, res) => {
    const deleted = await store.deleteContact(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Recent Calls CRUD (isolated per product; ?productId=enamelsoft|baydispatch|all)
  api.get('/calls', async (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const pid = parseOptionalProductId(req.query.productId);
    const calls = await store.listCalls(limit, pid || 'all');
    res.json({ calls });
  });

  api.post('/calls', async (req, res) => {
    const direction: CallDirection = req.body?.direction === 'inbound' ? 'inbound' : 'outbound';
    const validStatuses: CallStatus[] = ['completed', 'missed', 'declined', 'failed', 'canceled'];
    const status: CallStatus = validStatuses.includes(req.body?.status) ? req.body.status : 'completed';
    const remoteNumber = typeof req.body?.remoteNumber === 'string' ? req.body.remoteNumber.trim() : '';
    if (!remoteNumber) {
      res.status(400).json({ error: 'remoteNumber is required.' });
      return;
    }
    const productId = parseProductId(req.body?.productId);

    const call = await store.createCall({
      productId,
      direction,
      status,
      remoteNumber,
      remoteName: typeof req.body?.remoteName === 'string' ? req.body.remoteName.trim() || undefined : undefined,
      callerId: typeof req.body?.callerId === 'string' ? req.body.callerId.trim() || undefined : undefined,
      startedAt: typeof req.body?.startedAt === 'string' ? req.body.startedAt : new Date().toISOString(),
      endedAt: typeof req.body?.endedAt === 'string' ? req.body.endedAt : undefined,
      durationSec: Math.max(0, Math.round(Number(req.body?.durationSec) || 0)),
      disposition: typeof req.body?.disposition === 'string' ? req.body.disposition.trim() || undefined : undefined,
      notes: typeof req.body?.notes === 'string' ? req.body.notes.trim() || undefined : undefined,
      isDemo: Boolean(req.body?.isDemo),
      usedDemoBridge: Boolean(req.body?.usedDemoBridge),
      telnyxCallId: typeof req.body?.telnyxCallId === 'string' ? req.body.telnyxCallId : undefined,
    });
    res.status(201).json({ call });
  });

  api.patch('/calls/:id', async (req, res) => {
    const patch: Record<string, unknown> = {};
    if (typeof req.body?.disposition === 'string') patch.disposition = req.body.disposition.trim() || undefined;
    if (typeof req.body?.notes === 'string') patch.notes = req.body.notes.trim() || undefined;
    if (typeof req.body?.remoteName === 'string') patch.remoteName = req.body.remoteName.trim() || undefined;

    const call = await store.updateCall(req.params.id, patch);
    if (!call) {
      res.status(404).json({ error: 'Call record not found.' });
      return;
    }
    res.json({ call });
  });

  api.delete('/calls/:id', async (req, res) => {
    const existing = await store.getCall(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Call record not found.' });
      return;
    }
    if (existing.recording?.relativePath) {
      await deleteRecordingFile(existing.recording.relativePath);
    }
    await store.deleteCall(req.params.id);
    res.json({ ok: true });
  });

  api.delete('/calls', async (req, res) => {
    const pid = parseOptionalProductId(req.query.productId);
    const allCalls = await store.listCalls(2000, pid || 'all');
    for (const c of allCalls) {
      if (c.recording?.relativePath) {
        await deleteRecordingFile(c.recording.relativePath);
      }
    }
    await store.clearCalls(pid);
    res.json({ ok: true });
  });

  // Upload call recording organized as data/recordings/YYYY-MM-DD/<phone>/<file>
  api.post(
    '/calls/:id/recording',
    express.raw({ type: ['audio/*', 'video/webm', 'video/mp4', 'application/octet-stream'], limit: '100mb' }),
    async (req, res) => {
      try {
        const call = await store.getCall(req.params.id);
        if (!call) {
          res.status(404).json({ error: 'Call record not found.' });
          return;
        }
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (buffer.byteLength === 0) {
          res.status(400).json({ error: 'Recording audio payload is empty.' });
          return;
        }

        const mimeType =
          (typeof req.query.mimeType === 'string' && req.query.mimeType) ||
          (typeof req.headers['content-type'] === 'string' && req.headers['content-type']) ||
          'audio/webm';
        const durationSec = Number(req.query.durationSec || call.durationSec || 0);
        const bitrateBps = req.query.bitrateBps ? Number(req.query.bitrateBps) : undefined;
        const codecLabel = typeof req.query.codecLabel === 'string' ? req.query.codecLabel : undefined;

        const recording = await saveCallRecording({
          call,
          buffer,
          mimeType,
          durationSec,
          bitrateBps,
          codecLabel,
        });

        const updated = await store.updateCall(call.id, { recording });
        res.status(201).json({ call: updated, recording });
      } catch (err) {
        console.error('Failed to save recording:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to save recording',
        });
      }
    }
  );

  // List all recordings organized by Date -> Phone Number (optional ?productId=)
  api.get('/recordings', async (req, res) => {
    const pid = parseOptionalProductId(req.query.productId);
    const calls = await store.listCalls(500, pid || 'all');
    const withRec = calls.filter((c) => Boolean(c.recording));
    const grouped: Record<string, Record<string, typeof withRec>> = {};
    let totalBytes = 0;

    for (const c of withRec) {
      const rec = c.recording!;
      totalBytes += rec.sizeBytes || 0;
      if (!grouped[rec.dateFolder]) grouped[rec.dateFolder] = {};
      if (!grouped[rec.dateFolder][rec.phoneFolder]) grouped[rec.dateFolder][rec.phoneFolder] = [];
      grouped[rec.dateFolder][rec.phoneFolder].push(c);
    }

    res.json({
      count: withRec.length,
      totalBytes,
      recordingsDir: config.recordingsDir,
      grouped,
    });
  });

  // Stream recording with HTTP 206 byte-range support (required for iPhone Safari)
  api.get('/recordings/:callId/audio', async (req, res) => {
    const call = await store.getCall(req.params.callId);
    if (!call?.recording) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    streamRecordingAudio(req, res, call.recording, false);
  });

  api.get('/recordings/:callId/download', async (req, res) => {
    const call = await store.getCall(req.params.callId);
    if (!call?.recording) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    streamRecordingAudio(req, res, call.recording, true);
  });

  api.delete('/recordings/:callId', async (req, res) => {
    const call = await store.getCall(req.params.callId);
    if (!call?.recording) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    await deleteRecordingFile(call.recording.relativePath);
    const updated = await store.updateCall(call.id, { recording: undefined });
    res.json({ ok: true, call: updated });
  });

  // Sales Playbook (per product: enamelsoft | baydispatch)
  api.get('/playbook', async (req, res) => {
    const productId = parseProductId(req.query.productId);
    const playbook = await store.getPlaybook(productId);
    res.json({ playbook, productId, geminiConfigured: isGeminiConfigured(), geminiModel: config.geminiModel });
  });

  api.put('/playbook', async (req, res) => {
    const productId = parseProductId(req.body?.productId || req.query.productId);
    const patch: Record<string, string> = {};
    if (typeof req.body?.productName === 'string') patch.productName = req.body.productName.trim();
    if (typeof req.body?.demoNumber === 'string') patch.demoNumber = req.body.demoNumber.trim();
    if (typeof req.body?.details === 'string') patch.details = req.body.details;
    if (typeof req.body?.learnedInsights === 'string') patch.learnedInsights = req.body.learnedInsights;
    const playbook = await store.savePlaybook(productId, patch);
    res.json({ playbook, productId });
  });

  // Centralized Muse .md call list parser — Gemini auto-routes leads to EnamelSoft or BayDispatch (or forced target)
  api.post('/ai/parse-list', async (req, res) => {
    try {
      const markdown = typeof req.body?.markdown === 'string' ? req.body.markdown.trim() : '';
      if (!markdown) {
        res.status(400).json({ error: 'Please upload or paste a Markdown (.md) call list.' });
        return;
      }
      const rawTarget = req.body?.targetProduct;
      const targetProduct: ProductId | 'auto' =
        rawTarget === 'enamelsoft' || rawTarget === 'baydispatch' ? rawTarget : 'auto';

      const today = new Date().toISOString().slice(0, 10);
      const batchDate =
        typeof req.body?.batchDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.batchDate.trim())
          ? req.body.batchDate.trim()
          : today;
      const batchName =
        typeof req.body?.batchName === 'string' && req.body.batchName.trim()
          ? req.body.batchName.trim().slice(0, 80)
          : `Muse List (${batchDate})`;

      const [enamelPlaybook, bayPlaybook] = await Promise.all([
        store.getPlaybook('enamelsoft'),
        store.getPlaybook('baydispatch'),
      ]);
      const leads = await parseCallListMarkdown({
        markdown,
        targetProduct,
        playbooks: {
          enamelsoft: enamelPlaybook,
          baydispatch: bayPlaybook,
        },
      });
      if (leads.length === 0) {
        res.status(400).json({ error: 'No contacts with phone numbers were found in that Markdown.' });
        return;
      }
      const saved = await store.upsertQueueContacts(
        leads.map((l) => ({
          ...l,
          queueBatchDate: batchDate,
          queueBatchName: batchName,
          favorite: l.priority === 'high',
        }))
      );
      const breakdown = {
        enamelsoft: saved.filter((c) => c.productId === 'enamelsoft').length,
        baydispatch: saved.filter((c) => c.productId === 'baydispatch').length,
      };
      res.status(201).json({ count: saved.length, breakdown, batchDate, batchName, contacts: saved });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to parse call list with Gemini.',
      });
    }
  });

  // End-of-day Gemini learning debrief across calls for a product (optionally saves into that product's Playbook!)
  api.post('/ai/daily-debrief', async (req, res) => {
    try {
      const productId = parseProductId(req.body?.productId);
      const dateFilter =
        typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date.trim())
          ? req.body.date.trim()
          : new Date().toISOString().slice(0, 10);
      const saveToPlaybook = Boolean(req.body?.saveToPlaybook);

      const [allCalls, contacts, playbook] = await Promise.all([
        store.listCalls(500, productId),
        store.listContacts(productId),
        store.getPlaybook(productId),
      ]);
      const dayCalls = allCalls.filter((c) => c.startedAt.slice(0, 10) === dateFilter);
      const targetCalls = dayCalls.length > 0 ? dayCalls : allCalls.slice(0, 50);

      const debrief = await generateDailyDebrief({
        productId,
        date: dayCalls.length > 0 ? dateFilter : 'all-recent',
        calls: targetCalls,
        contacts,
        playbook,
      });

      let updatedPlaybook = playbook;
      if (saveToPlaybook && debrief.playbookAdditions.trim()) {
        const block = `[${debrief.date}] ${debrief.playbookAdditions.trim()}`;
        const combined = playbook.learnedInsights
          ? `${block}\n\n${playbook.learnedInsights}`.slice(0, 6000)
          : block;
        updatedPlaybook = await store.savePlaybook(productId, { learnedInsights: combined });
      }

      res.json({ debrief, playbook: updatedPlaybook });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate daily AI debrief.',
      });
    }
  });

  // Export calls + AI reviews as Excel-friendly CSV (UTF-8 BOM), optionally scoped by productId
  api.get('/export/calls.csv', async (req, res) => {
    const pid = parseOptionalProductId(req.query.productId);
    const dateFilter =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date.trim())
        ? req.query.date.trim()
        : '';
    const [allCalls, contacts] = await Promise.all([
      store.listCalls(1000, pid || 'all'),
      store.listContacts(pid || 'all'),
    ]);
    const byKey = new Map(
      contacts.map((c) => [`${c.productId || 'enamelsoft'}::${c.phone.replace(/\D/g, '').slice(-10)}`, c])
    );
    const rows = dateFilter ? allCalls.filter((c) => c.startedAt.slice(0, 10) === dateFilter) : allCalls;

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' | ')}"`;
    const headers = [
      'Product',
      'Date',
      'Time',
      'Batch Date',
      'Batch Name',
      'Time Zone',
      'Priority',
      'Name',
      'Practice',
      'City',
      'Phone',
      'Email',
      'Caller ID Used',
      'Direction',
      'Duration (sec)',
      'Call Status',
      'Queue Status',
      'Disposition',
      'AI Score',
      'Interest Level',
      'AI Summary',
      'Positives',
      'Improve / Negatives',
      'Objections & Better Responses',
      'Next-Time Tips',
      'Suggested Follow-Up',
      'Call Notes',
      'Recording Path',
    ];

    const lines = [headers.map(esc).join(',')];
    for (const c of rows) {
      const cPid = c.productId || 'enamelsoft';
      const contact = byKey.get(`${cPid}::${c.remoteNumber.replace(/\D/g, '').slice(-10)}`);
      const dt = new Date(c.startedAt);
      const rev = c.aiReview;
      lines.push(
        [
          cPid === 'baydispatch' ? 'BayDispatch' : 'EnamelSoft',
          c.startedAt.slice(0, 10),
          dt.toISOString().slice(11, 19),
          contact?.queueBatchDate || '',
          contact?.queueBatchName || '',
          contact?.timeZone || '',
          contact?.priority || '',
          contact?.name || c.remoteName || '',
          contact?.company || '',
          contact?.city || '',
          c.remoteNumber,
          contact?.email || '',
          c.callerId || '',
          c.direction,
          c.durationSec,
          c.status,
          contact?.queueStatus || '',
          c.disposition || '',
          rev?.score ?? '',
          rev?.interestLevel || '',
          rev?.summary || '',
          (rev?.positives || []).join('; '),
          (rev?.negatives || []).join('; '),
          (rev?.objections || []).map((o) => `${o.objection} -> ${o.betterResponse}`).join('; '),
          (rev?.nextTimeTips || []).join('; '),
          rev?.suggestedFollowUp || '',
          c.notes || contact?.notes || '',
          c.recording?.relativePath || '',
        ]
          .map(esc)
          .join(',')
      );
    }

    const label = `${pid || 'all'}-${dateFilter || 'all'}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pulsedial-${label}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  // Export calls + AI reviews as structured Markdown (.md) ready to upload back into Muse!
  api.get('/export/calls.md', async (req, res) => {
    const pid = parseOptionalProductId(req.query.productId);
    const dateFilter =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date.trim())
        ? req.query.date.trim()
        : '';
    const [allCalls, contacts, playbook] = await Promise.all([
      store.listCalls(1000, pid || 'all'),
      store.listContacts(pid || 'all'),
      store.getPlaybook(pid || 'enamelsoft'),
    ]);
    const byKey = new Map(
      contacts.map((c) => [`${c.productId || 'enamelsoft'}::${c.phone.replace(/\D/g, '').slice(-10)}`, c])
    );
    const rows = dateFilter ? allCalls.filter((c) => c.startedAt.slice(0, 10) === dateFilter) : allCalls;
    const label = dateFilter || 'All Calls';
    const productLabel = pid === 'baydispatch' ? 'BayDispatch' : pid === 'enamelsoft' ? 'EnamelSoft' : 'All Products';

    const md: string[] = [
      `# PulseDial Call Summary (${productLabel}) — ${label}`,
      '',
      `- **Product:** ${pid ? playbook.productName : 'EnamelSoft + BayDispatch'}`,
      `- **Total Calls:** ${rows.length}`,
      `- **Analyzed by Gemini:** ${rows.filter((r) => Boolean(r.aiReview)).length}`,
      `- **Recorded:** ${rows.filter((r) => Boolean(r.recording)).length}`,
      `- **Generated:** ${new Date().toISOString()}`,
      '',
    ];

    if (playbook.learnedInsights) {
      md.push('## Key Learnings (Saved to Playbook)', '', playbook.learnedInsights, '');
    }

    md.push('## Call Log & Outcomes', '');
    for (const c of rows) {
      const cPid = c.productId || 'enamelsoft';
      const contact = byKey.get(`${cPid}::${c.remoteNumber.replace(/\D/g, '').slice(-10)}`);
      const title = contact?.name || c.remoteName || c.remoteNumber;
      const practice = contact?.company ? ` — ${contact.company}` : '';
      const tzLabel = contact?.timeZone ? ` · ${contact.timeZone}` : '';
      md.push(`### [${cPid === 'baydispatch' ? 'BayDispatch' : 'EnamelSoft'}] ${title}${practice}`);
      md.push(
        `- **Phone:** \`${c.remoteNumber}\`${tzLabel} | **Caller ID:** \`${c.callerId || '—'}\` | **Date:** ${c.startedAt.slice(0, 16).replace('T', ' ')} UTC | **Duration:** ${c.durationSec}s | **Direction:** ${c.direction} | **Status:** ${c.status}`
      );
      if (contact?.queueBatchName) md.push(`- **Muse Batch:** ${contact.queueBatchName} (${contact.queueBatchDate || ''})`);
      if (c.disposition || contact?.queueStatus) {
        md.push(`- **Disposition:** ${c.disposition || '—'} | **Queue Status:** ${contact?.queueStatus || '—'}`);
      }
      if (c.notes) md.push(`- **Notes:** ${c.notes}`);
      if (c.aiReview) {
        md.push(`- **Gemini Score:** ${c.aiReview.score}/10 (${c.aiReview.interestLevel.toUpperCase()})`);
        md.push(`- **Summary:** ${c.aiReview.summary}`);
        if (c.aiReview.positives.length) md.push(`- **Positives:** ${c.aiReview.positives.join('; ')}`);
        if (c.aiReview.negatives.length) md.push(`- **Improve:** ${c.aiReview.negatives.join('; ')}`);
        if (c.aiReview.nextTimeTips.length) md.push(`- **Next Time:** ${c.aiReview.nextTimeTips.join('; ')}`);
        if (c.aiReview.suggestedFollowUp) md.push(`- **Follow-Up:** ${c.aiReview.suggestedFollowUp}`);
      }
      if (c.recording?.relativePath) md.push(`- **Recording:** \`${c.recording.relativePath}\``);
      md.push('');
    }

    const fileLabel = `${pid || 'all'}-${dateFilter || 'all'}`;
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pulsedial-${fileLabel}.md"`);
    res.send(md.join('\n'));
  });

  // Generate tailored teleprompter script for a contact/number
  api.post('/ai/script', async (req, res) => {
    try {
      const contactId = typeof req.body?.contactId === 'string' ? req.body.contactId : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim() : '';
      const requestedProduct = parseOptionalProductId(req.body?.productId);

      let contact = contactId ? await store.getContact(contactId) : null;
      if (!contact && phone) {
        contact = await store.findContactByPhone(phone, requestedProduct);
      }

      const productId: ProductId = requestedProduct || contact?.productId || 'enamelsoft';
      const playbook = await store.getPlaybook(productId);
      const allCalls = await store.listCalls(200, productId);
      const pastCalls = contact
        ? allCalls.filter((c) => c.remoteNumber.replace(/\D/g, '').slice(-10) === contact!.phone.replace(/\D/g, '').slice(-10))
        : [];

      const script = await generateCallScript({
        contact: contact || {
          productId,
          name: typeof req.body?.name === 'string' ? req.body.name : undefined,
          company: typeof req.body?.company === 'string' ? req.body.company : undefined,
          phone,
          timeZone: detectUsTimeZone({ phone }),
        },
        playbook,
        pastCalls,
        customNote: customNote || undefined,
      });

      if (contact) {
        await store.updateContact(contact.id, { aiScript: script });
      }

      res.json({ script, productId, contactId: contact?.id });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate call script.',
      });
    }
  });

  // Gemini listens to saved call recording & writes positives / negatives / tips / transcript
  api.post('/calls/:id/analyze', async (req, res) => {
    try {
      const call = await store.getCall(req.params.id);
      if (!call) {
        res.status(404).json({ error: 'Call record not found.' });
        return;
      }
      if (!call.recording) {
        res.status(400).json({ error: 'This call has no recording to analyze.' });
        return;
      }
      const productId: ProductId = call.productId || 'enamelsoft';
      const contact = await store.findContactByPhone(call.remoteNumber, productId);
      const playbook = await store.getPlaybook(productId);
      const aiReview = await analyzeCallRecording({ call, contact, playbook });
      const updated = await store.updateCall(call.id, { aiReview });
      res.json({ call: updated, aiReview });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to analyze recording with Gemini.',
      });
    }
  });

  // Usage & Cost Analytics (real Gemini token counts + estimated Telnyx US voice charges)
  api.get('/usage', async (req, res) => {
    const rawRange = String(req.query.range || '30d');
    const range: 'today' | '7d' | '30d' | 'all' =
      rawRange === 'today' || rawRange === '7d' || rawRange === '30d' || rawRange === 'all'
        ? rawRange
        : '30d';
    const rawPid = String(req.query.productId || 'all');
    const productFilter: ProductId | 'all' =
      rawPid === 'enamelsoft' || rawPid === 'baydispatch' ? rawPid : 'all';
    const includeDemo = String(req.query.includeDemo || 'false') === 'true';

    let cutoffMs = 0;
    if (range === 'today') {
      cutoffMs = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`).getTime();
    } else if (range === '7d') {
      cutoffMs = Date.now() - 7 * 86_400_000;
    } else if (range === '30d') {
      cutoffMs = Date.now() - 30 * 86_400_000;
    }

    const [allCalls, allGemini] = await Promise.all([
      store.listCalls(2000, 'all'),
      store.listGeminiUsage(2000),
    ]);

    const rates = DEFAULT_USAGE_RATES;

    const telnyxByProduct = {
      enamelsoft: { totalCalls: 0, connectedCalls: 0, connectedSeconds: 0, billedMinutes: 0, estimatedCallCostUsd: 0 },
      baydispatch: { totalCalls: 0, connectedCalls: 0, connectedSeconds: 0, billedMinutes: 0, estimatedCallCostUsd: 0 },
    };

    let totalCalls = 0;
    let connectedCalls = 0;
    let connectedSeconds = 0;
    let outboundBilledMinutes = 0;
    let inboundBilledMinutes = 0;
    let demoBridgeBilledMinutes = 0;
    let estimatedCallCostUsd = 0;

    for (const c of allCalls) {
      const startedMs = new Date(c.startedAt).getTime();
      if (cutoffMs > 0 && Number.isFinite(startedMs) && startedMs < cutoffMs) continue;
      if (!includeDemo && c.isDemo) continue;
      const cPid: ProductId = c.productId === 'baydispatch' ? 'baydispatch' : 'enamelsoft';
      if (productFilter !== 'all' && cPid !== productFilter) continue;

      const sec = Math.max(0, Math.round(Number(c.durationSec) || 0));
      const billedMin = sec > 0 ? Math.ceil(sec / 60) : 0;
      const perMinRate = c.usedDemoBridge
        ? rates.telnyxDemoBridgePerMin
        : c.direction === 'inbound'
        ? rates.telnyxInboundPerMin
        : rates.telnyxOutboundPerMin;
      const callCost = billedMin * perMinRate;

      totalCalls += 1;
      telnyxByProduct[cPid].totalCalls += 1;

      if (sec > 0) {
        connectedCalls += 1;
        connectedSeconds += sec;
        telnyxByProduct[cPid].connectedCalls += 1;
        telnyxByProduct[cPid].connectedSeconds += sec;
        telnyxByProduct[cPid].billedMinutes += billedMin;
        telnyxByProduct[cPid].estimatedCallCostUsd += callCost;
        estimatedCallCostUsd += callCost;

        if (c.usedDemoBridge) {
          demoBridgeBilledMinutes += billedMin;
        } else if (c.direction === 'inbound') {
          inboundBilledMinutes += billedMin;
        } else {
          outboundBilledMinutes += billedMin;
        }
      }
    }

    const billedMinutes = outboundBilledMinutes + inboundBilledMinutes + demoBridgeBilledMinutes;
    const exactMinutes = Number((connectedSeconds / 60).toFixed(2));

    const emptyOp = () => ({ requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0 });
    const byOperation: Record<GeminiOperation, ReturnType<typeof emptyOp>> = {
      parse_list: emptyOp(),
      script: emptyOp(),
      analyze_call: emptyOp(),
      daily_debrief: emptyOp(),
    };
    const geminiByProduct: Record<ProductId | 'auto', ReturnType<typeof emptyOp>> = {
      enamelsoft: emptyOp(),
      baydispatch: emptyOp(),
      auto: emptyOp(),
    };

    let geminiRequests = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let audioRequests = 0;
    let geminiEstimatedCostUsd = 0;
    const matchedEvents: typeof allGemini = [];

    for (const ev of allGemini) {
      const createdMs = new Date(ev.createdAt).getTime();
      if (cutoffMs > 0 && Number.isFinite(createdMs) && createdMs < cutoffMs) continue;
      if (productFilter !== 'all' && ev.productId !== productFilter) continue;

      const evCost =
        (ev.inputTokens / 1_000_000) * rates.geminiInputPer1M +
        (ev.outputTokens / 1_000_000) * rates.geminiOutputPer1M;

      geminiRequests += 1;
      inputTokens += ev.inputTokens;
      outputTokens += ev.outputTokens;
      totalTokens += ev.totalTokens;
      if (ev.hasAudio) audioRequests += 1;
      geminiEstimatedCostUsd += evCost;

      const opKey: GeminiOperation = byOperation[ev.operation] ? ev.operation : 'script';
      byOperation[opKey].requests += 1;
      byOperation[opKey].inputTokens += ev.inputTokens;
      byOperation[opKey].outputTokens += ev.outputTokens;
      byOperation[opKey].totalTokens += ev.totalTokens;
      byOperation[opKey].estimatedCostUsd += evCost;

      const pKey: ProductId | 'auto' =
        ev.productId === 'enamelsoft' || ev.productId === 'baydispatch' ? ev.productId : 'auto';
      geminiByProduct[pKey].requests += 1;
      geminiByProduct[pKey].inputTokens += ev.inputTokens;
      geminiByProduct[pKey].outputTokens += ev.outputTokens;
      geminiByProduct[pKey].totalTokens += ev.totalTokens;
      geminiByProduct[pKey].estimatedCostUsd += evCost;

      if (matchedEvents.length < 40) {
        matchedEvents.push(ev);
      }
    }

    res.json({
      range,
      productId: productFilter,
      includeDemo,
      rates,
      telnyx: {
        totalCalls,
        connectedCalls,
        connectedSeconds,
        exactMinutes,
        billedMinutes,
        outboundBilledMinutes,
        inboundBilledMinutes,
        demoBridgeBilledMinutes,
        estimatedCallCostUsd: Number(estimatedCallCostUsd.toFixed(6)),
        byProduct: {
          enamelsoft: {
            ...telnyxByProduct.enamelsoft,
            estimatedCallCostUsd: Number(telnyxByProduct.enamelsoft.estimatedCallCostUsd.toFixed(6)),
          },
          baydispatch: {
            ...telnyxByProduct.baydispatch,
            estimatedCallCostUsd: Number(telnyxByProduct.baydispatch.estimatedCallCostUsd.toFixed(6)),
          },
        },
      },
      gemini: {
        totalRequests: geminiRequests,
        inputTokens,
        outputTokens,
        totalTokens,
        audioRequests,
        estimatedCostUsd: Number(geminiEstimatedCostUsd.toFixed(6)),
        byOperation,
        byProduct: geminiByProduct,
        recentEvents: matchedEvents,
      },
      combinedEstimatedCostUsd: Number((estimatedCallCostUsd + geminiEstimatedCostUsd).toFixed(6)),
    });
  });

  api.delete('/usage/gemini', async (_req, res) => {
    await store.clearGeminiUsage();
    res.json({ ok: true });
  });

  app.use('/api', api);

  // Serve built Vite frontend in production
  const distDir = path.resolve(__dirname, '..', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: '1h', index: false }));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.send('PulseDial API is running. Start Vite dev server or run npm run build.');
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `PulseDial server listening on http://0.0.0.0:${config.port} [storage=${store.mode}, telnyx=${getTelnyxMode()}, auth=${config.appPasscode ? 'enabled' : 'open'}]`
    );
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start PulseDial server:', err);
  process.exit(1);
});
