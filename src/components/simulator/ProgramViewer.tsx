/**
 * Program viewer: composites the timeline at the playhead using REAL video elements.
 *
 * Which clips are visible (and with what opacity / source time) comes from frameResolver; the
 * elements themselves are positioned by MediaRuntime.sync(). One <video> is mounted per clip
 * that is visible now or starts within the look-ahead window, so cuts don't flash black while
 * the next clip loads.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorDocument, TimelineClip } from '../../types/editor';
import { resolveVideoLayers, upcomingClips, type VideoLayer } from '../../media/frameResolver';
import type { PlaybackEngine } from '../../media/PlaybackEngine';
import type { MediaRuntime } from '../../media/MediaRuntime';
import { selectFrame, selectRate, usePlaybackSelector } from '../../media/usePlayback';
import { assetUrl } from '../../media/assetUrl';
import { getAsset } from '../../data/mediaAssets';
import { FRAME } from '../../engine/model';

interface Props {
  doc: EditorDocument;
  engine: PlaybackEngine;
  runtime: MediaRuntime;
}

function layerStyle(layer: VideoLayer): React.CSSProperties {
  const { clip, progress, opacity } = layer;
  const zoom = clip.keyframes.enabled ? clip.keyframes.startZoom + (clip.keyframes.endZoom - clip.keyframes.startZoom) * progress : clip.transform.zoom;
  const g = clip.grade;
  return {
    transform: `translate(${clip.transform.posX}px, ${clip.transform.posY}px) scale(${zoom}) rotate(${clip.transform.rotation}deg)`,
    clipPath: `inset(0 ${clip.transform.cropRight}% 0 ${clip.transform.cropLeft}%)`,
    opacity,
    filter: `brightness(${1 + g.exposure / 100}) contrast(${1 + g.contrast / 100}) saturate(${1 + g.saturation / 100}) sepia(${g.temperature > 0 ? g.temperature / 100 : 0}) hue-rotate(${g.temperature < 0 ? g.temperature * 0.7 : 0}deg)`,
  };
}

const videoSrc = (clip: TimelineClip) => {
  if (clip.kind !== 'video') return undefined;
  const src = getAssetSafe(clip.assetId)?.src;
  return src ? assetUrl(src) : undefined;
};

function getAssetSafe(id: string) {
  try {
    return getAsset(id);
  } catch {
    return undefined;
  }
}

export function ProgramViewer({ doc, engine, runtime }: Props) {
  const frame = usePlaybackSelector(engine, selectFrame);
  const rate = usePlaybackSelector(engine, selectRate);
  const t = engine.getSnapshot().time;
  const layers = useMemo(() => resolveVideoLayers(doc, t), [doc, t, frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const preload = useMemo(() => upcomingClips(doc, t).filter((c) => c.kind === 'video'), [doc, Math.floor(frame / 6)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mounted <video> elements: visible layers + preloads, keyed by clip id.
  const mounted = new Map<string, { clip: TimelineClip; layer?: VideoLayer; z: number }>();
  layers.forEach((l, i) => {
    if (l.clip.kind === 'video') mounted.set(l.clip.id, { clip: l.clip, layer: l, z: i });
  });
  for (const c of preload) if (!mounted.has(c.id)) mounted.set(c.id, { clip: c, z: -1 });

  // Slave media elements to the clock after every frame / edit / rate change (and after new
  // <video> elements mount, so they are positioned before they become visible).
  useEffect(() => {
    runtime.sync(doc, engine.getTime(), rate);
  });

  const titles = layers.filter((l) => l.clip.kind === 'title');
  const hasPicture = layers.some((l) => l.clip.kind === 'video');

  return (
    <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden" data-testid="program-viewer">
      {!hasPicture && <div className="text-xs font-mono text-[#525866]">TIMELINE GAP · BLACK</div>}
      {[...mounted.values()].map(({ clip, layer, z }) => {
        const src = videoSrc(clip);
        if (!src) return null;
        return (
          <video
            key={clip.id}
            ref={(el) => runtime.registerVideo(clip.id, el)}
            src={`${src}#t=${Math.max(0, clip.sourceIn + FRAME / 2).toFixed(3)}`}
            preload="auto"
            muted
            playsInline
            disablePictureInPicture
            data-clip-id={clip.id}
            className="absolute inset-0 w-full h-full object-contain"
            style={layer ? { ...layerStyle(layer), zIndex: z, visibility: 'visible' } : { visibility: 'hidden' }}
          />
        );
      })}
      {titles.map((l) => (
        <div key={l.clip.id} className="absolute inset-x-8 bottom-8 pointer-events-none" style={{ opacity: l.opacity, zIndex: 50, transform: `translateY(${-(l.clip.titleData?.yOffset ?? 0)}px)` }}>
          <div className="inline-block bg-black/75 backdrop-blur-sm border border-white/15 px-4 py-2.5 rounded">
            <div className="font-semibold text-white leading-tight" style={{ fontFamily: 'var(--font-display)', fontSize: `${l.clip.titleData?.fontSize ?? 24}px` }}>
              {l.clip.titleData?.headline}
            </div>
            {l.clip.titleData?.subtitle && <div className="text-xs text-[#D1D5DB] mt-0.5">{l.clip.titleData.subtitle}</div>}
          </div>
        </div>
      ))}
      <AudioMeter runtime={runtime} />
    </div>
  );
}

/** Peak-hold meter driven by the real Web Audio master bus. */
function AudioMeter({ runtime }: { runtime: MediaRuntime }) {
  const [db, setDb] = useState(-Infinity);
  const peak = useRef({ db: -Infinity, at: 0 });
  useEffect(() => {
    let id = 0;
    let last = 0;
    const loop = (now: number) => {
      id = requestAnimationFrame(loop);
      if (now - last < 50) return; // 20 Hz is plenty for a meter
      last = now;
      const level = runtime.levelDb();
      if (level > peak.current.db || now - peak.current.at > 1200) peak.current = { db: level, at: now };
      setDb(level);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [runtime]);
  const pct = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, ((v + 60) / 60) * 100)) : 0);
  const color = db > -6 ? '#EF4444' : db > -18 ? '#F59E0B' : '#22C55E';
  return (
    <div
      className="absolute right-2.5 top-3 bottom-3 w-3 bg-[#111214]/80 border border-[#2B2F37] rounded-sm p-0.5 flex flex-col justify-end z-[60]"
      title={`Master level ${Number.isFinite(db) ? db.toFixed(1) : '-∞'} dBFS`}
      role="meter"
      aria-label="Master audio level"
      aria-valuemin={-60}
      aria-valuemax={0}
      aria-valuenow={Number.isFinite(db) ? Math.round(db) : -60}
    >
      <div className="absolute left-0.5 right-0.5 h-px bg-white/70" style={{ bottom: `${pct(peak.current.db)}%` }} />
      <div className="w-full rounded-xs" style={{ height: `${pct(db)}%`, background: color }} />
    </div>
  );
}
