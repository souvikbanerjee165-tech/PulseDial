import type { RecordingQuality } from '../types';

export interface RecorderFormatInfo {
  mimeType: string;
  baseMime: string;
  ext: 'm4a' | 'webm' | 'ogg';
  codecLabel: string;
  bitrateBps: number;
  isSafariOptimized: boolean;
  approxMbPerHour: number;
}

export interface RecordedAudioResult {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  bitrateBps: number;
  codecLabel: string;
  ext: string;
}

export function isAppleSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|Chrome|Chromium|Edg/.test(ua);
  return isIOS || isSafari;
}

function getBitrateForQuality(quality: RecordingQuality, isAac: boolean): number {
  if (isAac) {
    // AAC-LC on iOS Safari needs slightly higher bitrate than Opus for equivalent voice clarity
    switch (quality) {
      case 'ultra_light':
        return 24_000;
      case 'high':
        return 64_000;
      case 'balanced':
      default:
        return 32_000; // ~240 KB/min (~14.4 MB/hr), crystal clear voice on iPhone 12
    }
  }
  // Opus/WebM excels at speech compression
  switch (quality) {
    case 'ultra_light':
      return 16_000; // ~120 KB/min (~7.2 MB/hr)
    case 'high':
      return 48_000;
    case 'balanced':
    default:
      return 24_000; // ~180 KB/min (~10.8 MB/hr), crisp telephone quality
  }
}

