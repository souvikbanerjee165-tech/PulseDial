import { useEffect, useState } from 'react';
import { X, Star, User, Phone, Building2, Mail, Tag, StickyNote } from 'lucide-react';
import type { Contact } from '../types';

interface ContactModalProps {
  open: boolean;
  initial?: Partial<Contact> | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    phone: string;
    company?: string;
    email?: string;
    tags: string[];
    notes?: string;
    favorite: boolean;
  }) => Promise<void>;
}

export function ContactModal({ open, initial, onClose, onSave }: ContactModalProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(initial?.name || '');
    setPhone(initial?.phone || '');
    setCompany(initial?.company || '');
    setEmail(initial?.email || '');
    setTagsText((initial?.tags || []).join(', '));
    setNotes(initial?.notes || '');
    setFavorite(Boolean(initial?.favorite));
    setError('');
  }, [open, initial]);

  if (!open) return null;

  const isEditing = Boolean(initial?.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      setError('Name and phone number are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await onSave({
        id: initial?.id,
        name: name.trim(),
        phone: phone.trim(),
        company: company.trim() || undefined,
        email: email.trim() || undefined,
        tags,
        notes: notes.trim() || undefined,
        favorite,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save contact.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {isEditing ? 'Edit Contact' : 'New Contact'}
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFavorite((f) => !f)}
              title="Toggle favorite"
              className={`p-2 rounded-xl transition ${
                favorite
                  ? 'text-amber-500 bg-amber-500/10'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Star className="w-4 h-4" fill={favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <Field icon={<User className="w-4 h-4" />} label="Full Name *">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Maya Patel"
              autoFocus
              className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </Field>

          <Field icon={<Phone className="w-4 h-4" />} label="Phone Number *">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 415 555 0142"
              type="tel"
              className="w-full bg-transparent text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field icon={<Building2 className="w-4 h-4" />} label="Company">
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Northstar Solar"
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </Field>
            <Field icon={<Mail className="w-4 h-4" />} label="Email">
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maya@company.com"
                type="email"
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </Field>
          </div>

          <Field icon={<Tag className="w-4 h-4" />} label="Tags (comma-separated)">
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Hot Lead, Follow Up"
              className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </Field>

          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-blue-500/30">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] mb-1">
              <StickyNote className="w-3.5 h-3.5" />
              <span>Notes</span>
            </div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Best time to call, lead source, context..."
              className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 px-1">{error}</p>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-[var(--bg-subtle)] text-sm font-medium text-[var(--text-secondary)] hover:opacity-90 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium hover:opacity-95 transition disabled:opacity-50"
            >
              {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Add Contact'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] px-3.5 py-2 focus-within:ring-2 focus-within:ring-blue-500/30">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] mb-0.5">
        {icon}
        <span>{label}</span>
      </div>
      {children}
    </label>
  );
}
