import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Firestore, FieldValue } from '@google-cloud/firestore';
import { config } from './config.js';
import { detectUsTimeZone } from './timezones.js';
import type {
  CallRecord,
  Contact,
  GeminiUsageEvent,
  ProductConfig,
  ProductId,
  SalesPlaybook,
} from './types.js';

export interface DataStore {
  mode: 'file' | 'firestore';
  init(): Promise<void>;
  getPlaybook(productId?: ProductId): Promise<SalesPlaybook>;
  savePlaybook(
    productId: ProductId,
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ): Promise<SalesPlaybook>;
  getAllProductConfigs(): Promise<Record<ProductId, ProductConfig>>;
  saveProductConfig(productId: ProductId, patch: Partial<ProductConfig>): Promise<ProductConfig>;
  listContacts(productId?: ProductId | 'all'): Promise<Contact[]>;
  getContact(id: string): Promise<Contact | null>;
  findContactByPhone(phone: string, productId?: ProductId): Promise<Contact | null>;
  createContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>): Promise<Contact>;
  updateContact(id: string, patch: Partial<Omit<Contact, 'id' | 'createdAt'>>): Promise<Contact | null>;
  deleteContact(id: string): Promise<boolean>;
  importContacts(
    items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>,
    defaultProductId?: ProductId
  ): Promise<Contact[]>;
  upsertQueueContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]>;
  listCalls(limit?: number, productId?: ProductId | 'all'): Promise<CallRecord[]>;
  getCall(id: string): Promise<CallRecord | null>;
  createCall(input: Omit<CallRecord, 'id' | 'createdAt'>): Promise<CallRecord>;
  updateCall(id: string, patch: Partial<Omit<CallRecord, 'id' | 'createdAt'>>): Promise<CallRecord | null>;
  deleteCall(id: string): Promise<boolean>;
  clearCalls(productId?: ProductId): Promise<void>;
  recordGeminiUsage(input: Omit<GeminiUsageEvent, 'id' | 'createdAt'>): Promise<GeminiUsageEvent>;
  listGeminiUsage(limit?: number): Promise<GeminiUsageEvent[]>;
  clearGeminiUsage(): Promise<void>;
}

interface FileSchema {
  contacts: Contact[];
  calls: CallRecord[];
  geminiUsage?: GeminiUsageEvent[];
  playbook?: SalesPlaybook;
  playbooks?: Partial<Record<ProductId, SalesPlaybook>>;
  productConfigs?: Partial<Record<ProductId, ProductConfig>>;
}

function normProduct(value?: string | null): ProductId {
  return value === 'baydispatch' ? 'baydispatch' : 'enamelsoft';
}

