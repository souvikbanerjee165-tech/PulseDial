import type { UsTimeZone } from '../types';

const STATE_TO_TZ: Record<string, UsTimeZone> = {
  // Eastern Time (ET)
  CT: 'ET', DC: 'ET', DE: 'ET', FL: 'ET', GA: 'ET', IN: 'ET', KY: 'ET',
  MA: 'ET', MD: 'ET', ME: 'ET', MI: 'ET', NC: 'ET', NH: 'ET', NJ: 'ET',
  NY: 'ET', OH: 'ET', PA: 'ET', RI: 'ET', SC: 'ET', VA: 'ET', VT: 'ET', WV: 'ET',
  // Central / Mountain mapped to CT slot (3-zone dialer model)
  AL: 'CT', AR: 'CT', AZ: 'CT', CO: 'CT', IA: 'CT', ID: 'CT', IL: 'CT',
  KS: 'CT', LA: 'CT', MN: 'CT', MO: 'CT', MS: 'CT', MT: 'CT', ND: 'CT',
  NE: 'CT', NM: 'CT', OK: 'CT', SD: 'CT', TN: 'CT', TX: 'CT', UT: 'CT',
  WI: 'CT', WY: 'CT',
  // Pacific Time (PT)
  AK: 'PT', CA: 'PT', HI: 'PT', NV: 'PT', OR: 'PT', WA: 'PT',
};

const AREA_CODE_TO_TZ: Record<string, UsTimeZone> = {
  // ET
  '201': 'ET', '202': 'ET', '203': 'ET', '207': 'ET', '212': 'ET', '215': 'ET', '216': 'ET',
  '229': 'ET', '239': 'ET', '240': 'ET', '248': 'ET', '252': 'ET', '267': 'ET', '272': 'ET',
  '301': 'ET', '302': 'ET', '304': 'ET', '305': 'ET', '313': 'ET', '315': 'ET', '321': 'ET',
  '330': 'ET', '336': 'ET', '339': 'ET', '347': 'ET', '351': 'ET', '352': 'ET', '386': 'ET',
  '401': 'ET', '404': 'ET', '407': 'ET', '410': 'ET', '412': 'ET', '413': 'ET', '419': 'ET',
  '434': 'ET', '440': 'ET', '443': 'ET', '470': 'ET', '475': 'ET', '484': 'ET', '508': 'ET',
  '513': 'ET', '516': 'ET', '517': 'ET', '518': 'ET', '540': 'ET', '551': 'ET', '561': 'ET',
  '570': 'ET', '571': 'ET', '585': 'ET', '586': 'ET', '603': 'ET', '607': 'ET', '609': 'ET',
  '610': 'ET', '614': 'ET', '616': 'ET', '617': 'ET', '631': 'ET', '646': 'ET', '678': 'ET',
  '681': 'ET', '703': 'ET', '704': 'ET', '706': 'ET', '716': 'ET', '717': 'ET', '718': 'ET',
  '724': 'ET', '727': 'ET', '732': 'ET', '734': 'ET', '740': 'ET', '754': 'ET', '757': 'ET',
  '770': 'ET', '772': 'ET', '774': 'ET', '781': 'ET', '786': 'ET', '802': 'ET', '803': 'ET',
  '804': 'ET', '810': 'ET', '813': 'ET', '814': 'ET', '828': 'ET', '843': 'ET', '845': 'ET',
  '848': 'ET', '856': 'ET', '857': 'ET', '859': 'ET', '860': 'ET', '862': 'ET', '863': 'ET',
  '864': 'ET', '865': 'ET', '878': 'ET', '904': 'ET', '908': 'ET', '910': 'ET', '912': 'ET',
  '914': 'ET', '917': 'ET', '919': 'ET', '929': 'ET', '937': 'ET', '941': 'ET', '954': 'ET',
  '973': 'ET', '978': 'ET', '980': 'ET', '984': 'ET',
  // CT (includes Central & Mountain states)
  '205': 'CT', '208': 'CT', '210': 'CT', '214': 'CT', '217': 'CT', '218': 'CT', '224': 'CT',
  '225': 'CT', '228': 'CT', '251': 'CT', '254': 'CT', '256': 'CT', '262': 'CT', '281': 'CT',
  '303': 'CT', '307': 'CT', '308': 'CT', '309': 'CT', '312': 'CT', '314': 'CT', '316': 'CT',
  '318': 'CT', '319': 'CT', '320': 'CT', '325': 'CT', '331': 'CT', '334': 'CT', '337': 'CT',
  '346': 'CT', '361': 'CT', '385': 'CT', '402': 'CT', '405': 'CT', '406': 'CT', '409': 'CT',
  '414': 'CT', '417': 'CT', '430': 'CT', '432': 'CT', '435': 'CT', '469': 'CT', '479': 'CT',
  '480': 'CT', '501': 'CT', '502': 'CT', '504': 'CT', '505': 'CT', '507': 'CT', '512': 'CT',
  '515': 'CT', '520': 'CT', '531': 'CT', '563': 'CT', '573': 'CT', '575': 'CT', '580': 'CT',
  '601': 'CT', '602': 'CT', '605': 'CT', '608': 'CT', '612': 'CT', '615': 'CT', '618': 'CT',
  '620': 'CT', '623': 'CT', '630': 'CT', '636': 'CT', '641': 'CT', '651': 'CT', '660': 'CT',
  '662': 'CT', '682': 'CT', '701': 'CT', '708': 'CT', '712': 'CT', '713': 'CT', '715': 'CT',
  '719': 'CT', '720': 'CT', '731': 'CT', '737': 'CT', '763': 'CT', '769': 'CT', '773': 'CT',
  '779': 'CT', '785': 'CT', '801': 'CT', '806': 'CT', '815': 'CT', '816': 'CT', '817': 'CT',
  '830': 'CT', '832': 'CT', '847': 'CT', '870': 'CT', '901': 'CT', '903': 'CT', '913': 'CT',
  '915': 'CT', '918': 'CT', '920': 'CT', '928': 'CT', '936': 'CT', '938': 'CT', '940': 'CT',
  '952': 'CT', '956': 'CT', '970': 'CT', '972': 'CT', '979': 'CT', '985': 'CT',
  // PT (Pacific, plus AK/HI)
  '206': 'PT', '209': 'PT', '213': 'PT', '253': 'PT', '310': 'PT', '323': 'PT', '341': 'PT',
  '360': 'PT', '408': 'PT', '415': 'PT', '424': 'PT', '425': 'PT', '442': 'PT', '458': 'PT',
  '503': 'PT', '509': 'PT', '510': 'PT', '530': 'PT', '541': 'PT', '559': 'PT', '562': 'PT',
  '564': 'PT', '619': 'PT', '626': 'PT', '628': 'PT', '650': 'PT', '657': 'PT', '661': 'PT',
  '669': 'PT', '702': 'PT', '707': 'PT', '714': 'PT', '725': 'PT', '747': 'PT', '760': 'PT',
  '775': 'PT', '805': 'PT', '808': 'PT', '818': 'PT', '820': 'PT', '831': 'PT', '858': 'PT',
  '907': 'PT', '909': 'PT', '916': 'PT', '925': 'PT', '949': 'PT', '951': 'PT', '971': 'PT',
};

