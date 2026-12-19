/**
 * Timeline view. Purely presentational: it renders the document and reports pointer gestures.
 * All editing logic (snapping, linked moves, trim limits, overwrite on drop, undo grouping) lives
 * in the editor reducer — this component sends begin/update/end with RAW pointer values.
 */
import React, { useRef, useState } from 'react';
import { Headphones, Link2, Lock, Unlock, VolumeX } from 'lucide-react';
import type { EditorDocument, EditorViewState, TimelineClip, TrackId } from '../../types/editor';
import type { TrimEdge } from '../../engine/operations';
import { clipEnd, quantize, sequenceEnd } from '../../engine/model';
import { formatTimecode } from '../../utils/timecode';
import type { PlaybackEngine } from '../../media/PlaybackEngine';
import { selectTime, usePlaybackSelector } from '../../media/usePlayback';

export interface TimelineTrackAreaProps {
  doc: EditorDocument;
  view: EditorViewState;
  engine: PlaybackEngine;
  onScrub: (time: number) => void;
  onSelectClip: (clipId: string | null, additive: boolean) => void;
  /** Begin a drag of `clipId`; pass `clipIds` (e.g. the selection) to drag a group. */
  onMoveBegin: (clipId: string, clipIds?: string[]) => void;
  onMoveUpdate: (rawDelta: number) => void;
  onTrimBegin: (clipId: string, edge: TrimEdge) => void;
  onTrimUpdate: (rawEdgeTime: number) => void;
  onGestureEnd: () => void;
  onGestureCancel: () => void;
  onBladeAt: (clipId: string, time: number) => void;
  onToggleTrackFlag: (trackId: TrackId, flag: 'muted' | 'solo' | 'locked') => void;
}

type Drag =
  | { type: 'playhead' }
  | { type: 'move'; startX: number; moved: boolean }
  | { type: 'trim'; startX: number; origEdge: number };

const DRAG_THRESHOLD_PX = 3;

const MARKER_COLORS: Record<string, string> = { amber: '#F59E0B', emerald: '#10B981', coral: '#E5734A', blue: '#38BDF8' };