function defaultPlaybook(productId: ProductId): SalesPlaybook {
  if (productId === 'baydispatch') {
    return {
      productId: 'baydispatch',
      productName: 'BayDispatch',
      demoNumber: '',
      details: [
        'Product: BayDispatch — AI-powered dispatch, call intake, and scheduling assistant for service, towing, HVAC, plumbing, home-service, and logistics operators.',
        'Core Pain Solved: Dispatchers miss urgent jobs while coordinating crews or handling peak call spikes — every unanswered ring goes straight to the next competitor on Google.',
        'Key Benefits: Answers calls 24/7 in a natural voice, captures job details/location/urgency, triages emergencies, dispatches or books slots automatically, and keeps teams moving.',
        'Tone: Direct, practical, operator-to-operator, zero buzzwords. Respect their time and keep openers under 20 seconds.',
        'Common Objections: Already have a dispatcher (we cover overflow, nights, weekends & peak spikes), Too expensive (1-2 saved urgent jobs cover the monthly fee), Send info (offer concise follow-up email), Busy right now (book a quick 2-minute callback).',
      ].join('\n'),
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    productId: 'enamelsoft',
    productName: 'EnamelSoft Dental AI Receptionist',
    demoNumber: config.demoAiNumber || '+13343780005',
    details: [
      'Product: EnamelSoft — 24/7 AI Dental Receptionist that answers every incoming patient call in under 1 second in a natural human voice.',
      'Core Pain Solved: Dental practices miss 20-35% of calls during check-ins, lunch breaks, and after hours — each missed new patient costs hundreds to thousands in lifetime value.',
      'Key Benefits: Never misses a call, answers insurance/hours/services FAQs, handles emergencies, books/reschedules appointments, and frees up the front desk.',
      'Best Demo Move: Offer to bring the live AI receptionist directly onto the call for 60 seconds (tap Bring in AI Receptionist) so the dentist can test it like a real patient while you listen muted.',
      'Tone: Friendly, brief, founder-to-doctor, never pushy or overly scripted. Keep opener under 20 seconds.',
      'Common Objections: Already have front desk staff (we handle overflow/after-hours/lunch), Too expensive (1 saved new patient pays for it), Send me info (email clickable tel: demo link), Busy right now (book 2-min callback).',
    ].join('\n'),
    updatedAt: new Date().toISOString(),
  };
}

function defaultProductConfig(productId: ProductId): ProductConfig {
  const ts = new Date().toISOString();
  if (productId === 'baydispatch') {
    return {
      productId: 'baydispatch',
      displayName: 'BayDispatch',
      accentColor: 'indigo',
      rotationNumbers: [],
      rotationMode: 'manual',
      activeCallerId: config.telnyxCallerId || '',
      lastRotatedIndex: 0,
      demoBridgeEnabled: false,
      demoAiNumber: '',
      demoAiName: 'BayDispatch AI Demo',
      updatedAt: ts,
    };
  }

  return {
    productId: 'enamelsoft',
    displayName: 'EnamelSoft',
    accentColor: 'emerald',
    rotationNumbers: config.telnyxCallerId
      ? [{ phoneNumber: config.telnyxCallerId, timeZone: detectUsTimeZone({ phone: config.telnyxCallerId }) || 'ET', label: 'Primary', enabled: true }]
      : [],
    rotationMode: 'manual',
    activeCallerId: config.telnyxCallerId || '',
    lastRotatedIndex: 0,
    demoBridgeEnabled: true,
    demoAiNumber: config.demoAiNumber || '+13343780005',
    demoAiName: config.demoAiName || 'EnamelSoft AI Receptionist',
    updatedAt: ts,
  };
}

function sanitizeRotationNumbers(raw: ProductConfig['rotationNumbers'] | undefined): ProductConfig['rotationNumbers'] {
  if (!Array.isArray(raw)) return [];
  const validZones = new Set(['ET', 'CT', 'PT', 'ANY']);
  return raw
    .filter((slot) => slot && typeof slot.phoneNumber === 'string' && slot.phoneNumber.trim())
    .slice(0, 5)
    .map((slot) => ({
      phoneNumber: slot.phoneNumber.trim(),
      timeZone: (validZones.has(slot.timeZone) ? slot.timeZone : 'ANY') as ProductConfig['rotationNumbers'][number]['timeZone'],
      label: typeof slot.label === 'string' ? slot.label.trim().slice(0, 32) || undefined : undefined,
      enabled: slot.enabled !== false,
    }));
}

function nowIso(): string {
  return new Date().toISOString();
}

function createId(): string {
  return crypto.randomUUID();
}

function normalizePhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.slice(-10) || phone.trim();
}

function buildSeedData(): FileSchema {
  const now = Date.now();
  const min = 60_000;
  const hour = 60 * min;

  return {
    contacts: [
      {
        id: 'seed-contact-1',
        productId: 'enamelsoft',
        name: 'Maya Patel',
        phone: '+14155550142',
        company: 'Northstar Dental',
        email: 'maya@northstardental.example',
        city: 'San Francisco, CA',
        timeZone: 'PT',
        tags: ['Hot Lead', 'Dental'],
        notes: 'Requested a callback after Thursday demo.',
        favorite: true,
        createdAt: new Date(now - 72 * hour).toISOString(),
        updatedAt: new Date(now - 4 * hour).toISOString(),
      },
      {
        id: 'seed-contact-2',
        productId: 'baydispatch',
        name: 'David Morales',
        phone: '+13125550188',
        company: 'Harbor Logistics',
        email: 'dmorales@harborlogistics.example',
        city: 'Chicago, IL',
        timeZone: 'CT',
        tags: ['Follow Up', 'Dispatch'],
        notes: 'Best reached between 10am and 2pm CT.',
        favorite: true,
        createdAt: new Date(now - 48 * hour).toISOString(),
        updatedAt: new Date(now - 12 * hour).toISOString(),
      },
      {
        id: 'seed-contact-3',
        productId: 'enamelsoft',
        name: 'Rachel Kim',
        phone: '+16465550195',
        company: 'Brightleaf Dental',
        email: 'rachel@brightleaf.example',
        city: 'New York, NY',
        timeZone: 'ET',
        tags: ['New Lead'],
        notes: 'Inbound website inquiry for multi-location plan.',
        favorite: false,
        createdAt: new Date(now - 24 * hour).toISOString(),
        updatedAt: new Date(now - 24 * hour).toISOString(),
      },
    ],
    calls: [
      {
        id: 'seed-call-1',
        productId: 'enamelsoft',
        direction: 'outbound',
        status: 'completed',
        remoteNumber: '+14155550142',
        remoteName: 'Maya Patel',
        callerId: config.telnyxCallerId || '+15550100199',
        startedAt: new Date(now - 2 * hour).toISOString(),
        endedAt: new Date(now - 2 * hour + 184_000).toISOString(),
        durationSec: 184,
        disposition: 'Callback Scheduled',
        notes: 'Interested in Q1 rollout. Send pricing sheet.',
        isDemo: true,
        createdAt: new Date(now - 2 * hour).toISOString(),
      },
      {
        id: 'seed-call-2',
        productId: 'enamelsoft',
        direction: 'inbound',
        status: 'missed',
        remoteNumber: '+16465550195',
        remoteName: 'Rachel Kim',
        callerId: config.telnyxCallerId || '+15550100199',
        startedAt: new Date(now - 5 * hour).toISOString(),
        endedAt: new Date(now - 5 * hour).toISOString(),
        durationSec: 0,
        isDemo: true,
        createdAt: new Date(now - 5 * hour).toISOString(),
      },
      {
        id: 'seed-call-3',
        productId: 'baydispatch',
        direction: 'outbound',
        status: 'completed',
        remoteNumber: '+13125550188',
        remoteName: 'David Morales',
        callerId: config.telnyxCallerId || '+15550100199',
        startedAt: new Date(now - 26 * hour).toISOString(),
        endedAt: new Date(now - 26 * hour + 92_000).toISOString(),
        durationSec: 92,
        disposition: 'Voicemail',
        notes: 'Left short voicemail referencing fleet dispatch quote.',
        isDemo: true,
        createdAt: new Date(now - 26 * hour).toISOString(),
      },
    ],
    playbooks: {
      enamelsoft: defaultPlaybook('enamelsoft'),
      baydispatch: defaultPlaybook('baydispatch'),
    },
    productConfigs: {
      enamelsoft: defaultProductConfig('enamelsoft'),
      baydispatch: defaultProductConfig('baydispatch'),
    },
  };
}

