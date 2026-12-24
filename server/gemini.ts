import fs from 'node:fs/promises';
import { config } from './config.js';
import { resolveRecordingPath } from './recordings.js';
import type { CallAiReview, CallRecord, CallScript, Contact, DailyDebrief, SalesPlaybook } from './types.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export function isGeminiConfigured(): boolean {
  return Boolean(config.geminiApiKey);
}

interface GeminiPart {
  text?: string;
  inline_data?: { mime_type: string; data: string };
}

async function callGeminiJson<T>(params: {
  parts: GeminiPart[];
  systemInstruction?: string;
  temperature?: number;
}): Promise<T> {
  if (!config.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is not set in .env yet. Add your key on the server and restart.');
  }

  const model = encodeURIComponent(config.geminiModel);
  const url = `${GEMINI_BASE}/models/${model}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts: params.parts }],
    generationConfig: {
      temperature: params.temperature ?? 0.3,
      responseMimeType: 'application/json',
    },
  };

  if (params.systemInstruction) {
    body.system_instruction = {
      parts: [{ text: params.systemInstruction }],
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 320) || res.statusText}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const rawText = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  // Strip optional markdown code fences just in case
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(cleaned) as T;
}

export interface ParsedMuseLead {
  name: string;
  phone: string;
  company?: string;
  email?: string;
  city?: string;
  priority: 'high' | 'medium' | 'low';
  tags: string[];
  notes?: string;
  aiContext: string;
}

function normalizePhoneSimple(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;
  if (trimmed.startsWith('+')) return `+${digits}`;
  if (digits.length === 10) return `${config.defaultCountryCode || '+1'}${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return `+${digits}`;
}

export async function parseCallListMarkdown(params: {
  markdown: string;
  playbook: SalesPlaybook;
}): Promise<ParsedMuseLead[]> {
  const systemInstruction = `You are a dental SaaS sales operations assistant. Parse raw Markdown call lists (often exported from Muse) into clean, prioritized outbound call queue entries. Keep EVERY useful detail about each dentist/clinic inside aiContext so the salesperson and AI coach know full context before and after calling.`;

  const prompt = `Product being sold:
${params.playbook.productName} (Live AI Demo Line: ${params.playbook.demoNumber})
${params.playbook.details}
${params.playbook.learnedInsights ? `\nLEARNED FROM PAST CALLS:\n${params.playbook.learnedInsights}\n` : ''}

Parse the Markdown call list below into a prioritized JSON array of leads sorted from HIGHEST priority to call first down to lowest.
Return JSON strictly matching this shape:
{
  "leads": [
    {
      "name": "Dentist or Practice Contact Name",
      "phone": "+1XXXXXXXXXX",
      "company": "Dental Practice Name",
      "email": "optional email or empty string",
      "city": "City, State",
      "priority": "high" | "medium" | "low",
      "tags": ["Muse List", "short reason tag"],
      "notes": "1 concise line summary of why to call first / best angle",
      "aiContext": "ALL relevant details from the markdown about this clinic/dentist: specialty, reviews, missed-call pain points, website notes, PMS/software, hours, talking points, personalization hooks."
    }
  ]
}

Rules:
- Skip any entry without a phone number.
- Normalize US/Canada phone numbers to E.164 (+1XXXXXXXXXX).
- Sort high priority leads first based on fit for ${params.playbook.productName} (e.g., busy practices, high call volume, missed-call complaints, multiple providers, no online booking/AI).
- Do NOT invent facts that are not in the markdown.

MARKDOWN CALL LIST:
${params.markdown.slice(0, 40000)}`;

  const parsed = await callGeminiJson<{ leads?: Array<Record<string, unknown>> }>({
    systemInstruction,
    parts: [{ text: prompt }],
    temperature: 0.15,
  });

  const rawLeads = Array.isArray(parsed.leads) ? parsed.leads : [];
  const results: ParsedMuseLead[] = [];

  for (const item of rawLeads) {
    const rawPhone = typeof item.phone === 'string' ? item.phone.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const company = typeof item.company === 'string' ? item.company.trim() : '';
    if (!rawPhone || (!name && !company)) continue;

    const prioRaw = String(item.priority || 'medium').toLowerCase();
    const priority: 'high' | 'medium' | 'low' =
      prioRaw === 'high' ? 'high' : prioRaw === 'low' ? 'low' : 'medium';

    results.push({
      name: name || company,
      phone: normalizePhoneSimple(rawPhone),
      company: company || undefined,
      email: typeof item.email === 'string' && item.email.trim() ? item.email.trim() : undefined,
      city: typeof item.city === 'string' && item.city.trim() ? item.city.trim() : undefined,
      priority,
      tags: Array.isArray(item.tags)
        ? item.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
        : ['Muse List'],
      notes: typeof item.notes === 'string' && item.notes.trim() ? item.notes.trim() : undefined,
      aiContext:
        typeof item.aiContext === 'string' && item.aiContext.trim()
          ? item.aiContext.trim()
          : `${company || name} — imported from call list.`,
    });
  }

  return results;
}

export function buildFallbackScript(params: {
  contact?: Partial<Contact> | null;
  playbook: SalesPlaybook;
  customNote?: string;
}): CallScript {
  const who = params.contact?.name || 'Doctor';
  const practice = params.contact?.company || 'your practice';
  const angle = params.customNote || params.contact?.notes || 'missed calls and front-desk overload';
  const demo = params.playbook.demoNumber || config.demoAiNumber;

  return {
    opener: `Hi ${who}, this is Souvik with ${params.playbook.productName}. Did I catch you for 20 seconds between patients? I'm reaching out to ${practice} about ${angle}.`,
    discoveryQuestions: [
      `When your front desk is busy checking someone in or on lunch, what happens to incoming patient calls?`,
      `Roughly how many new-patient calls do you think go to voicemail in a busy week?`,
      `If an AI receptionist answered in under a second, sounded natural, and booked directly into your schedule, would that help your team?`,
    ],
    valuePitch: `${params.playbook.productName} answers 100% of calls 24/7 in a natural human voice, handles FAQs, qualifies emergencies, and books appointments while freeing up your front desk to focus on patients in the chair.`,
    aiDemoTransition: `Actually, you don't have to take my word for it — I can bring our live AI receptionist right onto this call for 60 seconds so you can test it like a real patient. I'll stay muted and hop back on right after. Ready to hear it?`,
    objections: [
      {
        label: 'Have front desk staff',
        rebuttal: `Totally fair — most of our clinics do too. We don't replace your staff; we catch the overflow, lunch breaks, and after-hours calls they physically can't pick up so those patients don't call the dentist down the street.`,
      },
      {
        label: 'Too expensive',
        rebuttal: `A single rescued new patient or crown/implant case usually pays for the entire month. Want to hear it live for 60 seconds first before we even talk numbers?`,
      },
      {
        label: 'Send me info',
        rebuttal: `Happy to! What's the best email? I'll send a one-tap link to our live AI demo line (${demo}) — or if you have 30 seconds right now, I can let you hear it immediately on this call.`,
      },
      {
        label: 'Busy right now',
        rebuttal: `Completely respect your schedule. What's a better 2-minute window tomorrow, or should I email you our live demo number (${demo}) to try after hours?`,
      },
    ],
    generatedAt: new Date().toISOString(),
    source: 'template',
  };
}

export async function generateCallScript(params: {
  contact?: Partial<Contact> | null;
  playbook: SalesPlaybook;
  pastCalls?: CallRecord[];
  customNote?: string;
}): Promise<CallScript> {
  if (!isGeminiConfigured()) {
    return buildFallbackScript(params);
  }

  const pastSummary = (params.pastCalls || [])
    .slice(0, 3)
    .map((c) => {
      const reviewBits = c.aiReview
        ? ` | AI Review: ${c.aiReview.score}/10 (${c.aiReview.interestLevel}) — ${c.aiReview.summary}`
        : '';
      return `- ${c.startedAt.slice(0, 10)} (${c.direction}, ${c.durationSec}s): ${c.disposition || c.status}. ${c.notes || ''}${reviewBits}`;
    })
    .join('\n');

  const prompt = `Create a crisp, natural, punchy cold-call teleprompter script for a salesperson selling ${params.playbook.productName} to a dental practice.

PRODUCT PLAYBOOK:
${params.playbook.details}
${params.playbook.learnedInsights ? `\nLEARNED FROM PAST CALLS (apply these insights!):\n${params.playbook.learnedInsights}\n` : ''}
Live AI Demo Line: ${params.playbook.demoNumber}

CALLER / PRACTICE DETAILS:
- Name: ${params.contact?.name || 'Unknown'}
- Practice: ${params.contact?.company || 'Unknown'}
- Phone: ${params.contact?.phone || 'Unknown'}
- City: ${params.contact?.city || 'Unknown'}
- Priority: ${params.contact?.priority || 'medium'}
- Tags: ${(params.contact?.tags || []).join(', ') || 'None'}
- Notes: ${params.contact?.notes || 'None'}
- Full Muse / Research Context: ${params.contact?.aiContext || 'None provided'}
- Extra User Context right now: ${params.customNote || 'None'}

PAST CALLS WITH THIS CONTACT:
${pastSummary || 'First call — no history yet.'}

Return STRICT JSON:
{
  "opener": "Short, natural, non-salesy 1-2 sentence opener personalized to this practice",
  "discoveryQuestions": ["3 short natural questions tailored to their clinic"],
  "valuePitch": "2-3 crisp spoken sentences tailored to their pain points",
  "aiDemoTransition": "Smooth 1-2 sentence transition into bringing the live AI receptionist (${params.playbook.demoNumber}) onto the 3-way call while the rep listens muted",
  "objections": [
    { "label": "Have front desk staff", "rebuttal": "..." },
    { "label": "Too expensive", "rebuttal": "..." },
    { "label": "Send me info", "rebuttal": "..." },
    { "label": "Busy right now", "rebuttal": "..." },
    { "label": "PMS / integration?", "rebuttal": "..." }
  ]
}`;

  const parsed = await callGeminiJson<Partial<CallScript>>({
    systemInstruction:
      'You write short, conversational, zero-fluff phone scripts for dental SaaS founders. Every line must be easy to glance at and read aloud naturally while on a call.',
    parts: [{ text: prompt }],
    temperature: 0.45,
  });

  return {
    opener: parsed.opener || buildFallbackScript(params).opener,
    discoveryQuestions: Array.isArray(parsed.discoveryQuestions) && parsed.discoveryQuestions.length > 0
      ? parsed.discoveryQuestions.map(String).slice(0, 4)
      : buildFallbackScript(params).discoveryQuestions,
    valuePitch: parsed.valuePitch || buildFallbackScript(params).valuePitch,
    aiDemoTransition: parsed.aiDemoTransition || buildFallbackScript(params).aiDemoTransition,
    objections: Array.isArray(parsed.objections) && parsed.objections.length > 0
      ? parsed.objections.slice(0, 6).map((o) => ({
          label: String(o.label || 'Objection'),
          rebuttal: String(o.rebuttal || ''),
        }))
      : buildFallbackScript(params).objections,
    generatedAt: new Date().toISOString(),
    source: 'gemini',
  };
}

export async function analyzeCallRecording(params: {
  call: CallRecord;
  contact?: Contact | null;
  playbook: SalesPlaybook;
}): Promise<CallAiReview> {
  if (!params.call.recording?.relativePath) {
    throw new Error('This call does not have a saved audio recording yet.');
  }

  const absPath = resolveRecordingPath(params.call.recording.relativePath);
  const audioBuffer = await fs.readFile(absPath);
  if (audioBuffer.byteLength === 0) {
    throw new Error('Recording file is empty.');
  }

  const mimeType = params.call.recording.mimeType || 'audio/webm';
  const base64Audio = audioBuffer.toString('base64');

  const prompt = `Listen carefully to this recorded sales call and give sharp, honest, practical coaching.

PRODUCT BEING SOLD:
${params.playbook.productName} (AI Demo Line: ${params.playbook.demoNumber})
${params.playbook.details}

CALLER / LEAD DETAILS:
- Name: ${params.contact?.name || params.call.remoteName || 'Unknown'}
- Practice: ${params.contact?.company || 'Unknown'}
- Phone: ${params.call.remoteNumber}
- Direction: ${params.call.direction}
- Duration: ${params.call.durationSec}s
- Notes: ${params.contact?.notes || params.call.notes || 'None'}
- Full Research / Muse Context: ${params.contact?.aiContext || 'None'}

Return STRICT JSON:
{
  "score": 1-10 integer,
  "interestLevel": "hot" | "warm" | "cold" | "unknown",
  "summary": "2-3 concise sentences covering what happened and how it ended",
  "positives": ["specific things done well with examples from the audio"],
  "negatives": ["honest weaknesses, missed cues, pacing or tone issues"],
  "objections": [
    { "objection": "exact objection heard", "betterResponse": "tighter line to use next time" }
  ],
  "nextTimeTips": ["2-4 actionable things to remember for future calls"],
  "suggestedFollowUp": "specific next step + short email/call angle",
  "transcript": "compact speaker-labeled transcript (Rep / Dentist / AI Receptionist / Voicemail)"
}`;

  const parsed = await callGeminiJson<Partial<CallAiReview>>({
    systemInstruction:
      'You are a candid, high-performing B2B dental SaaS sales coach. Analyze the real audio (tone, pacing, listening, confidence, objection handling, demo transition). Be specific and concise — never generic fluff.',
    parts: [
      { text: prompt },
      {
        inline_data: {
          mime_type: mimeType,
          data: base64Audio,
        },
      },
    ],
    temperature: 0.25,
  });

  const interestRaw = String(parsed.interestLevel || 'unknown').toLowerCase();
  const interestLevel: CallAiReview['interestLevel'] =
    interestRaw === 'hot' || interestRaw === 'warm' || interestRaw === 'cold'
      ? interestRaw
      : 'unknown';

  const scoreNum = Math.round(Number(parsed.score) || 5);

  return {
    score: Math.min(10, Math.max(1, scoreNum)),
    interestLevel,
    summary: String(parsed.summary || 'Call analyzed.'),
    positives: Array.isArray(parsed.positives) ? parsed.positives.map(String).slice(0, 6) : [],
    negatives: Array.isArray(parsed.negatives) ? parsed.negatives.map(String).slice(0, 6) : [],
    objections: Array.isArray(parsed.objections)
      ? parsed.objections.slice(0, 5).map((o) => ({
          objection: String(o.objection || ''),
          betterResponse: String(o.betterResponse || ''),
        }))
      : [],
    nextTimeTips: Array.isArray(parsed.nextTimeTips) ? parsed.nextTimeTips.map(String).slice(0, 6) : [],
    suggestedFollowUp: String(parsed.suggestedFollowUp || ''),
    transcript: typeof parsed.transcript === 'string' ? parsed.transcript : undefined,
    model: config.geminiModel,
    analyzedAt: new Date().toISOString(),
  };
}

export async function generateDailyDebrief(params: {
  date: string;
  calls: CallRecord[];
  contacts: Contact[];
  playbook: SalesPlaybook;
}): Promise<DailyDebrief> {
  const byPhone = new Map(
    params.contacts.map((c) => [c.phone.replace(/\D/g, '').slice(-10), c])
  );

  const lines = params.calls.slice(0, 80).map((c, i) => {
    const contact = byPhone.get(c.remoteNumber.replace(/\D/g, '').slice(-10));
    const rev = c.aiReview
      ? `Score ${c.aiReview.score}/10 (${c.aiReview.interestLevel}) | Summary: ${c.aiReview.summary} | Positives: ${c.aiReview.positives.join('; ')} | Negatives: ${c.aiReview.negatives.join('; ')} | Objections: ${c.aiReview.objections.map((o) => `${o.objection} -> ${o.betterResponse}`).join('; ')}`
      : `Status: ${c.status} | Disposition: ${c.disposition || 'None'} | Notes: ${c.notes || 'None'}`;
    return `${i + 1}. ${contact?.name || c.remoteName || c.remoteNumber} (${contact?.company || 'Unknown Practice'}) [${c.direction}, ${c.durationSec}s] — ${rev}`;
  });

  if (lines.length === 0) {
    throw new Error('No calls found for that date to learn from yet.');
  }

  const prompt = `Analyze all outbound/inbound sales calls from ${params.date} for ${params.playbook.productName} and extract concrete, compounding learnings so tomorrow's calls perform better.

CURRENT PLAYBOOK:
${params.playbook.details}
${params.playbook.learnedInsights ? `\nPREVIOUS LEARNINGS:\n${params.playbook.learnedInsights}\n` : ''}

CALLS FROM ${params.date}:
${lines.join('\n')}

Return STRICT JSON:
{
  "headline": "1 crisp sentence summarizing how the day went overall",
  "winningPatterns": ["2-4 things that worked well across calls"],
  "topObjections": [
    { "objection": "recurring objection", "bestResponse": "sharpest rebuttal to use tomorrow", "count": 1 }
  ],
  "improvements": ["2-4 honest adjustments for tomorrow"],
  "playbookAdditions": "Concise 4-8 line bullet list of updated lessons to append to the Sales Playbook so tomorrow's teleprompter uses them automatically"
}`;

  const parsed = await callGeminiJson<Partial<DailyDebrief>>({
    systemInstruction:
      'You are a sharp dental SaaS sales director running a daily end-of-day call debrief. Extract concrete, repeatable patterns from real call logs and reviews — zero fluff.',
    parts: [{ text: prompt }],
    temperature: 0.25,
  });

  return {
    date: params.date,
    totalCallsAnalyzed: params.calls.length,
    headline: String(parsed.headline || `Reviewed ${params.calls.length} calls from ${params.date}.`),
    winningPatterns: Array.isArray(parsed.winningPatterns) ? parsed.winningPatterns.map(String).slice(0, 6) : [],
    topObjections: Array.isArray(parsed.topObjections)
      ? parsed.topObjections.slice(0, 6).map((o) => ({
          objection: String(o.objection || ''),
          bestResponse: String(o.bestResponse || ''),
          count: o.count ? Number(o.count) : undefined,
        }))
      : [],
    improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map(String).slice(0, 6) : [],
    playbookAdditions: String(parsed.playbookAdditions || ''),
    generatedAt: new Date().toISOString(),
  };
}