export function extractUsAreaCode(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1, 4);
  }
  if (digits.length === 10) {
    return digits.slice(0, 3);
  }
  return null;
}

export function detectUsTimeZone(params: { phone?: string; city?: string }): UsTimeZone | undefined {
  if (params.city) {
    const stateMatch = params.city.match(/,\s*([A-Za-z]{2})\b/);
    if (stateMatch) {
      const tz = STATE_TO_TZ[stateMatch[1].toUpperCase()];
      if (tz) return tz;
    }
    const trailingMatch = params.city.trim().match(/\b([A-Za-z]{2})$/);
    if (trailingMatch) {
      const tz = STATE_TO_TZ[trailingMatch[1].toUpperCase()];
      if (tz) return tz;
    }
  }

  const areaCode = extractUsAreaCode(params.phone);
  if (areaCode && AREA_CODE_TO_TZ[areaCode]) {
    return AREA_CODE_TO_TZ[areaCode];
  }

  return undefined;
}

export interface UsClockEntry {
  zone: UsTimeZone;
  label: string;
  timeText: string;
  isBusinessHours: boolean;
}

const ZONE_META: Array<{ zone: UsTimeZone; label: string; iana: string }> = [
  { zone: 'ET', label: 'Eastern', iana: 'America/New_York' },
  { zone: 'CT', label: 'Central', iana: 'America/Chicago' },
  { zone: 'PT', label: 'Pacific', iana: 'America/Los_Angeles' },
];

export function getUsClockTimes(now: Date = new Date()): UsClockEntry[] {
  return ZONE_META.map(({ zone, label, iana }) => {
    const timeText = new Intl.DateTimeFormat('en-US', {
      timeZone: iana,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(now);

    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: iana,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(now);

    const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    const totalMinutes = (hour === 24 ? 0 : hour) * 60 + minute;
    const isWeekday = weekday !== 'Sat' && weekday !== 'Sun';
    const isBusinessHours = isWeekday && totalMinutes >= 9 * 60 && totalMinutes <= 17 * 60 + 30;

    return {
      zone,
      label,
      timeText,
      isBusinessHours,
    };
  });
}