class LocalFileStore implements DataStore {
  mode: 'file' = 'file';
  private filePath: string;
  private data: FileSchema = { contacts: [], calls: [] };
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async init(): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<FileSchema>;
      let mutated = false;

      const contacts: Contact[] = (Array.isArray(parsed.contacts) ? parsed.contacts : []).map((c) => {
        const next: Contact = { ...c, productId: normProduct(c.productId) };
        if (!c.productId) mutated = true;
        if (!next.timeZone) {
          const detected = detectUsTimeZone({ phone: next.phone, city: next.city });
          if (detected) {
            next.timeZone = detected;
            mutated = true;
          }
        }
        return next;
      });

      const calls: CallRecord[] = (Array.isArray(parsed.calls) ? parsed.calls : []).map((c) => {
        if (!c.productId) mutated = true;
        return { ...c, productId: normProduct(c.productId) };
      });

      const playbooks: Record<ProductId, SalesPlaybook> = {
        enamelsoft:
          parsed.playbooks?.enamelsoft ||
          (parsed.playbook ? { ...parsed.playbook, productId: 'enamelsoft' } : defaultPlaybook('enamelsoft')),
        baydispatch: parsed.playbooks?.baydispatch || defaultPlaybook('baydispatch'),
      };
      if (!parsed.playbooks?.enamelsoft || !parsed.playbooks?.baydispatch) mutated = true;

      const productConfigs: Record<ProductId, ProductConfig> = {
        enamelsoft: {
          ...defaultProductConfig('enamelsoft'),
          ...(parsed.productConfigs?.enamelsoft || {}),
          productId: 'enamelsoft',
          displayName: 'EnamelSoft',
          accentColor: 'emerald',
        },
        baydispatch: {
          ...defaultProductConfig('baydispatch'),
          ...(parsed.productConfigs?.baydispatch || {}),
          productId: 'baydispatch',
          displayName: 'BayDispatch',
          accentColor: 'indigo',
        },
      };
      if (!parsed.productConfigs?.enamelsoft || !parsed.productConfigs?.baydispatch) mutated = true;

