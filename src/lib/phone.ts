import type { Contact } from '../types';

export function cleanDialInput(value: string): string {
  return value.replace(/[^0-9+*#]/g, '');
}

export function normalizeE164(raw: string, defaultCountryCode = '+1'): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('sip:')) return trimmed;
  if (trimmed.startsWith('+')) {
    return `+${trimmed.slice(1).replace(/\D/g, '')}`;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  const cc = defaultCountryCode.startsWith('+')
    ? defaultCountryCode.replace(/[^\d+]/g, '')
    : `+${defaultCountryCode.replace(/\D/g, '')}`;

  // Common 10-digit national number
  if (digits.length === 10) {
    return `${cc}${digits}`;
  }
  // Already has country code without +
  if (digits.length === 11 && cc === '+1' && digits.startsWith('1')) {
    return `+${digits}`;
  }
  if (digits.length > 10) {
    return `+${digits}`;
  }
  return digits;
}

export function formatPhoneDisplay(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('sip:')) return raw;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length > 11 && raw.startsWith('+')) {
    // Group nicely for international numbers (e.g. +91 98765 43210)
    const ccLen = digits.startsWith('91') || digits.startsWith('44') || digits.startsWith('61') ? 2 : 1;
    const cc = digits.slice(0, ccLen);
    const rest = digits.slice(ccLen);
    if (rest.length === 10) {
      return `+${cc} ${rest.slice(0, 5)} ${rest.slice(5)}`;
    }
    return `+${cc} ${rest}`;
  }
  return raw;
}

export function phoneMatchKey(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-10) : digits;
}

export function findContactByNumber(contacts: Contact[], number: string): Contact | undefined {
  const key = phoneMatchKey(number);
  if (!key) return undefined;
  return contacts.find((c) => phoneMatchKey(c.phone) === key);
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24 && date.getDate() === new Date().getDate()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `Yesterday, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '#';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
