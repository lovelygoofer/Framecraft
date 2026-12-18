/**
 * PlaybackEngine — the timeline's master clock (single source of truth for the playhead).
 *
 * Time advances from a monotonic clock (performance.now), not from media elements, so the
 * playhead never depends on decode speed; media elements are slaved to it (see MediaRuntime).
 * Supports J/K/L shuttle rates (negative = reverse). Framework-agnostic: React subscribes via
 * useSyncExternalStore (see usePlayback.ts).
 */
import type { TransportControls } from '../commands/registry';

export interface PlaybackSnapshot {
  time: number;
  rate: number; // 0 = paused
}

export interface PlaybackEngineOptions {
  now?: () => number;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
}

type Listener = () => void;

export class PlaybackEngine implements TransportControls {
  private anchorTime = 0;
  private anchorNow = 0;
  private rate = 0;
  private duration = 0;
  private frameId: number | null = null;
  private listeners = new Set<Listener>();
  private snapshot: PlaybackSnapshot = { time: 0, rate: 0 };
  private readonly now: () => number;
  private readonly requestFrame: (cb: () => void) => number;
  private readonly cancelFrame: (id: number) => void;

  constructor(opts: PlaybackEngineOptions = {}) {
    this.now = opts.now ?? (() => performance.now());
    this.requestFrame = opts.requestFrame ?? ((cb) => requestAnimationFrame(cb));
    this.cancelFrame = opts.cancelFrame ?? ((id) => cancelAnimationFrame(id));
  }

  /** Length of the timeline; forward playback stops here. */
  setDuration(seconds: number): void {
    this.duration = Math.max(0, seconds);
  }

  getTime(): number {
    if (this.rate === 0) return this.anchorTime;
    const t = this.anchorTime + ((this.now() - this.anchorNow) / 1000) * this.rate;
    return Math.min(Math.max(0, t), this.rate > 0 ? Math.max(this.duration, this.anchorTime) : Infinity);
  }

  getRate(): number {
    return this.rate;
  }

  isPlaying(): boolean {
    return this.rate !== 0;
  }

  play(rate = 1): void {
    if (rate === 0) return this.pause();
    let t = this.getTime();
    if (rate > 0 && t >= this.duration - 1e-3) t = 0; // play from the start when parked at the end
    this.anchorTime = t;
    this.anchorNow = this.now();
    this.rate = rate;
    this.ensureLoop();
    this.emit();
  }

  pause(): void {
    if (this.rate === 0) return;
    this.anchorTime = this.getTime();
    this.rate = 0;
    this.stopLoop();
    this.emit();
  }

  togglePlay(): void {
    if (this.rate === 0) this.play(1);
    else this.pause();
  }

  seek(time: number): void {
    this.anchorTime = Math.max(0, time);
    this.anchorNow = this.now();
    this.emit();
  }

  /** Advance the clock; stops at either end. Called every animation frame while playing. */
  tick(): void {
    const t = this.getTime();
    if (this.rate > 0 && t >= this.duration && this.duration > 0) {
      this.anchorTime = this.duration;
      this.rate = 0;
      this.stopLoop();
    } else if (this.rate < 0 && t <= 0) {
      this.anchorTime = 0;
      this.rate = 0;
      this.stopLoop();
    }
    this.emit();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PlaybackSnapshot => this.snapshot;

  destroy(): void {
    this.stopLoop();
    this.listeners.clear();
  }

  private emit(): void {
    const time = this.getTime();
    if (time !== this.snapshot.time || this.rate !== this.snapshot.rate) this.snapshot = { time, rate: this.rate };
    for (const l of [...this.listeners]) l();
  }

  private ensureLoop(): void {
    if (this.frameId !== null) return;
    const loop = () => {
      this.frameId = null;
      this.tick();
      if (this.rate !== 0) this.frameId = this.requestFrame(loop);
    };
    this.frameId = this.requestFrame(loop);
  }

  private stopLoop(): void {
    if (this.frameId !== null) this.cancelFrame(this.frameId);
    this.frameId = null;
  }
}