export function TimelineTrackArea(props: TimelineTrackAreaProps) {
  const { doc, view, engine } = props;
  const { zoomPxPerSec: zoom, activeTool } = view;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [bladeX, setBladeX] = useState<number | null>(null);

  const timelineSeconds = Math.max(22, Math.ceil(sequenceEnd(doc) + 4));
  const totalWidth = timelineSeconds * zoom;

  const clientXToTime = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, quantize((clientX - rect.left + el.scrollLeft) / zoom));
  };

  const capture = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic events */
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (activeTool === 'blade' && scrollRef.current) {
      const rect = scrollRef.current.getBoundingClientRect();
      setBladeX(e.clientX - rect.left + scrollRef.current.scrollLeft);
    } else if (bladeX !== null) setBladeX(null);
    if (!drag) return;
    if (drag.type === 'playhead') return props.onScrub(clientXToTime(e.clientX));
    const dx = e.clientX - drag.startX;
    if (drag.type === 'move') {
      if (!drag.moved && Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      props.onMoveUpdate(dx / zoom);
    } else props.onTrimUpdate(drag.origEdge + dx / zoom);
  };

  const endDrag = () => {
    if (!drag) return;
    if (drag.type !== 'playhead') props.onGestureEnd();
    setDrag(null);
  };

  const tickStep = zoom >= 60 ? 1 : zoom >= 30 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= timelineSeconds; s += tickStep) ticks.push(s);

  const beginTrim = (e: React.PointerEvent, clip: TimelineClip, edge: TrimEdge) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    capture(e);
    props.onSelectClip(clip.id, false);
    props.onTrimBegin(clip.id, edge);
    setDrag({ type: 'trim', startX: e.clientX, origEdge: edge === 'left' ? clip.startTime : clipEnd(clip) });
  };

  return (
    <div
      className="flex-1 flex bg-[#141619] border-t border-[#262930] overflow-hidden select-none"
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={() => {
        if (drag && drag.type !== 'playhead') props.onGestureCancel();
        setDrag(null);
      }}
      onLostPointerCapture={endDrag}
    >
      {/* Track headers */}
      <div className="w-40 shrink-0 border-r border-[#262930] bg-[#181A1E] flex flex-col">
        <div className="h-7 border-b border-[#262930] px-3 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#8B929E]">
          <span>Tracks</span>
          <span>24 fps</span>
        </div>
        <div className="flex-1 flex flex-col divide-y divide-[#22252C]">
          {doc.tracks.map((track) => (
            <div key={track.id} className="h-14 px-2.5 flex items-center justify-between gap-1 bg-[#181A1E]">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-6 text-center py-0.5 rounded text-[11px] font-mono font-semibold ${track.kind === 'video' ? 'bg-[#213347] text-[#7CC4FA]' : 'bg-[#1D352B] text-[#6EE7B7]'}`}>
                  {track.id}
                </span>
                <span className="text-[11px] text-[#9AA1AC] truncate">{track.label}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {track.kind === 'audio' && (
                  <>
                    <button type="button" onClick={() => props.onToggleTrackFlag(track.id, 'solo')} title="Solo track" aria-pressed={track.solo}
                      className={`p-1 rounded text-[10px] cursor-pointer ${track.solo ? 'bg-[#EAB308] text-[#111214]' : 'text-[#6B7280] hover:text-[#D1D5DB]'}`}>
                      <Headphones className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => props.onToggleTrackFlag(track.id, 'muted')} title="Mute track" aria-pressed={track.muted}
                      className={`p-1 rounded text-[10px] cursor-pointer ${track.muted ? 'bg-[#EF4444] text-white' : 'text-[#6B7280] hover:text-[#D1D5DB]'}`}>
                      <VolumeX className="w-3 h-3" />
                    </button>
                  </>
                )}
                <button type="button" onClick={() => props.onToggleTrackFlag(track.id, 'locked')} title={track.locked ? 'Unlock track' : 'Lock track'} aria-pressed={track.locked}
                  className={`p-1 rounded cursor-pointer ${track.locked ? 'text-[#E5734A]' : 'text-[#6B7280] hover:text-[#D1D5DB]'}`}>
                  {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Timeline canvas */}
      <div ref={scrollRef} className={`flex-1 overflow-x-auto overflow-y-hidden studio-scroll relative bg-[#121417] ${activeTool === 'blade' ? 'cursor-crosshair' : ''}`}>
        <div className="relative min-h-full" style={{ width: `${totalWidth}px` }}>
          {/* Ruler */}
          <div
            className="h-7 border-b border-[#262930] bg-[#181A1E] relative cursor-pointer"
            onPointerDown={(e) => {
              e.stopPropagation();
              capture(e);
              props.onScrub(clientXToTime(e.clientX));
              setDrag({ type: 'playhead' });
            }}
          >
            {ticks.map((sec) => (
              <div key={sec} className="absolute top-0 bottom-0 border-l border-[#2B2F37] pl-1 text-[10px] font-mono tabular-nums text-[#7A818E] flex items-center" style={{ left: `${sec * zoom}px` }}>
                {formatTimecode(sec).slice(3, 8)}
              </div>
            ))}
            {doc.inPoint !== null && (
              <div className="absolute top-0 h-full w-0 border-l-2 border-[#38BDF8] pointer-events-none" style={{ left: `${doc.inPoint * zoom}px` }} title="In" />
            )}
            {doc.outPoint !== null && (
              <div className="absolute top-0 h-full w-0 border-l-2 border-[#38BDF8] pointer-events-none" style={{ left: `${doc.outPoint * zoom}px` }} title="Out" />
            )}
            {doc.inPoint !== null && doc.outPoint !== null && doc.outPoint > doc.inPoint && (
              <div className="absolute top-0 h-1.5 bg-[#38BDF8]/80 pointer-events-none" style={{ left: `${doc.inPoint * zoom}px`, width: `${(doc.outPoint - doc.inPoint) * zoom}px` }} />
            )}
            {doc.markers.map((m) => (
              <div key={m.id} title={`${m.label} (${formatTimecode(m.time)})`} className="absolute top-1 -translate-x-1/2 z-10 pointer-events-none" style={{ left: `${m.time * zoom}px` }}>
                <div className="w-2.5 h-3.5 rounded-t-sm" style={{ background: MARKER_COLORS[m.color] ?? MARKER_COLORS.blue, clipPath: 'polygon(0 0, 100% 0, 100% 65%, 50% 100%, 0 65%)' }} />
              </div>
            ))}
          </div>

          {/* Lanes */}
          <div className="divide-y divide-[#1E2127]" onPointerDown={() => props.onSelectClip(null, false)}>
            {doc.tracks.map((track) => (
              <div key={track.id} className={`h-14 relative ${track.locked ? 'bg-[repeating-linear-gradient(135deg,#121417_0_6px,#16181c_6px_12px)]' : 'bg-[#121417]'}`}>
                {doc.clips.filter((c) => c.trackId === track.id).map((clip) => (
                  <ClipBlock
                    key={clip.id}
                    clip={clip}
                    zoom={zoom}
                    selected={doc.selectedClipIds.includes(clip.id)}
                    locked={track.locked}
                    muted={track.muted}
                    tool={activeTool}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (e.button !== 0 || track.locked) return;
                      if (activeTool === 'blade') return props.onBladeAt(clip.id, clientXToTime(e.clientX));
                      capture(e);
                      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
                      props.onSelectClip(clip.id, additive);
                      if (additive) return;
                      props.onMoveBegin(clip.id);
                      setDrag({ type: 'move', startX: e.clientX, moved: false });
                    }}
                    onTrimStart={(e) => beginTrim(e, clip, 'left')}
                    onTrimEnd={(e) => beginTrim(e, clip, 'right')}
                  />
                ))}
              </div>
            ))}
          </div>

          {activeTool === 'blade' && bladeX !== null && (
            <div className="absolute top-7 bottom-0 w-px bg-[#FBBF24] pointer-events-none z-20" style={{ left: `${bladeX}px` }} />
          )}
          <Playhead engine={engine} zoom={zoom} />
        </div>
      </div>
    </div>
  );
}

/** Subscribes to the clock on its own so playback re-renders only this line. */
function Playhead({ engine, zoom }: { engine: PlaybackEngine; zoom: number }) {
  const t = usePlaybackSelector(engine, selectTime);
  return (
    <div className="absolute top-0 bottom-0 w-[1.5px] bg-[#E5734A] pointer-events-none z-30" style={{ transform: `translateX(${t * zoom}px)` }}>
      <div className="w-3 h-3.5 -translate-x-[5.5px] bg-[#E5734A]" style={{ clipPath: 'polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)' }} />
    </div>
  );
}

interface ClipBlockProps {
  clip: TimelineClip;
  zoom: number;
  selected: boolean;
  locked: boolean;
  muted: boolean;
  tool: EditorViewState['activeTool'];
  onPointerDown: (e: React.PointerEvent) => void;
  onTrimStart: (e: React.PointerEvent) => void;
  onTrimEnd: (e: React.PointerEvent) => void;
}

const ClipBlock = React.memo(function ClipBlock({ clip, zoom, selected, locked, muted, tool, onPointerDown, onTrimStart, onTrimEnd }: ClipBlockProps) {
  const colors = clip.kind === 'title' ? 'bg-[#3B2A1E] border-[#D97706]' : clip.kind === 'audio' ? 'bg-[#173329] border-[#10B981]' : 'bg-[#1B2C3E] border-[#3B82F6]';
  const width = Math.max(4, clip.duration * zoom);
  const showHandles = tool !== 'blade' && !locked;
  return (
    <div
      onPointerDown={onPointerDown}
      data-clip-id={clip.id}
      title={`${clip.name} · ${formatTimecode(clip.startTime)} – ${formatTimecode(clipEnd(clip))} · src ${clip.sourceIn.toFixed(2)}s`}
      className={`absolute top-1.5 bottom-1.5 rounded border overflow-hidden flex flex-col justify-between ${colors} ${
        selected ? 'ring-2 ring-[#E5734A] border-[#E5734A] z-10' : 'opacity-95 hover:brightness-110'
      } ${muted ? 'opacity-45' : ''} ${tool === 'blade' ? 'cursor-crosshair' : locked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}`}
      style={{ left: `${clip.startTime * zoom}px`, width: `${width}px` }}
    >
      <div className="px-1.5 py-0.5 flex items-center justify-between gap-1 bg-black/35 text-[10px] text-[#F3F4F6] truncate pointer-events-none">
        <span className="truncate font-medium flex items-center gap-1">
          {clip.linkId && <Link2 className="w-2.5 h-2.5 shrink-0 text-[#C4C9D4]" aria-label="linked" />}
          {clip.name}
        </span>
        <span className="font-mono tabular-nums text-[#C4C9D4] shrink-0">{clip.duration.toFixed(2)}s</span>
      </div>

      {clip.kind === 'video' && clip.thumbnail && (
        <div className="flex-1 flex overflow-hidden opacity-75 pointer-events-none">
          <img src={clip.thumbnail} alt="" className="h-full w-16 object-cover shrink-0 border-r border-black/30" draggable={false} />
          <div className="flex-1 bg-gradient-to-r from-black/20 to-transparent" />
        </div>
      )}
      {clip.kind === 'audio' && (
        <div className="flex-1 flex items-end gap-[2px] px-1 pb-1 pointer-events-none">
          {(clip.waveformSeed ?? [0.4, 0.7, 0.5, 0.8, 0.6]).map((amp, i) => {
            const scale = clip.muted ? 0.1 : Math.max(0.15, Math.min(1.3, (clip.volumeDb + 36) / 36));
            return <span key={i} className="flex-1 bg-[#34D399]/80 rounded-t-[1px]" style={{ height: `${Math.min(95, Math.max(10, amp * scale * 100))}%` }} />;
          })}
        </div>
      )}
      {clip.kind === 'title' && (
        <div className="flex-1 px-2 flex items-center text-[10px] text-[#FCD34D] truncate pointer-events-none">T · {clip.titleData?.headline ?? 'Title'}</div>
      )}

      {clip.fadeIn > 0 && (
        <div className="absolute left-0 top-0 bottom-0 pointer-events-none bg-gradient-to-r from-black/50 to-transparent" style={{ width: `${clip.fadeIn * zoom}px` }} />
      )}
      {clip.fadeOut > 0 && (
        <div className="absolute right-0 top-0 bottom-0 pointer-events-none bg-gradient-to-l from-black/50 to-transparent" style={{ width: `${clip.fadeOut * zoom}px` }} />
      )}
      {clip.transitionIn && (
        <div
          title={`Cross dissolve (${clip.transitionIn.duration.toFixed(2)}s)`}
          className="absolute left-0 top-0 bottom-0 bg-[#E5734A]/40 border-r border-[#E5734A] pointer-events-none"
          style={{ width: `${Math.max(6, clip.transitionIn.duration * zoom)}px` }}
        />
      )}
      {showHandles && (
        <>
          <div onPointerDown={onTrimStart} title="Drag to trim start" className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#E5734A]/80" />
          <div onPointerDown={onTrimEnd} title="Drag to trim end" className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#E5734A]/80" />
        </>
      )}
    </div>
  );
});
