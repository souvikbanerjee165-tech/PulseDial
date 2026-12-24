import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Firestore, FieldValue } from '@google-cloud/firestore';
import { config } from './config.js';
import type { CallRecord, Contact, SalesPlaybook } from './types.js';

export interface DataStore {
  mode: 'file' | 'firestore';
  init(): Promise<void>;
  getPlaybook(): Promise<SalesPlaybook>;
  savePlaybook(patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>): Promise<SalesPlaybook>;
  listContacts(): Promise<Contact[]>;
  getContact(id: string): Promise<Contact | null>;
  findContactByPhone(phone: string): Promise<Contact | null>;
  createContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>): Promise<Contact>;
  updateContact(id: string, patch: Partial<Omit<Contact, 'id' | 'createdAt'>>): Promise<Contact | null>;
  deleteContact(id: string): Promise<boolean>;
  importContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]>;
  upsertQueueContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]>;
  listCalls(limit?: number): Promise<CallRecord[]>;
  getCall(id: string): Promise<CallRecord | null>;
  createCall(input: Omit<CallRecord, 'id' | 'createdAt'>): Promise<CallRecord>;
  updateCall(id: string, patch: Partial<Omit<CallRecord, 'id' | 'createdAt'>>): Promise<CallRecord | null>;
  deleteCall(id: string): Promise<boolean>;
  clearCalls(): Promise<void>;
}

interface FileSchema {
  contacts: Contact[];
  calls: CallRecord[];
  playbook?: SalesPlaybook;
}

