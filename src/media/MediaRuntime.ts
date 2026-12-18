/**
 * MediaRuntime — drives real <video>/<audio> elements from the master clock.
 *
 * - Video: the program viewer renders one <video> per visible layer (and hidden ones for clips
 *   about to start) and registers them here by clip id. Each sync() applies planSync().
 * - Audio: one HTMLAudioElement per audio clip, created here, routed through Web Audio:
 *     element → clip GainNode (volume, fades, mute/solo) → master → analyser → speakers
 *   so overlapping tracks are genuinely mixed and the meter reads the real output level.
 *   Without Web Audio it falls back to element.volume (gain clamped to 1).
 *
 * The runtime is created by SimulatorView and is the only code that touches media elements.
 */
import type { EditorDocument, MediaAsset } from '../types/editor';
import { assetUrl } from './assetUrl';
import { resolveAudioVoices, resolveVideoLayers, upcomingClips } from './frameResolver';
import { MediaElementState, planSync, SyncPlan } from './syncPolicy';

interface AudioVoiceNode {
  el: HTMLAudioElement;
  gain: GainNode | null;
  lastUsed: number;
}

type AudioCtor = typeof AudioContext;

export class MediaRuntime {
  private videos = new Map<string, HTMLVideoElement>();
  private voices = new Map<string, AudioVoiceNode>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private meterBuf: Float32Array<ArrayBuffer> | null = null;
  private destroyed = false;

  constructor(private readonly getAsset: (assetId: string) => MediaAsset | undefined) {}

  /** Called from React ref callbacks. */
  registerVideo = (clipId: string, el: HTMLVideoElement | null): void => {
    if (el) {
      el.muted = true; // picture only; sound comes from the audio graph
      el.playsInline = true;
      this.videos.set(clipId, el);
    } else this.videos.delete(clipId);
  };

  /** Create/resume the AudioContext. Must be called from a user gesture (play/keypress). */
  unlockAudio(): void {
    if (this.destroyed) return;
    const Ctor: AudioCtor | undefined = typeof window !== 'undefined'
      ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext)
      : undefined;
    if (!Ctor) return;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      // Route any voices created before unlocking.
      for (const v of this.voices.values()) this.connectVoice(v);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Bring every element in line with the document at timeline time t. */
  sync(doc: EditorDocument, t: number, rate: number): void {
    if (this.destroyed) return;
    const playing = rate !== 0;
    const now = performance.now();

    // Video layers (incl. outgoing dissolve layers) + preloaded upcoming clips.
    const layers = resolveVideoLayers(doc, t);
    const activeVideo = new Set<string>();
    for (const layer of layers) {
      activeVideo.add(layer.clip.id);
      const el = this.videos.get(layer.clip.id);
      if (el) apply(el, planSync(stateOf(el), { sourceTime: layer.sourceTime, playing, rate }));
    }
    for (const c of upcomingClips(doc, t)) {
      const el = this.videos.get(c.id);
      if (el && !activeVideo.has(c.id)) apply(el, planSync(stateOf(el), { sourceTime: c.sourceIn, playing: false, rate: 0 }));
    }
    for (const [id, el] of this.videos) if (!activeVideo.has(id) && !el.paused) el.pause();

    // Audio voices.
    const voices = resolveAudioVoices(doc, t);
    const activeAudio = new Set<string>();
    for (const v of voices) {
      const node = this.voiceFor(v.clip.id, v.clip.assetId);
      if (!node) continue;
      activeAudio.add(v.clip.id);
      node.lastUsed = now;
      this.setGain(node, v.gain);
      apply(node.el, planSync(stateOf(node.el), { sourceTime: v.sourceTime, playing, rate }));
    }
    for (const c of upcomingClips(doc, t)) {
      if (c.kind !== 'audio') continue;
      const node = this.voiceFor(c.id, c.assetId);
      if (node) {
        node.lastUsed = now;
        apply(node.el, planSync(stateOf(node.el), { sourceTime: c.sourceIn, playing: false, rate: 0 }));
      }
    }
    for (const [id, node] of this.voices) {
      if (activeAudio.has(id)) continue;
      if (!node.el.paused) node.el.pause();
      // Release elements that have not been needed for a while (deleted/moved clips).
      if (now - node.lastUsed > 10_000) this.releaseVoice(id);
    }
  }

  /** Output level in dBFS (RMS of the master bus), or -Infinity when silent/unavailable. */
  levelDb(): number {
    if (!this.analyser) return -Infinity;
    if (!this.meterBuf) this.meterBuf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(this.meterBuf);
    let sum = 0;
    for (const s of this.meterBuf) sum += s * s;
    const rms = Math.sqrt(sum / this.meterBuf.length);
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  }

  pauseAll(): void {
    for (const el of this.videos.values()) el.pause();
    for (const v of this.voices.values()) v.el.pause();
  }

  destroy(): void {
    this.destroyed = true;
    this.pauseAll();
    for (const id of [...this.voices.keys()]) this.releaseVoice(id);
    this.videos.clear();
    void this.ctx?.close();
    this.ctx = null;
  }

  private voiceFor(clipId: string, assetId: string): AudioVoiceNode | null {
    const existing = this.voices.get(clipId);
    if (existing) return existing;
    const asset = this.getAsset(assetId);
    if (!asset?.src || typeof Audio === 'undefined') return null;
    const el = new Audio(assetUrl(asset.src));
    el.preload = 'auto';
    const node: AudioVoiceNode = { el, gain: null, lastUsed: performance.now() };
    this.connectVoice(node);
    this.voices.set(clipId, node);
    return node;
  }

  private connectVoice(node: AudioVoiceNode): void {
    if (!this.ctx || !this.master || node.gain) return;
    const source = this.ctx.createMediaElementSource(node.el);
    node.gain = this.ctx.createGain();
    source.connect(node.gain);
    node.gain.connect(this.master);
  }

  private setGain(node: AudioVoiceNode, gain: number): void {
    if (node.gain && this.ctx) node.gain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01);
    else node.el.volume = Math.min(1, Math.max(0, gain));
  }

  private releaseVoice(id: string): void {
    const node = this.voices.get(id);
    if (!node) return;
    node.el.pause();
    node.gain?.disconnect();
    node.el.removeAttribute('src');
    node.el.load();
    this.voices.delete(id);
  }
}

function stateOf(el: HTMLMediaElement): MediaElementState {
  return { currentTime: el.currentTime, paused: el.paused, playbackRate: el.playbackRate, seeking: el.seeking, duration: el.duration };
}

function apply(el: HTMLMediaElement, plan: SyncPlan): void {
  if (plan.playbackRate !== undefined) el.playbackRate = plan.playbackRate;
  if (plan.seekTo !== undefined) {
    // fastSeek is keyframe-only (imprecise); always use exact currentTime seeks.
    el.currentTime = plan.seekTo;
  }
  if (plan.pause) el.pause();
  if (plan.play) {
    const p = el.play();
    // Autoplay can be refused before the first user gesture; the next sync retries.
    if (p) p.catch(() => {});
  }
}
