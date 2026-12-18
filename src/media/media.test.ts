import { describe, expect, it } from 'vitest';
import { PlaybackEngine } from './PlaybackEngine';
import { dbToGain, fadeEnvelope, resolveAudioVoices, resolveVideoLayers, upcomingClips } from './frameResolver';
import { DRIFT_TOLERANCE, planSync } from './syncPolicy';
import { clip, interviewDoc, montageDoc } from '../test/fixtures';
import { createDocument, FRAME } from '../engine/model';
import { assetUrl } from './assetUrl';
import { MEDIA_ASSETS } from '../data/mediaAssets';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

function fakeClock() {
  let now = 0;
  const frames: (() => void)[] = [];
  const engine = new PlaybackEngine({ now: () => now, requestFrame: (cb) => frames.push(cb), cancelFrame: () => {} });
  return {
    engine,
    advance(ms: number) {
      now += ms;
      const cbs = frames.splice(0);
      cbs.forEach((cb) => cb());
    },
  };
}

describe('PlaybackEngine (master clock)', () => {
  it('advances in real time at the shuttle rate and stops at the end', () => {
    const { engine, advance } = fakeClock();
    engine.setDuration(2);
    engine.play(1);
    advance(500);
    expect(engine.getTime()).toBeCloseTo(0.5);
    engine.play(2);
    advance(500);
    expect(engine.getTime()).toBeCloseTo(1.5);
    advance(1000);
    expect(engine.getTime()).toBe(2);
    expect(engine.isPlaying()).toBe(false);
  });

  it('reverse playback stops at zero; seek while playing re-anchors', () => {
    const { engine, advance } = fakeClock();
    engine.setDuration(10);
    engine.seek(1);
    engine.play(-1);
    advance(400);
    expect(engine.getTime()).toBeCloseTo(0.6);
    engine.seek(5);
    advance(200);
    expect(engine.getTime()).toBeCloseTo(4.8);
    advance(5000);
    expect(engine.getTime()).toBe(0);
    expect(engine.getRate()).toBe(0);
  });

  it('pausing freezes time and notifies subscribers; play at the end restarts', () => {
    const { engine, advance } = fakeClock();
    engine.setDuration(3);
    let calls = 0;
    engine.subscribe(() => calls++);
    engine.play();
    advance(1000);
    engine.pause();
    const t = engine.getTime();
    advance(1000);
    expect(engine.getTime()).toBe(t);
    expect(calls).toBeGreaterThan(2);
    engine.seek(3);
    engine.play();
    expect(engine.getTime()).toBe(0);
  });
});

