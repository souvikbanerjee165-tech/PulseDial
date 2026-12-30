import fs from 'node:fs/promises';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { config } from './config.js';
import type { CallRecord, CallRecordingMeta } from './types.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function sanitizePhoneFolder(rawPhone: string): string {
  const trimmed = (rawPhone || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length > 0) {
    return `${hasPlus ? '+' : ''}${digits}`;
  }
  const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  return safe || 'unknown';
}

export function mimeToExtension(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

export function normalizeAudioMime(mimeType: string, ext: string): string {
  const base = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a' || ext === 'm4a') {
    return 'audio/mp4';
  }
  if (base === 'audio/ogg' || ext === 'ogg') return 'audio/ogg';
  if (base === 'audio/wav' || ext === 'wav') return 'audio/wav';
  return 'audio/webm';
}

export async function ensureRecordingsRoot(): Promise<void> {
  await fs.mkdir(config.recordingsDir, { recursive: true });
}

export async function saveCallRecording(params: {
  call: CallRecord;
  buffer: Buffer;
  mimeType: string;
  durationSec: number;
  bitrateBps?: number;
  codecLabel?: string;
}): Promise<CallRecordingMeta> {
  await ensureRecordingsRoot();

  const startedDate = new Date(params.call.startedAt || Date.now());
  const productFolder = params.call.productId === 'baydispatch' ? 'baydispatch' : 'enamelsoft';
  const dateFolder = `${startedDate.getFullYear()}-${pad2(startedDate.getMonth() + 1)}-${pad2(startedDate.getDate())}`;
  const timePart = `${pad2(startedDate.getHours())}-${pad2(startedDate.getMinutes())}-${pad2(startedDate.getSeconds())}`;
  const phoneFolder = sanitizePhoneFolder(params.call.remoteNumber);
  const ext = mimeToExtension(params.mimeType);
  const cleanMime = normalizeAudioMime(params.mimeType, ext);
  const shortId = params.call.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || Date.now().toString(36);
  const direction = params.call.direction === 'inbound' ? 'inbound' : 'outbound';
  const fileName = `${timePart}_${direction}_${shortId}.${ext}`;
  const relativePath = path.posix.join(productFolder, dateFolder, phoneFolder, fileName);

  const absDir = path.resolve(config.recordingsDir, productFolder, dateFolder, phoneFolder);
  const absFile = path.resolve(absDir, fileName);
  assertInsideRecordingsDir(absFile);

  await fs.mkdir(absDir, { recursive: true });

  // Delete old recording file if re-uploading for the same call
  if (params.call.recording?.relativePath) {
    await deleteRecordingFile(params.call.recording.relativePath);
  }

  await fs.writeFile(absFile, params.buffer);

  return {
    fileName,
    relativePath,
    dateFolder,
    phoneFolder,
    mimeType: cleanMime,
    ext,
    sizeBytes: params.buffer.byteLength,
    durationSec: Math.max(0, Math.round(params.durationSec || params.call.durationSec || 0)),
    bitrateBps: params.bitrateBps ? Math.round(params.bitrateBps) : undefined,
    codecLabel: params.codecLabel || undefined,
    recordedAt: new Date().toISOString(),
  };
}

function assertInsideRecordingsDir(absPath: string): void {
  const root = path.resolve(config.recordingsDir) + path.sep;
  if (!absPath.startsWith(root)) {
    throw new Error('Invalid recording path');
  }
}

export function resolveRecordingPath(relativePath: string): string {
  const safeParts = relativePath.split('/').filter((p) => p && p !== '.' && p !== '..');
  const absFile = path.resolve(config.recordingsDir, ...safeParts);
  assertInsideRecordingsDir(absFile);
  return absFile;
}

export async function deleteRecordingFile(relativePath: string): Promise<void> {
  try {
    const absFile = resolveRecordingPath(relativePath);
    await fs.unlink(absFile);

    // Clean up empty phone, date, and product folders politely (bounded strictly inside recordingsDir)
    const rootDir = path.resolve(config.recordingsDir);
    let curDir = path.dirname(absFile);
    for (let i = 0; i < 3; i += 1) {
      if (path.resolve(curDir) === rootDir || !curDir.startsWith(rootDir + path.sep)) break;
      const entries = await fs.readdir(curDir).catch(() => ['nonempty']);
      if (entries.length !== 0) break;
      await fs.rmdir(curDir).catch(() => {});
      curDir = path.dirname(curDir);
    }
  } catch {
    // Ignore if already deleted
  }
}

// Stream audio with full HTTP 206 byte-range support (required for iPhone Safari playback & seeking!)
export function streamRecordingAudio(
  req: Request,
  res: Response,
  recording: CallRecordingMeta,
  asAttachment = false
): void {
  const absFile = resolveRecordingPath(recording.relativePath);
  if (!existsSync(absFile)) {
    res.status(404).json({ error: 'Recording file not found on disk.' });
    return;
  }

  const stat = statSync(absFile);
  const fileSize = stat.size;
  const contentType = recording.mimeType || normalizeAudioMime('', recording.ext);

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=3600');

  if (asAttachment) {
    const dlName = `${recording.dateFolder}_${recording.phoneFolder}_${recording.fileName}`;
    res.setHeader('Content-Disposition', `attachment; filename="${dlName.replace(/"/g, '')}"`);
  } else {
    res.setHeader('Content-Disposition', 'inline');
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && !asAttachment) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    createReadStream(absFile, { start, end }).pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(fileSize));
  createReadStream(absFile).pipe(res);
}