      this.data = {
        contacts,
        calls,
        geminiUsage: Array.isArray(parsed.geminiUsage) ? parsed.geminiUsage : [],
        playbooks,
        productConfigs,
      };
      if (mutated) {
        await this.persist();
      }
    } catch {
      this.data = buildSeedData();
      await this.persist();
    }
  }

  async getPlaybook(productId: ProductId = 'enamelsoft'): Promise<SalesPlaybook> {
    const pid = normProduct(productId);
    if (!this.data.playbooks) this.data.playbooks = {};
    if (!this.data.playbooks[pid]) {
      this.data.playbooks[pid] = defaultPlaybook(pid);
      await this.persist();
    }
    return this.data.playbooks[pid]!;
  }

  async savePlaybook(
    productId: ProductId,
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ): Promise<SalesPlaybook> {
    const pid = normProduct(productId);
    const current = await this.getPlaybook(pid);
    const updated: SalesPlaybook = {
      ...current,
      ...patch,
      productId: pid,
      updatedAt: nowIso(),
    };
    if (!this.data.playbooks) this.data.playbooks = {};
    this.data.playbooks[pid] = updated;
    await this.persist();
    return updated;
  }

  async getAllProductConfigs(): Promise<Record<ProductId, ProductConfig>> {
    if (!this.data.productConfigs) this.data.productConfigs = {};
    let changed = false;
    for (const pid of ['enamelsoft', 'baydispatch'] as ProductId[]) {
      if (!this.data.productConfigs[pid]) {
        this.data.productConfigs[pid] = defaultProductConfig(pid);
        changed = true;
      }
    }
    if (changed) await this.persist();
    return {
      enamelsoft: this.data.productConfigs.enamelsoft!,
      baydispatch: this.data.productConfigs.baydispatch!,
    };
  }

  async saveProductConfig(productId: ProductId, patch: Partial<ProductConfig>): Promise<ProductConfig> {
    const pid = normProduct(productId);
    const all = await this.getAllProductConfigs();
    const current = all[pid];
    const updated: ProductConfig = {
      ...current,
      ...patch,
      productId: pid,
      displayName: current.displayName,
      accentColor: current.accentColor,
      rotationNumbers:
        patch.rotationNumbers !== undefined
          ? sanitizeRotationNumbers(patch.rotationNumbers)
          : current.rotationNumbers,
      updatedAt: nowIso(),
    };
    this.data.productConfigs![pid] = updated;
    await this.persist();
    return updated;
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeChain = this.writeChain.then(async () => {
      const tempPath = `${this.filePath}.tmp`;
      await fs.writeFile(tempPath, snapshot, 'utf8');
      await fs.rename(tempPath, this.filePath);
    });
    return this.writeChain;
  }

  async listContacts(productId: ProductId | 'all' = 'all'): Promise<Contact[]> {
    const list =
      productId === 'all'
        ? [...this.data.contacts]
        : this.data.contacts.filter((c) => normProduct(c.productId) === productId);
    return list.sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async getContact(id: string): Promise<Contact | null> {
    return this.data.contacts.find((c) => c.id === id) || null;
  }

  async findContactByPhone(phone: string, productId?: ProductId): Promise<Contact | null> {
    const key = normalizePhoneKey(phone);
    if (!key) return null;
    if (productId) {
      const exact = this.data.contacts.find(
        (c) => normProduct(c.productId) === productId && normalizePhoneKey(c.phone) === key
      );
      if (exact) return exact;
    }
    return this.data.contacts.find((c) => normalizePhoneKey(c.phone) === key) || null;
  }

  async createContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>): Promise<Contact> {
    const ts = nowIso();
    const productId = normProduct(input.productId);
    const contact: Contact = {
      ...input,
      id: createId(),
      productId,
      timeZone: input.timeZone || detectUsTimeZone({ phone: input.phone, city: input.city }),
      tags: Array.isArray(input.tags) ? input.tags : [],
      favorite: Boolean(input.favorite),
      createdAt: ts,
      updatedAt: ts,
    };
    this.data.contacts.push(contact);
    await this.persist();
    return contact;
  }

  async updateContact(id: string, patch: Partial<Omit<Contact, 'id' | 'createdAt'>>): Promise<Contact | null> {
    const idx = this.data.contacts.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const prev = this.data.contacts[idx];
    const nextPhone = patch.phone ?? prev.phone;
    const nextCity = patch.city ?? prev.city;
    const updated: Contact = {
      ...prev,
      ...patch,
      id,
      productId: patch.productId ? normProduct(patch.productId) : normProduct(prev.productId),
      timeZone: patch.timeZone ?? prev.timeZone ?? detectUsTimeZone({ phone: nextPhone, city: nextCity }),
      updatedAt: nowIso(),
    };
    this.data.contacts[idx] = updated;
    await this.persist();
    return updated;
  }

  async deleteContact(id: string): Promise<boolean> {
    const before = this.data.contacts.length;
    this.data.contacts = this.data.contacts.filter((c) => c.id !== id);
    if (this.data.contacts.length === before) return false;
    await this.persist();
    return true;
  }

  async importContacts(
    items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>,
    defaultProductId: ProductId = 'enamelsoft'
  ): Promise<Contact[]> {
    const existingKeys = new Set(
      this.data.contacts.map((c) => `${normProduct(c.productId)}::${normalizePhoneKey(c.phone)}`)
    );
    const added: Contact[] = [];
    const ts = nowIso();
    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const productId = normProduct(item.productId || defaultProductId);
      const key = `${productId}::${normalizePhoneKey(phone)}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      const contact: Contact = {
        id: createId(),
        productId,
        name,
        phone,
        company: item.company?.trim() || undefined,
        email: item.email?.trim() || undefined,
        city: item.city?.trim() || undefined,
        timeZone: item.timeZone || detectUsTimeZone({ phone, city: item.city }),
        tags: Array.isArray(item.tags) ? item.tags.filter(Boolean) : [],
        notes: item.notes?.trim() || undefined,
        favorite: Boolean(item.favorite),
        createdAt: ts,
        updatedAt: ts,
      };
      this.data.contacts.push(contact);
      added.push(contact);
    }
    if (added.length > 0) await this.persist();
    return added;
  }

  async upsertQueueContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]> {
    const ts = nowIso();
    const touched: Contact[] = [];
    const orderByProduct: Record<ProductId, number> = { enamelsoft: 1, baydispatch: 1 };

    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const productId = normProduct(item.productId);
      const key = normalizePhoneKey(phone);
      const existingIdx = this.data.contacts.findIndex(
        (c) => normProduct(c.productId) === productId && normalizePhoneKey(c.phone) === key
      );
      const timeZone = item.timeZone || detectUsTimeZone({ phone, city: item.city });
      const nextOrder = orderByProduct[productId]++;

      if (existingIdx >= 0) {
        const prev = this.data.contacts[existingIdx];
        const mergedTags = Array.from(new Set([...(prev.tags || []), ...(item.tags || [])]));
        const updated: Contact = {
          ...prev,
          productId,
          name: prev.name || name,
          company: item.company || prev.company,
          email: item.email || prev.email,
          city: item.city || prev.city,
          timeZone: timeZone || prev.timeZone,
          priority: item.priority || prev.priority || 'medium',
          queueOrder: nextOrder,
          queueBatchDate: item.queueBatchDate || prev.queueBatchDate,
          queueBatchName: item.queueBatchName || prev.queueBatchName,
          queueStatus: prev.queueStatus === 'booked' ? 'booked' : 'pending',
          aiContext: item.aiContext || prev.aiContext,
          notes: item.notes || prev.notes,
          tags: mergedTags,
          updatedAt: ts,
        };
        this.data.contacts[existingIdx] = updated;
        touched.push(updated);
      } else {
        const created: Contact = {
          id: createId(),
          productId,
          name,
          phone,
          company: item.company,
          email: item.email,
          city: item.city,
          timeZone,
          priority: item.priority || 'medium',
          queueOrder: nextOrder,
          queueBatchDate: item.queueBatchDate,
          queueBatchName: item.queueBatchName,
          queueStatus: 'pending',
          aiContext: item.aiContext,
          tags: Array.isArray(item.tags) ? item.tags.filter(Boolean) : [],
          notes: item.notes,
          favorite: Boolean(item.favorite),
          createdAt: ts,
          updatedAt: ts,
        };
        this.data.contacts.push(created);
        touched.push(created);
      }
    }

    if (touched.length > 0) await this.persist();
    return touched;
  }

  async listCalls(limit = 200, productId: ProductId | 'all' = 'all'): Promise<CallRecord[]> {
    const list =
      productId === 'all'
        ? [...this.data.calls]
        : this.data.calls.filter((c) => normProduct(c.productId) === productId);
    return list
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, limit);
  }

  async getCall(id: string): Promise<CallRecord | null> {
    return this.data.calls.find((c) => c.id === id) || null;
  }

  async createCall(input: Omit<CallRecord, 'id' | 'createdAt'>): Promise<CallRecord> {
    const record: CallRecord = {
      ...input,
      id: createId(),
      productId: normProduct(input.productId),
      createdAt: nowIso(),
    };
    this.data.calls.unshift(record);
    if (this.data.calls.length > 2000) {
      this.data.calls = this.data.calls.slice(0, 2000);
    }
    await this.persist();
    return record;
  }

  async updateCall(id: string, patch: Partial<Omit<CallRecord, 'id' | 'createdAt'>>): Promise<CallRecord | null> {
    const idx = this.data.calls.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const updated: CallRecord = {
      ...this.data.calls[idx],
      ...patch,
      id,
      productId: patch.productId ? normProduct(patch.productId) : normProduct(this.data.calls[idx].productId),
    };
    this.data.calls[idx] = updated;
    await this.persist();
    return updated;
  }

  async deleteCall(id: string): Promise<boolean> {
    const before = this.data.calls.length;
    this.data.calls = this.data.calls.filter((c) => c.id !== id);
    if (this.data.calls.length === before) return false;
    await this.persist();
    return true;
  }

  async clearCalls(productId?: ProductId): Promise<void> {
    if (productId) {
      this.data.calls = this.data.calls.filter((c) => normProduct(c.productId) !== productId);
    } else {
      this.data.calls = [];
    }
    await this.persist();
  }

  async recordGeminiUsage(input: Omit<GeminiUsageEvent, 'id' | 'createdAt'>): Promise<GeminiUsageEvent> {
    const ev: GeminiUsageEvent = {
      ...input,
      id: createId(),
      createdAt: nowIso(),
    };
    if (!Array.isArray(this.data.geminiUsage)) this.data.geminiUsage = [];
    this.data.geminiUsage.unshift(ev);
    if (this.data.geminiUsage.length > 2000) {
      this.data.geminiUsage = this.data.geminiUsage.slice(0, 2000);
    }
    await this.persist();
    return ev;
  }

  async listGeminiUsage(limit = 2000): Promise<GeminiUsageEvent[]> {
    const list = Array.isArray(this.data.geminiUsage) ? [...this.data.geminiUsage] : [];
    return list
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }

  async clearGeminiUsage(): Promise<void> {
    this.data.geminiUsage = [];
    await this.persist();
  }
}

class FirestoreStore implements DataStore {
  mode: 'firestore' = 'firestore';
  private db: Firestore;
  private contactsCol: string;
  private callsCol: string;
  private metaCol: string;
  private geminiUsageCol: string;

  constructor() {
    this.db = new Firestore(config.gcpProjectId ? { projectId: config.gcpProjectId } : undefined);
    this.contactsCol = `${config.firestorePrefix}_contacts`;
    this.callsCol = `${config.firestorePrefix}_calls`;
    this.metaCol = `${config.firestorePrefix}_meta`;
    this.geminiUsageCol = `${config.firestorePrefix}_gemini_usage`;
  }

  async init(): Promise<void> {
    await this.db.collection(this.contactsCol).limit(1).get();
  }

  async getPlaybook(productId: ProductId = 'enamelsoft'): Promise<SalesPlaybook> {
    const pid = normProduct(productId);
    const docId = pid === 'enamelsoft' ? 'playbook' : `playbook_${pid}`;
    const doc = await this.db.collection(this.metaCol).doc(docId).get();
    if (doc.exists) return { ...(doc.data() as SalesPlaybook), productId: pid };
    const pb = defaultPlaybook(pid);
    await this.db.collection(this.metaCol).doc(docId).set(pb);
    return pb;
  }

  async savePlaybook(
    productId: ProductId,
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ): Promise<SalesPlaybook> {
    const pid = normProduct(productId);
    const docId = pid === 'enamelsoft' ? 'playbook' : `playbook_${pid}`;
    const current = await this.getPlaybook(pid);
    const updated: SalesPlaybook = { ...current, ...patch, productId: pid, updatedAt: nowIso() };
    await this.db.collection(this.metaCol).doc(docId).set(updated);
    return updated;
  }

  async getAllProductConfigs(): Promise<Record<ProductId, ProductConfig>> {
    const out = {} as Record<ProductId, ProductConfig>;
    for (const pid of ['enamelsoft', 'baydispatch'] as ProductId[]) {
      const doc = await this.db.collection(this.metaCol).doc(`product_config_${pid}`).get();
      if (doc.exists) {
        out[pid] = { ...defaultProductConfig(pid), ...(doc.data() as Partial<ProductConfig>), productId: pid };
      } else {
        out[pid] = defaultProductConfig(pid);
        await this.db.collection(this.metaCol).doc(`product_config_${pid}`).set(out[pid]);
      }
    }
    return out;
  }

  async saveProductConfig(productId: ProductId, patch: Partial<ProductConfig>): Promise<ProductConfig> {
    const pid = normProduct(productId);
    const all = await this.getAllProductConfigs();
    const current = all[pid];
    const updated: ProductConfig = {
      ...current,
      ...patch,
      productId: pid,
      displayName: current.displayName,
      accentColor: current.accentColor,
      rotationNumbers:
        patch.rotationNumbers !== undefined
          ? sanitizeRotationNumbers(patch.rotationNumbers)
          : current.rotationNumbers,
      updatedAt: nowIso(),
    };
    await this.db.collection(this.metaCol).doc(`product_config_${pid}`).set(updated);
    return updated;
  }

  async listContacts(productId: ProductId | 'all' = 'all'): Promise<Contact[]> {
    const snap = await this.db.collection(this.contactsCol).get();
    const list = snap.docs
      .map((doc) => {
        const c = doc.data() as Contact;
        return { ...c, productId: normProduct(c.productId) };
      })
      .filter((c) => productId === 'all' || c.productId === productId);
    return list.sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async getContact(id: string): Promise<Contact | null> {
    const doc = await this.db.collection(this.contactsCol).doc(id).get();
    if (!doc.exists) return null;
    const c = doc.data() as Contact;
    return { ...c, productId: normProduct(c.productId) };
  }

  async findContactByPhone(phone: string, productId?: ProductId): Promise<Contact | null> {
    const key = normalizePhoneKey(phone);
    if (!key) return null;
    const all = await this.listContacts('all');
    if (productId) {
      const exact = all.find((c) => c.productId === productId && normalizePhoneKey(c.phone) === key);
      if (exact) return exact;
    }
    return all.find((c) => normalizePhoneKey(c.phone) === key) || null;
  }

  async createContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>): Promise<Contact> {
    const ts = nowIso();
    const contact: Contact = {
      ...input,
      id: createId(),
      productId: normProduct(input.productId),
      timeZone: input.timeZone || detectUsTimeZone({ phone: input.phone, city: input.city }),
      tags: Array.isArray(input.tags) ? input.tags : [],
      favorite: Boolean(input.favorite),
      createdAt: ts,
      updatedAt: ts,
    };
    await this.db.collection(this.contactsCol).doc(contact.id).set(contact);
    return contact;
  }

  async updateContact(id: string, patch: Partial<Omit<Contact, 'id' | 'createdAt'>>): Promise<Contact | null> {
    const ref = this.db.collection(this.contactsCol).doc(id);
    const existing = await ref.get();
    if (!existing.exists) return null;
    const prev = existing.data() as Contact;
    const updated: Contact = {
      ...prev,
      ...patch,
      id,
      productId: patch.productId ? normProduct(patch.productId) : normProduct(prev.productId),
      timeZone: patch.timeZone ?? prev.timeZone ?? detectUsTimeZone({ phone: patch.phone ?? prev.phone, city: patch.city ?? prev.city }),
      updatedAt: nowIso(),
    };
    await ref.set(updated);
    return updated;
  }

  async deleteContact(id: string): Promise<boolean> {
    const ref = this.db.collection(this.contactsCol).doc(id);
    const existing = await ref.get();
    if (!existing.exists) return false;
    await ref.delete();
    return true;
  }

  async importContacts(
    items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>,
    defaultProductId: ProductId = 'enamelsoft'
  ): Promise<Contact[]> {
    const existing = await this.listContacts('all');
    const keys = new Set(existing.map((c) => `${normProduct(c.productId)}::${normalizePhoneKey(c.phone)}`));
    const added: Contact[] = [];
    const ts = nowIso();
    const batch = this.db.batch();

    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const productId = normProduct(item.productId || defaultProductId);
      const key = `${productId}::${normalizePhoneKey(phone)}`;
      if (keys.has(key)) continue;
      keys.add(key);
      const contact: Contact = {
        id: createId(),
        productId,
        name,
        phone,
        company: item.company?.trim() || undefined,
        email: item.email?.trim() || undefined,
        city: item.city?.trim() || undefined,
        timeZone: item.timeZone || detectUsTimeZone({ phone, city: item.city }),
        tags: Array.isArray(item.tags) ? item.tags.filter(Boolean) : [],
        notes: item.notes?.trim() || undefined,
        favorite: Boolean(item.favorite),
        createdAt: ts,
        updatedAt: ts,
      };
      batch.set(this.db.collection(this.contactsCol).doc(contact.id), contact);
      added.push(contact);
    }

    if (added.length > 0) await batch.commit();
    return added;
  }

  async upsertQueueContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]> {
    const existing = await this.listContacts('all');
    const byKey = new Map(existing.map((c) => [`${normProduct(c.productId)}::${normalizePhoneKey(c.phone)}`, c]));
    const ts = nowIso();
    const touched: Contact[] = [];
    const batch = this.db.batch();
    const orderByProduct: Record<ProductId, number> = { enamelsoft: 1, baydispatch: 1 };

    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const productId = normProduct(item.productId);
      const key = `${productId}::${normalizePhoneKey(phone)}`;
      const prev = byKey.get(key);
      const timeZone = item.timeZone || detectUsTimeZone({ phone, city: item.city });
      const nextOrder = orderByProduct[productId]++;

      if (prev) {
        const updated: Contact = {
          ...prev,
          productId,
          name: prev.name || name,
          company: item.company || prev.company,
          email: item.email || prev.email,
          city: item.city || prev.city,
          timeZone: timeZone || prev.timeZone,
          priority: item.priority || prev.priority || 'medium',
          queueOrder: nextOrder,
          queueBatchDate: item.queueBatchDate || prev.queueBatchDate,
          queueBatchName: item.queueBatchName || prev.queueBatchName,
          queueStatus: prev.queueStatus === 'booked' ? 'booked' : 'pending',
          aiContext: item.aiContext || prev.aiContext,
          notes: item.notes || prev.notes,
          tags: Array.from(new Set([...(prev.tags || []), ...(item.tags || [])])),
          updatedAt: ts,
        };
        batch.set(this.db.collection(this.contactsCol).doc(updated.id), updated);
        byKey.set(key, updated);
        touched.push(updated);
      } else {
        const created: Contact = {
          id: createId(),
          productId,
          name,
          phone,
          company: item.company,
          email: item.email,
          city: item.city,
          timeZone,
          priority: item.priority || 'medium',
          queueOrder: nextOrder,
          queueBatchDate: item.queueBatchDate,
          queueBatchName: item.queueBatchName,
          queueStatus: 'pending',
          aiContext: item.aiContext,
          tags: Array.isArray(item.tags) ? item.tags.filter(Boolean) : [],
          notes: item.notes,
          favorite: Boolean(item.favorite),
          createdAt: ts,
          updatedAt: ts,
        };
        batch.set(this.db.collection(this.contactsCol).doc(created.id), created);
        byKey.set(key, created);
        touched.push(created);
      }
    }

    if (touched.length > 0) await batch.commit();
    return touched;
  }

  async listCalls(limit = 200, productId: ProductId | 'all' = 'all'): Promise<CallRecord[]> {
    const snap = await this.db
      .collection(this.callsCol)
      .orderBy('startedAt', 'desc')
      .limit(productId === 'all' ? limit : Math.min(1000, limit * 3))
      .get();
    const list = snap.docs
      .map((doc) => {
        const c = doc.data() as CallRecord;
        return { ...c, productId: normProduct(c.productId) };
      })
      .filter((c) => productId === 'all' || c.productId === productId);
    return list.slice(0, limit);
  }

  async getCall(id: string): Promise<CallRecord | null> {
    const doc = await this.db.collection(this.callsCol).doc(id).get();
    if (!doc.exists) return null;
    const c = doc.data() as CallRecord;
    return { ...c, productId: normProduct(c.productId) };
  }

  async createCall(input: Omit<CallRecord, 'id' | 'createdAt'>): Promise<CallRecord> {
    const record: CallRecord = {
      ...input,
      id: createId(),
      productId: normProduct(input.productId),
      createdAt: nowIso(),
    };
    await this.db.collection(this.callsCol).doc(record.id).set(record);
    return record;
  }

  async updateCall(id: string, patch: Partial<Omit<CallRecord, 'id' | 'createdAt'>>): Promise<CallRecord | null> {
    const ref = this.db.collection(this.callsCol).doc(id);
    const existing = await ref.get();
    if (!existing.exists) return null;
    const prev = existing.data() as CallRecord;
    const updated: CallRecord = {
      ...prev,
      ...patch,
      id,
      productId: patch.productId ? normProduct(patch.productId) : normProduct(prev.productId),
    };
    const firestorePatch: Record<string, unknown> = { ...patch };
    for (const [k, v] of Object.entries(firestorePatch)) {
      if (v === undefined) firestorePatch[k] = FieldValue.delete();
    }
    await ref.update(firestorePatch);
    if (patch.recording === undefined && 'recording' in patch) {
      delete updated.recording;
    }
    return updated;
  }

  async deleteCall(id: string): Promise<boolean> {
    const ref = this.db.collection(this.callsCol).doc(id);
    const existing = await ref.get();
    if (!existing.exists) return false;
    await ref.delete();
    return true;
  }

  async clearCalls(productId?: ProductId): Promise<void> {
    const snap = await this.db.collection(this.callsCol).get();
    const batch = this.db.batch();
    for (const doc of snap.docs) {
      const c = doc.data() as CallRecord;
      if (!productId || normProduct(c.productId) === productId) {
        batch.delete(doc.ref);
      }
    }
    await batch.commit();
  }

  async recordGeminiUsage(input: Omit<GeminiUsageEvent, 'id' | 'createdAt'>): Promise<GeminiUsageEvent> {
    const ev: GeminiUsageEvent = {
      ...input,
      id: createId(),
      createdAt: nowIso(),
    };
    await this.db.collection(this.geminiUsageCol).doc(ev.id).set(ev);
    return ev;
  }

  async listGeminiUsage(limit = 2000): Promise<GeminiUsageEvent[]> {
    const snap = await this.db
      .collection(this.geminiUsageCol)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((doc) => doc.data() as GeminiUsageEvent);
  }

  async clearGeminiUsage(): Promise<void> {
    const snap = await this.db.collection(this.geminiUsageCol).get();
    const batch = this.db.batch();
    for (const doc of snap.docs) {
      batch.delete(doc.ref);
    }
    await batch.commit();
  }
}

export async function createStore(): Promise<DataStore> {
  if (config.storageMode === 'firestore') {
    const store = new FirestoreStore();
    await store.init();
    return store;
  }
  const store = new LocalFileStore(config.dataFile);
  await store.init();
  return store;
}