describe('frame resolution', () => {
  it('maps timeline time to source time for every visible layer, bottom to top', () => {
    const doc = interviewDoc();
    const layers = resolveVideoLayers(doc, 2);
    expect(layers.map((l) => [l.clip.id, l.sourceTime])).toEqual([['v', 2], ['t', 1]]);
    expect(resolveVideoLayers(montageDoc(), 5).map((l) => [l.clip.id, l.sourceTime])).toEqual([['c2', 2]]); // sourceIn 1 + 1s
  });

  it('cross dissolve shows the outgoing clip underneath with rising opacity on the incoming one', () => {
    const doc = createDocument({
      playhead: 0,
      clips: [clip('asset-city', 'V1', 0, 4, { id: 'a' }), clip('asset-coffee', 'V1', 4, 4, { id: 'b', transitionIn: { type: 'cross-dissolve', duration: 1 } })],
    });
    const mid = resolveVideoLayers(doc, 4.5);
    expect(mid.map((l) => [l.clip.id, l.role, l.opacity])).toEqual([['a', 'outgoing', 1], ['b', 'active', 0.5]]);
    expect(mid[0].sourceTime).toBeCloseTo(4.5); // tail handle of the outgoing shot
    expect(resolveVideoLayers(doc, 5.5).map((l) => l.clip.id)).toEqual(['b']);
  });

  it('mixes audio with clip gain, fades, mute and solo', () => {
    const doc = interviewDoc();
    doc.clips = doc.clips.map((c) => (c.id === 'm' ? { ...c, volumeDb: -6, fadeIn: 2 } : c));
    const at1 = resolveAudioVoices(doc, 1);
    const m = at1.find((v) => v.clip.id === 'm')!;
    expect(m.gain).toBeCloseTo(dbToGain(-6) * 0.5);
    expect(at1.find((v) => v.clip.id === 'a')!.gain).toBeCloseTo(1);
    const muted = { ...doc, tracks: doc.tracks.map((t) => (t.id === 'A1' ? { ...t, muted: true } : t)) };
    expect(resolveAudioVoices(muted, 1).find((v) => v.clip.id === 'a')!.gain).toBe(0);
    const solo = { ...doc, tracks: doc.tracks.map((t) => (t.id === 'A2' ? { ...t, solo: true } : t)) };
    expect(resolveAudioVoices(solo, 3).map((v) => [v.clip.id, v.gain > 0])).toEqual([['a', false], ['m', true]]);
  });

  it('fade envelope ramps in and out', () => {
    const c = clip('asset-music-bed', 'A2', 0, 10, { fadeIn: 2, fadeOut: 4 });
    expect([fadeEnvelope(c, 0), fadeEnvelope(c, 1), fadeEnvelope(c, 5), fadeEnvelope(c, 8), fadeEnvelope(c, 10)]).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it('lists clips that are about to start for preloading', () => {
    expect(upcomingClips(montageDoc(), 3.2).map((c) => c.id)).toEqual(['c2']);
  });
});

describe('media element sync policy', () => {
  const el = (p: Partial<Parameters<typeof planSync>[0]> = {}) => ({ currentTime: 0, paused: true, playbackRate: 1, seeking: false, duration: 10, ...p });

  it('plays natively and only re-seeks on real drift', () => {
    expect(planSync(el({ currentTime: 2 }), { sourceTime: 2.05, playing: true, rate: 1 })).toEqual({ play: true });
    expect(planSync(el({ currentTime: 2, paused: false }), { sourceTime: 2 + DRIFT_TOLERANCE + 0.1, playing: true, rate: 1 })).toEqual({ seekTo: 2 + DRIFT_TOLERANCE + 0.1 });
    expect(planSync(el({ currentTime: 2, paused: false }), { sourceTime: 2, playing: true, rate: 2 })).toEqual({ playbackRate: 2 });
  });

  it('pauses and frame-accurately seeks when paused, scrubbing or in reverse', () => {
    expect(planSync(el({ currentTime: 2, paused: false }), { sourceTime: 3, playing: false, rate: 0 })).toEqual({ pause: true, seekTo: 3 });
    expect(planSync(el({ currentTime: 3 }), { sourceTime: 3 + FRAME / 4, playing: false, rate: 0 })).toEqual({});
    expect(planSync(el({ currentTime: 3, paused: false }), { sourceTime: 2.9, playing: true, rate: -1 })).toEqual({ pause: true, seekTo: 2.9 });
  });

  it('never seeks during an in-flight seek and clamps to media duration', () => {
    expect(planSync(el({ seeking: true }), { sourceTime: 5, playing: false, rate: 0 })).toEqual({});
    expect(planSync(el({ duration: 4 }), { sourceTime: 9, playing: false, rate: 0 }).seekTo).toBeCloseTo(4 - 1e-3);
  });
});

describe('media catalog', () => {
  it('every non-title asset has a real media file on disk', () => {
    for (const a of MEDIA_ASSETS) {
      if (a.kind === 'title') {
        expect(a.src).toBeUndefined();
        continue;
      }
      expect(a.src, a.id).toBeDefined();
      expect(existsSync(resolve(__dirname, '../../public', a.src!)), a.src).toBe(true);
    }
  });

  it('builds base-relative URLs', () => {
    expect(assetUrl('media/x.mp4')).toBe('/media/x.mp4');
    expect(assetUrl('/media/x.mp4')).toBe('/media/x.mp4');
  });
});
