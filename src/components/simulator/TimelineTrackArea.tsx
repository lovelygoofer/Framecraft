/**
 * Timeline view. Purely presentational: it renders the document and reports pointer gestures.
 * All editing logic (snapping, linked moves, trim limits, overwrite on drop, undo grouping) lives
 * in the editor reducer — this component sends begin/update/end with RAW pointer values.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  primaryClipId?: string | null;
  onFocusClip?: (clipId: string) => void;
  onScrub: (time: number) => void;
  onSelectClip: (clipId: string | null, additive: boolean) => void;
  /** Begin a drag of `clipId`. The reducer drags the whole selection when `clipId` is selected; `clipIds` overrides the set. */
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
  | { type: 'move'; clipId: string; startX: number; moved: boolean; collapseOnClick: boolean }
  | { type: 'trim'; clipId: string; startX: number; origEdge: number };

const DRAG_THRESHOLD_PX = 3;

const MARKER_COLORS: Record<string, string> = { amber: '#F59E0B', emerald: '#10B981', coral: '#E5734A', blue: '#38BDF8' };

export function TimelineTrackArea(props: TimelineTrackAreaProps) {
  const { doc, view, engine, primaryClipId = null } = props;
  const { zoomPxPerSec: zoom, activeTool } = view;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const captureRef = useRef<{ el: Element; pointerId: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const [bladeX, setBladeX] = useState<number | null>(null);

  const propsRef = useRef(props);
  propsRef.current = props;

  const timelineSeconds = Math.max(22, Math.ceil(sequenceEnd(doc) + 4));
  const totalWidth = timelineSeconds * zoom;

  const selectedLinkIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of doc.clips) {
      if (c.linkId && doc.selectedClipIds.includes(c.id)) ids.add(c.linkId);
    }
    return ids;
  }, [doc.clips, doc.selectedClipIds]);

  const clientXToTime = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, quantize((clientX - rect.left + el.scrollLeft) / zoom));
  };

  const releaseCapture = useCallback(() => {
    const active = captureRef.current;
    if (!active) return;
    captureRef.current = null;
    try {
      if (active.el.hasPointerCapture?.(active.pointerId)) {
        active.el.releasePointerCapture(active.pointerId);
      }
    } catch {
      /* synthetic events or detached element */
    }
  }, []);

  const capture = (e: React.PointerEvent) => {
    const el = e.currentTarget as Element;
    try {
      el.setPointerCapture?.(e.pointerId);
      captureRef.current = { el, pointerId: e.pointerId };
    } catch {
      /* synthetic events */
    }
  };

  const endDrag = useCallback(() => {
    const current = dragRef.current;
    if (!current) return;
    dragRef.current = null;
    setDrag(null);
    releaseCapture();
    if (current.type !== 'playhead') propsRef.current.onGestureEnd();
    if (current.type === 'move' && !current.moved && current.collapseOnClick) {
      propsRef.current.onSelectClip(current.clipId, false);
    }
  }, [releaseCapture]);

  const cancelDrag = useCallback(() => {
    const current = dragRef.current;
    if (!current) return;
    dragRef.current = null;
    setDrag(null);
    setBladeX(null);
    releaseCapture();
    if (current.type !== 'playhead') propsRef.current.onGestureCancel();
  }, [releaseCapture]);

  useEffect(() => {
    if (!drag) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelDrag();
      }
    };
    const onWindowBlur = () => cancelDrag();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [drag, cancelDrag]);

  const onPointerMove = (e: React.PointerEvent) => {
    if (activeTool === 'blade' && scrollRef.current) {
      const rect = scrollRef.current.getBoundingClientRect();
      setBladeX(e.clientX - rect.left + scrollRef.current.scrollLeft);
    } else if (bladeX !== null) setBladeX(null);
    const current = dragRef.current;
    if (!current) return;
    if (current.type === 'playhead') return props.onScrub(clientXToTime(e.clientX));
    const dx = e.clientX - current.startX;
    if (current.type === 'move') {
      if (!current.moved && Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      if (!current.moved) {
        const next: Drag = { ...current, moved: true };
        dragRef.current = next;
        setDrag(next);
      }
      props.onMoveUpdate(dx / zoom);
    } else props.onTrimUpdate(current.origEdge + dx / zoom);
  };

  const tickStep = zoom >= 60 ? 1 : zoom >= 30 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= timelineSeconds; s += tickStep) ticks.push(s);

  const beginTrim = (e: React.PointerEvent, clip: TimelineClip, edge: TrimEdge) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    capture(e);
    if (doc.selectedClipIds.includes(clip.id)) {
      props.onFocusClip?.(clip.id);
    } else {
      props.onSelectClip(clip.id, false);
    }
    props.onTrimBegin(clip.id, edge);
    const next: Drag = { type: 'trim', clipId: clip.id, startX: e.clientX, origEdge: edge === 'left' ? clip.startTime : clipEnd(clip) };
    dragRef.current = next;
    setDrag(next);
  };

  const dragCursor =
    drag?.type === 'move' ? 'cursor-grabbing' : drag?.type === 'trim' || drag?.type === 'playhead' ? 'cursor-ew-resize' : '';

  return (
    <div
      className={`flex-1 flex bg-[#141619] border-t border-[#262930] overflow-hidden select-none ${dragCursor}`}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={cancelDrag}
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
                {doc.clips.filter((c) => c.trackId === track.id).map((clip) => {
                  const isSelected = doc.selectedClipIds.includes(clip.id);
                  const isLinkedUnselected = !isSelected && Boolean(clip.linkId && selectedLinkIds.has(clip.linkId));
                  return (
                    <ClipBlock
                      key={clip.id}
                      clip={clip}
                      zoom={zoom}
                      selected={isSelected}
                      primary={isSelected && clip.id === primaryClipId}
                      linkedUnselected={isLinkedUnselected}
                      linkedSelectionOn={view.linkedSelection}
                      locked={track.locked}
                      muted={track.muted}
                      tool={activeTool}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (e.button !== 0 || track.locked) return;
                        if (activeTool === 'blade') return props.onBladeAt(clip.id, clientXToTime(e.clientX));
                        capture(e);
                        const additive = e.shiftKey || e.metaKey || e.ctrlKey;
                        if (additive) {
                          props.onSelectClip(clip.id, true);
                          return;
                        }
                        const alreadySelected = doc.selectedClipIds.includes(clip.id);
                        if (alreadySelected) {
                          props.onFocusClip?.(clip.id);
                        } else {
                          props.onSelectClip(clip.id, false);
                        }
                        props.onMoveBegin(clip.id);
                        const next: Drag = {
                          type: 'move',
                          clipId: clip.id,
                          startX: e.clientX,
                          moved: false,
                          collapseOnClick: alreadySelected && doc.selectedClipIds.length > 1,
                        };
                        dragRef.current = next;
                        setDrag(next);
                      }}
                      onTrimStart={(e) => beginTrim(e, clip, 'left')}
                      onTrimEnd={(e) => beginTrim(e, clip, 'right')}
                    />
                  );
                })}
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
  primary: boolean;
  linkedUnselected: boolean;
  linkedSelectionOn: boolean;
  locked: boolean;
  muted: boolean;
  tool: EditorViewState['activeTool'];
  onPointerDown: (e: React.PointerEvent) => void;
  onTrimStart: (e: React.PointerEvent) => void;
  onTrimEnd: (e: React.PointerEvent) => void;
}

