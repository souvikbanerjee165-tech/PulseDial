import { useMemo, useRef, useState } from 'react';
import {
  Phone,
  Plus,
  Search,
  Star,
  Pencil,
  Trash2,
  Upload,
  Download,
  Users,
  Building2,
} from 'lucide-react';
import { formatPhoneDisplay, getInitials } from '../lib/phone';
import type { Contact } from '../types';

interface ContactsViewProps {
  contacts: Contact[];
  onCall: (number: string, name?: string) => void;
  onAdd: () => void;
  onEdit: (contact: Contact) => void;
  onToggleFavorite: (contact: Contact) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onImportCsv: (items: Array<{ name: string; phone: string; company?: string; email?: string; tags?: string[]; notes?: string }>) => Promise<number>;
}

function parseSimpleCsv(text: string): Array<{
  name: string;
  phone: string;
  company?: string;
  email?: string;
  tags?: string[];
  notes?: string;
}> {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitRow = (row: string) => {
    const cols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        if (inQuotes && row[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  };

  const first = splitRow(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = first.some((h) => h.includes('name') || h.includes('phone') || h.includes('number'));
  const startIdx = hasHeader ? 1 : 0;
  const idx = (keys: string[], fallback: number) => {
    if (!hasHeader) return fallback;
    const found = first.findIndex((h) => keys.some((k) => h.includes(k)));
    return found >= 0 ? found : -1;
  };

  const nameIdx = idx(['name', 'lead', 'contact'], 0);
  const phoneIdx = idx(['phone', 'number', 'tel', 'mobile'], 1);
  const companyIdx = idx(['company', 'org', 'business'], 2);
  const emailIdx = idx(['email', 'mail'], 3);
  const tagsIdx = idx(['tag', 'status', 'label'], 4);
  const notesIdx = idx(['note'], 5);

  const items: Array<{
    name: string;
    phone: string;
    company?: string;
    email?: string;
    tags?: string[];
    notes?: string;
  }> = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    const name = nameIdx >= 0 ? cols[nameIdx] || '' : '';
    const phone = phoneIdx >= 0 ? cols[phoneIdx] || '' : '';
    if (!name || !phone) continue;
    items.push({
      name,
      phone,
      company: companyIdx >= 0 ? cols[companyIdx] || undefined : undefined,
      email: emailIdx >= 0 ? cols[emailIdx] || undefined : undefined,
      tags:
        tagsIdx >= 0 && cols[tagsIdx]
          ? cols[tagsIdx]
              .split(/[;|]/)
              .map((t) => t.trim())
              .filter(Boolean)
          : [],
      notes: notesIdx >= 0 ? cols[notesIdx] || undefined : undefined,
    });
  }
  return items;
}

export function ContactsView({
  contacts,
  onCall,
  onAdd,
  onEdit,
  onToggleFavorite,
  onDelete,
  onImportCsv,
}: ContactsViewProps) {
  const [search, setSearch] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [importNotice, setImportNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (onlyFavorites && !c.favorite) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.company || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [contacts, onlyFavorites, search]);

  const handleExportCsv = () => {
    const esc = (s?: string) => `"${(s || '').replace(/"/g, '""')}"`;
    const header = 'name,phone,company,email,tags,notes';
    const rows = contacts.map((c) =>
      [esc(c.name), esc(c.phone), esc(c.company), esc(c.email), esc(c.tags.join(';')), esc(c.notes)].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pulsedial-contacts.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseSimpleCsv(text);
    if (parsed.length === 0) {
      setImportNotice('No valid rows found. Expect columns: name, phone (optional: company, email, tags, notes).');
      window.setTimeout(() => setImportNotice(''), 4000);
      return;
    }
    const count = await onImportCsv(parsed);
    setImportNotice(`Imported ${count} new contact${count === 1 ? '' : 's'}.`);
    window.setTimeout(() => setImportNotice(''), 3500);
  };

  return (
    <div className="px-4 py-4 sm:px-6 lg:py-8 max-w-4xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Contacts
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {contacts.length} saved · shared across all your devices
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition"
            title="Import leads from CSV"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Import CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={contacts.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition disabled:opacity-40"
            title="Export contacts to CSV"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:opacity-95 active:scale-[0.99] transition shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {importNotice && (
        <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-700 dark:text-blue-300">
          {importNotice}
        </div>
      )}

      {/* Search + Favorites Filter */}
      <div className="flex items-center gap-2.5 mb-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contacts, company, phone or tags..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium transition shrink-0 ${
            onlyFavorites
              ? 'bg-amber-500/12 border-amber-500/30 text-amber-700 dark:text-amber-400'
              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <Star className="w-3.5 h-3.5" fill={onlyFavorites ? 'currentColor' : 'none'} />
          <span>Starred</span>
        </button>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="surface-card rounded-3xl p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto mb-3">
            <Users className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-[var(--text-primary)]">No contacts match</p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Add a new contact manually or import a CSV lead list.
          </p>
        </div>
      ) : (
        <div className="surface-card rounded-3xl overflow-hidden divide-y divide-[var(--border-subtle)]">
          {filtered.map((contact) => (
            <div
              key={contact.id}
              className="flex items-center gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)]/50 transition"
            >
              <div className="w-10 h-10 rounded-full bg-slate-900/5 dark:bg-white/10 text-[var(--text-primary)] text-xs font-semibold flex items-center justify-center shrink-0">
                {getInitials(contact.name)}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {contact.name}
                  </span>
                  {contact.tags.slice(0, 2).map((tag) => (
                    <span
                      key={tag}
                      className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/10 text-blue-700 dark:text-blue-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-0.5">
                  <span className="font-mono truncate">{formatPhoneDisplay(contact.phone)}</span>
                  {contact.company && (
                    <>
                      <span className="hidden sm:inline">·</span>
                      <span className="hidden sm:inline-flex items-center gap-1 truncate">
                        <Building2 className="w-3 h-3" />
                        {contact.company}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void onToggleFavorite(contact)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                    contact.favorite
                      ? 'text-amber-500 bg-amber-500/10'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  title="Toggle favorite"
                >
                  <Star className="w-3.5 h-3.5" fill={contact.favorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(contact)}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition"
                  title="Edit contact"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete ${contact.name}?`)) {
                      void onDelete(contact.id);
                    }
                  }}
                  className="hidden sm:flex w-8 h-8 rounded-full items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition"
                  title="Delete contact"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onCall(contact.phone, contact.name)}
                  className="w-9 h-9 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-white flex items-center justify-center transition ml-0.5"
                  title={`Call ${contact.name}`}
                >
                  <Phone className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