function defaultPlaybook(): SalesPlaybook {
  return {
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
        name: 'Maya Patel',
        phone: '+14155550142',
        company: 'Northstar Solar',
        email: 'maya@northstarsolar.example',
        tags: ['Hot Lead', 'Solar'],
        notes: 'Requested a callback after Thursday demo.',
        favorite: true,
        createdAt: new Date(now - 72 * hour).toISOString(),
        updatedAt: new Date(now - 4 * hour).toISOString(),
      },
      {
        id: 'seed-contact-2',
        name: 'David Morales',
        phone: '+13125550188',
        company: 'Harbor Logistics',
        email: 'dmorales@harborlogistics.example',
        tags: ['Follow Up'],
        notes: 'Best reached between 10am and 2pm CT.',
        favorite: true,
        createdAt: new Date(now - 48 * hour).toISOString(),
        updatedAt: new Date(now - 12 * hour).toISOString(),
      },
      {
        id: 'seed-contact-3',
        name: 'Rachel Kim',
        phone: '+16465550195',
        company: 'Brightleaf Dental',
        email: 'rachel@brightleaf.example',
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
        direction: 'outbound',
        status: 'completed',
        remoteNumber: '+13125550188',
        remoteName: 'David Morales',
        callerId: config.telnyxCallerId || '+15550100199',
        startedAt: new Date(now - 26 * hour).toISOString(),
        endedAt: new Date(now - 26 * hour + 92_000).toISOString(),
        durationSec: 92,
        disposition: 'Voicemail',
        notes: 'Left short voicemail referencing fleet quote.',
        isDemo: true,
        createdAt: new Date(now - 26 * hour).toISOString(),
      },
    ],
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
      this.data = {
        contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
        calls: Array.isArray(parsed.calls) ? parsed.calls : [],
        playbook: parsed.playbook || defaultPlaybook(),
      };
    } catch {
      this.data = { ...buildSeedData(), playbook: defaultPlaybook() };
      await this.persist();
    }
  }

  async getPlaybook(): Promise<SalesPlaybook> {
    if (!this.data.playbook) {
      this.data.playbook = defaultPlaybook();
      await this.persist();
    }
    return this.data.playbook;
  }

  async savePlaybook(
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ): Promise<SalesPlaybook> {
    const current = await this.getPlaybook();
    this.data.playbook = {
      ...current,
      ...patch,
      updatedAt: nowIso(),
    };
    await this.persist();
    return this.data.playbook;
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

  async listContacts(): Promise<Contact[]> {
    return [...this.data.contacts].sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async getContact(id: string): Promise<Contact | null> {
    return this.data.contacts.find((c) => c.id === id) || null;
  }

  async findContactByPhone(phone: string): Promise<Contact | null> {
    const key = normalizePhoneKey(phone);
    if (!key) return null;
    return this.data.contacts.find((c) => normalizePhoneKey(c.phone) === key) || null;
  }

  async createContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>): Promise<Contact> {
    const ts = nowIso();
    const contact: Contact = {
      ...input,
      id: createId(),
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
    const updated: Contact = {
      ...this.data.contacts[idx],
      ...patch,
      id,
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

  async importContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]> {
    const existingKeys = new Set(this.data.contacts.map((c) => normalizePhoneKey(c.phone)));
    const added: Contact[] = [];
    const ts = nowIso();
    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const key = normalizePhoneKey(phone);
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      const contact: Contact = {
        id: createId(),
        name,
        phone,
        company: item.company?.trim() || undefined,
        email: item.email?.trim() || undefined,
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
    let order = 1;

    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const key = normalizePhoneKey(phone);
      const existingIdx = this.data.contacts.findIndex((c) => normalizePhoneKey(c.phone) === key);

      if (existingIdx >= 0) {
        const prev = this.data.contacts[existingIdx];
        const mergedTags = Array.from(new Set([...(prev.tags || []), ...(item.tags || [])]));
        const updated: Contact = {
          ...prev,
          name: prev.name || name,
          company: item.company || prev.company,
          email: item.email || prev.email,
          city: item.city || prev.city,
          priority: item.priority || prev.priority || 'medium',
          queueOrder: order++,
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
          name,
          phone,
          company: item.company,
          email: item.email,
          city: item.city,
          priority: item.priority || 'medium',
          queueOrder: order++,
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

  async listCalls(limit = 200): Promise<CallRecord[]> {
    return [...this.data.calls]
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
      createdAt: nowIso(),
    };
    this.data.calls.unshift(record);
    if (this.data.calls.length > 1000) {
      this.data.calls = this.data.calls.slice(0, 1000);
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

  async clearCalls(): Promise<void> {
    this.data.calls = [];
    await this.persist();
  }
}

class FirestoreStore implements DataStore {
  mode: 'firestore' = 'firestore';
  private db: Firestore;
  private contactsCol: string;
  private callsCol: string;
  private metaCol: string;

  constructor() {
    this.db = new Firestore(config.gcpProjectId ? { projectId: config.gcpProjectId } : undefined);
    this.contactsCol = `${config.firestorePrefix}_contacts`;
    this.callsCol = `${config.firestorePrefix}_calls`;
    this.metaCol = `${config.firestorePrefix}_meta`;
  }

  async init(): Promise<void> {
    // Lightweight connectivity check; collections are created on first write.
    await this.db.collection(this.contactsCol).limit(1).get();
  }

  async getPlaybook(): Promise<SalesPlaybook> {
    const doc = await this.db.collection(this.metaCol).doc('playbook').get();
    if (doc.exists) return doc.data() as SalesPlaybook;
    const pb = defaultPlaybook();
    await this.db.collection(this.metaCol).doc('playbook').set(pb);
    return pb;
  }

  async savePlaybook(
    patch: Partial<Pick<SalesPlaybook, 'productName' | 'demoNumber' | 'details' | 'learnedInsights'>>
  ): Promise<SalesPlaybook> {
    const current = await this.getPlaybook();
    const updated: SalesPlaybook = { ...current, ...patch, updatedAt: nowIso() };
    await this.db.collection(this.metaCol).doc('playbook').set(updated);
    return updated;
  }

  async listContacts(): Promise<Contact[]> {
    const snap = await this.db.collection(this.contactsCol).get();
    const list = snap.docs.map((doc) => doc.data() as Contact);
    return list.sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async getContact(id: string): Promise<Contact | null> {
    const doc = await this.db.collection(this.contactsCol).doc(id).get();
    return doc.exists ? (doc.data() as Contact) : null;
  }

  async findContactByPhone(phone: string): Promise<Contact | null> {
    const key = normalizePhoneKey(phone);
    if (!key) return null;
    const all = await this.listContacts();
    return all.find((c) => normalizePhoneKey(c.phone) === key) || null;
  }

  async createContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>): Promise<Contact> {
    const ts = nowIso();
    const contact: Contact = {
      ...input,
      id: createId(),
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
    const updated: Contact = {
      ...(existing.data() as Contact),
      ...patch,
      id,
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

  async importContacts(items: Array<Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Contact[]> {
    const existing = await this.listContacts();
    const keys = new Set(existing.map((c) => normalizePhoneKey(c.phone)));
    const added: Contact[] = [];
    const ts = nowIso();
    const batch = this.db.batch();

    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const key = normalizePhoneKey(phone);
      if (keys.has(key)) continue;
      keys.add(key);
      const contact: Contact = {
        id: createId(),
        name,
        phone,
        company: item.company?.trim() || undefined,
        email: item.email?.trim() || undefined,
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
    const existing = await this.listContacts();
    const byKey = new Map(existing.map((c) => [normalizePhoneKey(c.phone), c]));
    const ts = nowIso();
    const touched: Contact[] = [];
    const batch = this.db.batch();
    let order = 1;

    for (const item of items) {
      const phone = item.phone?.trim();
      const name = item.name?.trim();
      if (!phone || !name) continue;
      const key = normalizePhoneKey(phone);
      const prev = byKey.get(key);
      if (prev) {
        const updated: Contact = {
          ...prev,
          name: prev.name || name,
          company: item.company || prev.company,
          email: item.email || prev.email,
          city: item.city || prev.city,
          priority: item.priority || prev.priority || 'medium',
          queueOrder: order++,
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
          name,
          phone,
          company: item.company,
          email: item.email,
          city: item.city,
          priority: item.priority || 'medium',
          queueOrder: order++,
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

  async listCalls(limit = 200): Promise<CallRecord[]> {
    const snap = await this.db
      .collection(this.callsCol)
      .orderBy('startedAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((doc) => doc.data() as CallRecord);
  }

  async getCall(id: string): Promise<CallRecord | null> {
    const doc = await this.db.collection(this.callsCol).doc(id).get();
    return doc.exists ? (doc.data() as CallRecord) : null;
  }

  async createCall(input: Omit<CallRecord, 'id' | 'createdAt'>): Promise<CallRecord> {
    const record: CallRecord = {
      ...input,
      id: createId(),
      createdAt: nowIso(),
    };
    await this.db.collection(this.callsCol).doc(record.id).set(record);
    return record;
  }

  async updateCall(id: string, patch: Partial<Omit<CallRecord, 'id' | 'createdAt'>>): Promise<CallRecord | null> {
    const ref = this.db.collection(this.callsCol).doc(id);
    const existing = await ref.get();
    if (!existing.exists) return null;
    const updated: CallRecord = {
      ...(existing.data() as CallRecord),
      ...patch,
      id,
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

  async clearCalls(): Promise<void> {
    const snap = await this.db.collection(this.callsCol).get();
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
