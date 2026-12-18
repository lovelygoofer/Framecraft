/** Shared test fixtures: small, explicit documents built from the real media catalog. */
import type { EditorDocument, TimelineClip, TrackId } from '../types/editor';
import { createClipFromAsset } from '../engine/clipFactory';
import { createDocument } from '../engine/model';
import { getAsset } from '../data/mediaAssets';
import { validateDocument } from '../engine/invariants';
import { expect } from 'vitest';

export function clip(assetId: string, trackId: TrackId, start: number, duration: number, extra: Partial<TimelineClip> = {}): TimelineClip {
  return createClipFromAsset(getAsset(assetId), trackId, start, { duration, ...extra });
}

/** Interview (V1) + dialogue (A1), linked, 0–9.5s; music on A2 0–12s; title on V2 1–5s. */
export function interviewDoc(): EditorDocument {
  return createDocument({
    playhead: 0,
    clips: [
      clip('asset-interview', 'V1', 0, 9.5, { id: 'v', linkId: 'L' }),
      clip('asset-dialogue-a1', 'A1', 0, 9.5, { id: 'a', linkId: 'L' }),
      clip('asset-music-bed', 'A2', 0, 12, { id: 'm' }),
      clip('asset-title-lower', 'V2', 1, 4, { id: 't' }),
    ],
  });
}

/** Three back-to-back B-roll clips on V1. */
export function montageDoc(): EditorDocument {
  return createDocument({
    playhead: 0,
    clips: [
      clip('asset-city', 'V1', 0, 4, { id: 'c1' }),
      clip('asset-coffee', 'V1', 4, 4, { id: 'c2', sourceIn: 1 }),
      clip('asset-mountain', 'V1', 8, 4, { id: 'c3' }),
    ],
  });
}

export function expectValid(doc: EditorDocument) {
  expect(validateDocument(doc)).toEqual([]);
}

export const byId = (doc: EditorDocument, id: string) => {
  const c = doc.clips.find((x) => x.id === id);
  if (!c) throw new Error(`no clip ${id}`);
  return c;
};

export const lane = (doc: EditorDocument, track: TrackId) =>
  doc.clips.filter((c) => c.trackId === track).sort((a, b) => a.startTime - b.startTime);

export const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
