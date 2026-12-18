/**
 * Pure "what is on screen / in the speakers at timeline time t" resolution.
 * The program viewer renders these layers and MediaRuntime syncs media elements to them.
 */
import type { EditorDocument, TimelineClip } from '../types/editor';
import { clipAt, clipEnd, EPS, FRAME } from '../engine/model';

export interface VideoLayer {
  clip: TimelineClip;
  /** Position inside the source media, in seconds. */
  sourceTime: number;
  opacity: number;
  /** 0..1 progress through the clip (drives keyframed motion). */
  progress: number;
  /** 'outgoing' = previous clip continuing under a cross dissolve (uses its tail handle). */
  role: 'active' | 'outgoing';
}

export interface AudioVoice {
  clip: TimelineClip;
  sourceTime: number;
  /** Linear gain after clip volume, fades and track mute/solo. */
  gain: number;
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (g: number) => (g <= 0 ? -Infinity : 20 * Math.log10(g));

const sourceTimeAt = (c: TimelineClip, t: number) => c.sourceIn + (t - c.startTime);

/** Bottom → top. */
export function resolveVideoLayers(doc: EditorDocument, t: number): VideoLayer[] {
  const videoTracks = doc.tracks.filter((tr) => tr.kind === 'video').reverse();
  const layers: VideoLayer[] = [];
  for (const track of videoTracks) {
    const clip = clipAt(doc, track.id, t);
    if (!clip) continue;
    const local = t - clip.startTime;
    let opacity = 1;
    if (clip.transitionIn && local < clip.transitionIn.duration) {
      opacity = Math.min(1, Math.max(0, local / clip.transitionIn.duration));
      const prev = doc.clips.find((c) => c.trackId === track.id && c.kind !== 'title' && Math.abs(clipEnd(c) - clip.startTime) < EPS);
      if (prev && clip.kind !== 'title') {
        // Outgoing shot keeps playing into its handle; hold its last frame if the handle runs out.
        const src = Math.min(sourceTimeAt(prev, t), Math.max(0, prev.maxDuration - FRAME));
        layers.push({ clip: prev, sourceTime: src, opacity: 1, progress: 1, role: 'outgoing' });
      }
    }
    layers.push({ clip, sourceTime: sourceTimeAt(clip, t), opacity, progress: Math.min(1, Math.max(0, local / clip.duration)), role: 'active' });
  }
  return layers;
}

/** Fade envelope (0..1) of a clip at timeline time t. */
export function fadeEnvelope(c: TimelineClip, t: number): number {
  const local = t - c.startTime;
  let g = 1;
  if (c.fadeIn > 0 && local < c.fadeIn) g = Math.min(g, Math.max(0, local / c.fadeIn));
  if (c.fadeOut > 0 && local > c.duration - c.fadeOut) g = Math.min(g, Math.max(0, (c.duration - local) / c.fadeOut));
  return g;
}

export function resolveAudioVoices(doc: EditorDocument, t: number): AudioVoice[] {
  const audioTracks = doc.tracks.filter((tr) => tr.kind === 'audio');
  const anySolo = audioTracks.some((tr) => tr.solo);
  const voices: AudioVoice[] = [];
  for (const track of audioTracks) {
    const clip = clipAt(doc, track.id, t);
    if (!clip) continue;
    const audible = !track.muted && (!anySolo || track.solo) && !clip.muted;
    voices.push({ clip, sourceTime: sourceTimeAt(clip, t), gain: audible ? dbToGain(clip.volumeDb) * fadeEnvelope(clip, t) : 0 });
  }
  return voices;
}

/** Clips that start within `lookahead` seconds after t (preload them so cuts are seamless). */
export function upcomingClips(doc: EditorDocument, t: number, lookahead = 1.5): TimelineClip[] {
  return doc.clips.filter((c) => c.startTime > t + EPS && c.startTime <= t + lookahead && c.kind !== 'title');
}