export function selectRecorderFormat(quality: RecordingQuality = 'balanced'): RecorderFormatInfo {
  const safari = isAppleSafari();
  const canCheck = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function';

  // Safari / iPhone 12 natively records & plays AAC in MP4 container (also universally playable on PC/Mac!)
  const candidates = safari
    ? [
        { mime: 'audio/mp4;codecs=mp4a.40.2', base: 'audio/mp4', ext: 'm4a' as const, label: 'AAC', isAac: true },
        { mime: 'audio/mp4', base: 'audio/mp4', ext: 'm4a' as const, label: 'AAC', isAac: true },
        { mime: 'audio/webm;codecs=opus', base: 'audio/webm', ext: 'webm' as const, label: 'Opus', isAac: false },
        { mime: 'audio/webm', base: 'audio/webm', ext: 'webm' as const, label: 'WebM', isAac: false },
      ]
    : [
        { mime: 'audio/webm;codecs=opus', base: 'audio/webm', ext: 'webm' as const, label: 'Opus', isAac: false },
        { mime: 'audio/webm', base: 'audio/webm', ext: 'webm' as const, label: 'WebM', isAac: false },
        { mime: 'audio/ogg;codecs=opus', base: 'audio/ogg', ext: 'ogg' as const, label: 'Opus', isAac: false },
        { mime: 'audio/mp4;codecs=mp4a.40.2', base: 'audio/mp4', ext: 'm4a' as const, label: 'AAC', isAac: true },
        { mime: 'audio/mp4', base: 'audio/mp4', ext: 'm4a' as const, label: 'AAC', isAac: true },
      ];

  const chosen =
    candidates.find((c) => canCheck && MediaRecorder.isTypeSupported(c.mime)) ||
    (safari ? candidates[1] : candidates[0]);

  const bitrateBps = getBitrateForQuality(quality, chosen.isAac);
  const kbps = Math.round(bitrateBps / 1000);
  const approxMbPerHour = Number(((bitrateBps * 3600) / 8 / 1_000_000).toFixed(1));

  return {
    mimeType: chosen.mime,
    baseMime: chosen.base,
    ext: chosen.ext,
    codecLabel: `${chosen.label} ${kbps}kbps`,
    bitrateBps,
    isSafariOptimized: safari && chosen.isAac,
    approxMbPerHour,
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Silent dual-stream call recorder:
 * Passively mixes local mic + remote caller audio tracks into a single mono MediaStreamDestination
 * without touching the <audio> playback element (crucial for iPhone 12 Safari WebRTC stability).
 * Never emits any beep, tone, or announcement to either party.
 */
export class DualStreamCallRecorder {
  private ctx: AudioContext | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private attachedTrackIds = new Set<string>();
  private sourceNodes: MediaStreamAudioSourceNode[] = [];
  private demoMicStream: MediaStream | null = null;
  private format: RecorderFormatInfo;
  private startedAt = 0;
  private stopped = false;

  constructor(quality: RecordingQuality = 'balanced') {
    this.format = selectRecorderFormat(quality);
  }

  get formatInfo(): RecorderFormatInfo {
    return this.format;
  }

  get isActive(): boolean {
    return Boolean(this.recorder && this.recorder.state === 'recording');
  }

  /**
   * Call inside a user gesture (e.g. Call / Answer tap) so iOS Safari unlocks AudioContext immediately.
   */
  static warmAudioContext(existing?: AudioContext | null): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    // NOTE: Do NOT force 16000Hz on iOS Safari — Safari can silence or throw if mismatched to hardware rate.
    const ctx = existing || new Ctx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  async start(params: {
    localStream?: MediaStream | null;
    remoteStream?: MediaStream | null;
    peerConnection?: RTCPeerConnection | null;
    audioContext?: AudioContext | null;
    isDemo?: boolean;
  }): Promise<boolean> {
    if (typeof MediaRecorder === 'undefined') return false;
    if (this.recorder && this.recorder.state === 'recording') return true;

    this.chunks = [];
    this.stopped = false;
    this.attachedTrackIds.clear();
    this.sourceNodes = [];

    const ctx = DualStreamCallRecorder.warmAudioContext(params.audioContext);
    if (!ctx) return false;
    this.ctx = ctx;

    const destination = ctx.createMediaStreamDestination();
    // Mix down both sides cleanly to mono to cut bitrate/storage in half with zero voice-clarity loss
    destination.channelCount = 1;
    destination.channelCountMode = 'explicit';
    this.destination = destination;

    // Attach any currently available local/remote audio tracks
    this.attachTracks({
      localStream: params.localStream,
      remoteStream: params.remoteStream,
      peerConnection: params.peerConnection,
    });

    // In Demo Mode (no real Telnyx peer), record local microphone if permitted so user can test playback end-to-end
    if (params.isDemo && this.attachedTrackIds.size === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            channelCount: 1,
          },
        });
        this.demoMicStream = mic;
        this.attachStream(mic);
      } catch {
        // User denied mic or unavailable in demo; fail silently
        this.cleanup();
        return false;
      }
    }

    const recorderOptions: MediaRecorderOptions = {
      audioBitsPerSecond: this.format.bitrateBps,
    };
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(this.format.mimeType)
    ) {
      recorderOptions.mimeType = this.format.mimeType;
    }

    try {
      this.recorder = new MediaRecorder(destination.stream, recorderOptions);
    } catch {
      try {
        this.recorder = new MediaRecorder(destination.stream);
      } catch {
        this.cleanup();
        return false;
      }
    }

    this.recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.startedAt = Date.now();
    // Flush chunks every 1 second so long calls & mobile Safari stay rock solid
    try {
      this.recorder.start(1000);
    } catch {
      this.recorder.start();
    }
    return true;
  }

  /**
   * Safe to call repeatedly as remote/local tracks become available after call connection.
   */
  attachTracks(params: {
    localStream?: MediaStream | null;
    remoteStream?: MediaStream | null;
    peerConnection?: RTCPeerConnection | null;
  }): void {
    if (!this.ctx || !this.destination || this.stopped) return;

    if (params.localStream) this.attachStream(params.localStream);
    if (params.remoteStream) this.attachStream(params.remoteStream);

    if (params.peerConnection) {
      try {
        for (const receiver of params.peerConnection.getReceivers()) {
          if (receiver.track && receiver.track.kind === 'audio') {
            this.attachTrack(receiver.track);
          }
        }
        for (const sender of params.peerConnection.getSenders()) {
          if (sender.track && sender.track.kind === 'audio') {
            this.attachTrack(sender.track);
          }
        }
      } catch {
        // Ignore RTCPeerConnection inspection errors
      }
    }
  }

  private attachStream(stream: MediaStream): void {
    for (const track of stream.getAudioTracks()) {
      this.attachTrack(track);
    }
  }

  private attachTrack(track: MediaStreamTrack): void {
    if (!this.ctx || !this.destination) return;
    if (track.kind !== 'audio' || track.readyState === 'ended') return;
    if (this.attachedTrackIds.has(track.id)) return;

    try {
      const singleStream = new MediaStream([track]);
      const source = this.ctx.createMediaStreamSource(singleStream);
      const gain = this.ctx.createGain();
      gain.gain.value = 1.0;
      source.connect(gain);
      gain.connect(this.destination);
      this.sourceNodes.push(source);
      this.attachedTrackIds.add(track.id);
    } catch {
      // Ignore duplicate/unsupported track attachment errors
    }
  }

  async stop(): Promise<RecordedAudioResult | null> {
    if (this.stopped) return null;
    this.stopped = true;

    const recorder = this.recorder;
    const durationSec = this.startedAt ? Math.max(1, Math.round((Date.now() - this.startedAt) / 1000)) : 0;

    if (!recorder || recorder.state === 'inactive') {
      this.cleanup();
      return null;
    }

    const blob = await new Promise<Blob | null>((resolve) => {
      const finish = () => {
        const type = recorder.mimeType || this.format.baseMime;
        const result = this.chunks.length > 0 ? new Blob(this.chunks, { type }) : null;
        resolve(result && result.size > 0 ? result : null);
      };
      recorder.addEventListener('stop', finish, { once: true });
      try {
        // Flush any buffered tail audio (important on iOS Safari!)
        if (recorder.state === 'recording' && typeof recorder.requestData === 'function') {
          recorder.requestData();
        }
      } catch {
        // ignore
      }
      try {
        recorder.stop();
      } catch {
        finish();
      }
    });

    const finalMime = (blob?.type || this.format.baseMime).split(';')[0] || this.format.baseMime;
    this.cleanup();

    if (!blob) return null;
    return {
      blob,
      mimeType: finalMime,
      durationSec,
      bitrateBps: this.format.bitrateBps,
      codecLabel: this.format.codecLabel,
      ext: this.format.ext,
    };
  }

  private cleanup(): void {
    for (const node of this.sourceNodes) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.sourceNodes = [];
    this.attachedTrackIds.clear();

    if (this.demoMicStream) {
      this.demoMicStream.getTracks().forEach((t) => t.stop());
      this.demoMicStream = null;
    }

    this.destination = null;
    this.recorder = null;
    this.chunks = [];
    this.ctx = null;
  }
}
