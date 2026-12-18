/**
 * React bindings for PlaybackEngine. Components select only what they render so that a 60 fps
 * clock re-renders the playhead/timecode, not the whole editor.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { PlaybackEngine, PlaybackSnapshot } from './PlaybackEngine';

export function usePlaybackSelector<T>(engine: PlaybackEngine, select: (s: PlaybackSnapshot) => T): T {
  const get = useCallback(() => select(engine.getSnapshot()), [engine, select]);
  return useSyncExternalStore(engine.subscribe, get, get);
}

export const selectTime = (s: PlaybackSnapshot) => s.time;
export const selectRate = (s: PlaybackSnapshot) => s.rate;
/** Frame-quantised time: re-renders at most once per timeline frame. */
export const selectFrame = (s: PlaybackSnapshot) => Math.round(s.time * 24);