const ClipBlock = React.memo(function ClipBlock({
  clip,
  zoom,
  selected,
  primary,
  linkedUnselected,
  linkedSelectionOn,
  locked,
  muted,
  tool,
  onPointerDown,
  onTrimStart,
  onTrimEnd,
}: ClipBlockProps) {
  const colors = clip.kind === 'title' ? 'bg-[#3B2A1E] border-[#D97706]' : clip.kind === 'audio' ? 'bg-[#173329] border-[#10B981]' : 'bg-[#1B2C3E] border-[#3B82F6]';
  const width = Math.max(4, clip.duration * zoom);
  const handleWidthClass = width >= 36 ? 'w-2' : 'w-[5px]';
  const showHandles = tool !== 'blade' && !locked && width >= 20;
  const trimHiddenByWidth = tool !== 'blade' && !locked && width < 20;

  const selectionClasses = primary
    ? 'ring-2 ring-[#E5734A] border-[#E5734A] z-20'
    : selected
      ? 'ring-1 ring-[#F5A888]/90 border-[#F09A7A]/80 z-10 brightness-105'
      : linkedUnselected
        ? 'outline-1 outline-dashed outline-[#38BDF8]/80 outline-offset-1 opacity-95 hover:brightness-110'
        : 'opacity-95 hover:brightness-110';

  const statusSuffix = locked
    ? ' · Locked track'
    : linkedUnselected
      ? ' · Linked partner (unselected)'
      : trimHiddenByWidth
        ? ' · Zoom in to trim edges'
        : clip.linkId && !linkedSelectionOn
          ? ' · Linked Selection off'
          : '';

  return (
    <div
      onPointerDown={onPointerDown}
      data-clip-id={clip.id}
      data-selected={selected ? 'true' : 'false'}
      data-primary={primary ? 'true' : 'false'}
      title={`${clip.name} · ${formatTimecode(clip.startTime)} – ${formatTimecode(clipEnd(clip))} · src ${clip.sourceIn.toFixed(2)}s${statusSuffix}`}
      className={`absolute top-1.5 bottom-1.5 rounded border overflow-hidden flex flex-col justify-between ${colors} ${selectionClasses} ${
        locked ? 'opacity-65 cursor-not-allowed' : muted ? 'opacity-45' : ''
      } ${tool === 'blade' ? 'cursor-crosshair' : locked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}`}
      style={{ left: `${clip.startTime * zoom}px`, width: `${width}px` }}
    >
      {width >= 28 && (
        <div className="px-1.5 py-0.5 flex items-center justify-between gap-1 bg-black/35 text-[10px] text-[#F3F4F6] truncate pointer-events-none">
          <span className="truncate font-medium flex items-center gap-1 min-w-0">
            {locked && <Lock className="w-2.5 h-2.5 shrink-0 text-[#E5734A]" aria-label="locked" />}
            {clip.linkId && (
              <Link2
                className={`w-2.5 h-2.5 shrink-0 ${linkedSelectionOn ? 'text-[#7CC4FA]' : 'text-[#6B7280]'}`}
                aria-label={linkedSelectionOn ? 'linked' : 'linked (selection off)'}
              />
            )}
            <span className="truncate">{clip.name}</span>
          </span>
          {width >= 68 && <span className="font-mono tabular-nums text-[#C4C9D4] shrink-0">{clip.duration.toFixed(2)}s</span>}
        </div>
      )}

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
      {clip.kind === 'title' && width >= 40 && (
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
          <div
            onPointerDown={onTrimStart}
            title="Drag to trim start"
            aria-label="Trim clip start"
            className={`absolute left-0 top-0 bottom-0 ${handleWidthClass} cursor-ew-resize hover:bg-[#E5734A]/85 transition-colors`}
          />
          <div
            onPointerDown={onTrimEnd}
            title="Drag to trim end"
            aria-label="Trim clip end"
            className={`absolute right-0 top-0 bottom-0 ${handleWidthClass} cursor-ew-resize hover:bg-[#E5734A]/85 transition-colors`}
          />
        </>
      )}
    </div>
  );
});
