import React, { useRef, useState } from 'react';
import { Lock, Unlock, VolumeX, Headphones } from 'lucide-react';
import { EditTool, TimelineClip, TimelineMarker, TrackId, TrackState } from '../../types/editor';
import { formatTimecode } from '../../utils/timecode';

interface TimelineTrackAreaProps {
  clips: TimelineClip[];
  tracks: TrackState[];
  markers: TimelineMarker[];
  playhead: number;
  inPoint: number | null;
  outPoint: number | null;
  selectedClipIds: string[];
  activeTool: EditTool;
  snapping: boolean;
  zoomPxPerSec: number;
  onScrub: (time: number) => void;
  onSelectClip: (clipId: string, multi: boolean) => void;
  onMoveClip: (clipId: string, newStart: number, newTrack?: TrackId) => void;
  onTrimClip: (clipId: string, edge: 'left' | 'right', newTime: number) => void;
  onBladeSplitAt: (clipId: string, splitTime: number) => void;
  onToggleTrackFlag: (trackId: TrackId, flag: 'muted' | 'solo' | 'locked') => void;
}

type DragState =
  | { type: 'playhead' }
  | { type: 'move'; clipId: string; startX: number; origStart: number; origTrack: TrackId }
  | { type: 'trim-left'; clipId: string; startX: number; origStart: number; origDuration: number }
  | { type: 'trim-right'; clipId: string; startX: number; origDuration: number };

export function TimelineTrackArea({
  clips,
  tracks,
  markers,
  playhead,
  inPoint,
  outPoint,
  selectedClipIds,
  activeTool,
  snapping,
  zoomPxPerSec,
  onScrub,
  onSelectClip,
  onMoveClip,
  onTrimClip,
  onBladeSplitAt,
  onToggleTrackFlag,
}: TimelineTrackAreaProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hoverBladeX, setHoverBladeX] = useState<number | null>(null);

  const maxClipEnd = clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 18);
  const timelineSeconds = Math.max(22, Math.ceil(maxClipEnd + 4));
  const totalWidth = timelineSeconds * zoomPxPerSec;

  const clientXToTime = (clientX: number): number => {
    const el = scrollContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, Math.round((x / zoomPxPerSec) * 24) / 24);
  };

  const snapTime = (rawTime: number, excludeClipId?: string): number => {
    if (!snapping) return Math.max(0, rawTime);
    const snapTargets = [0, playhead, ...markers.map((m) => m.time)];
    for (const c of clips) {
      if (c.id === excludeClipId) continue;
      snapTargets.push(c.startTime, c.startTime + c.duration);
    }
    const threshold = 10 / zoomPxPerSec;
    for (const target of snapTargets) {
      if (Math.abs(rawTime - target) <= threshold) {
        return target;
      }
    }
    return Math.max(0, rawTime);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activeTool === 'blade') {
      const el = scrollContainerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        setHoverBladeX(e.clientX - rect.left + el.scrollLeft);
      }
    } else if (hoverBladeX !== null) {
      setHoverBladeX(null);
    }

    if (!drag) return;

    if (drag.type === 'playhead') {
      onScrub(clientXToTime(e.clientX));
      return;
    }

    const dx = e.clientX - drag.startX;
    const dt = dx / zoomPxPerSec;

    if (drag.type === 'move') {
      const rawStart = Math.max(0, drag.origStart + dt);
      const snappedStart = snapTime(rawStart, drag.clipId);
      onMoveClip(drag.clipId, snappedStart);
    } else if (drag.type === 'trim-left') {
      const nextTime = snapTime(drag.origStart + dt, drag.clipId);
      onTrimClip(drag.clipId, 'left', nextTime);
    } else if (drag.type === 'trim-right') {
      const clip = clips.find((c) => c.id === drag.clipId);
      if (!clip) return;
      const nextEnd = snapTime(clip.startTime + drag.origDuration + dt, drag.clipId);
      onTrimClip(drag.clipId, 'right', nextEnd);
    }
  };

  const handlePointerUp = () => {
    if (drag) setDrag(null);
  };

  const tickStep = zoomPxPerSec >= 60 ? 1 : 2;
  const ticks: number[] = [];
  for (let s = 0; s <= timelineSeconds; s += tickStep) {
    ticks.push(s);
  }

  return (
    <div
      className="flex-1 flex bg-[#141619] border-t border-[#262930] overflow-hidden select-none"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {/* Left Track Headers */}
      <div className="w-40 shrink-0 border-r border-[#262930] bg-[#181A1E] flex flex-col">
        <div className="h-7 border-b border-[#262930] px-3 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#8B929E]">
          <span>Tracks</span>
          <span>24 fps</span>
        </div>
        <div className="flex-1 flex flex-col divide-y divide-[#22252C]">
          {tracks.map((track) => (
            <div
              key={track.id}
              className="h-14 px-2.5 flex items-center justify-between gap-1 bg-[#181A1E]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-6 text-center py-0.5 rounded text-[11px] font-mono font-semibold ${
                    track.kind === 'video'
                      ? 'bg-[#213347] text-[#7CC4FA]'
                      : 'bg-[#1D352B] text-[#6EE7B7]'
                  }`}
                >
                  {track.id}
                </span>
                <span className="text-[11px] text-[#9AA1AC] truncate">{track.label}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {track.kind === 'audio' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleTrackFlag(track.id, 'solo')}
                      title="Solo Track"
                      className={`p-1 rounded text-[10px] cursor-pointer ${
                        track.solo ? 'bg-[#EAB308] text-[#111214]' : 'text-[#6B7280] hover:text-[#D1D5DB]'
                      }`}
                    >
                      <Headphones className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTrackFlag(track.id, 'muted')}
                      title="Mute Track"
                      className={`p-1 rounded text-[10px] cursor-pointer ${
                        track.muted ? 'bg-[#EF4444] text-white' : 'text-[#6B7280] hover:text-[#D1D5DB]'
                      }`}
                    >
                      <VolumeX className="w-3 h-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onToggleTrackFlag(track.id, 'locked')}
                  title={track.locked ? 'Unlock Track' : 'Lock Track'}
                  className={`p-1 rounded cursor-pointer ${
                    track.locked ? 'text-[#E5734A]' : 'text-[#6B7280] hover:text-[#D1D5DB]'
                  }`}
                >
                  {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Scrollable Timeline Canvas */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 overflow-x-auto overflow-y-hidden studio-scroll relative bg-[#121417] ${
          activeTool === 'blade' ? 'cursor-crosshair' : ''
        }`}
      >
        <div className="relative min-h-full" style={{ width: `${totalWidth}px` }}>
          {/* Timecode Ruler */}
          <div
            className="h-7 border-b border-[#262930] bg-[#181A1E] relative cursor-pointer"
            onPointerDown={(e) => {
              e.stopPropagation();
              onScrub(clientXToTime(e.clientX));
              setDrag({ type: 'playhead' });
            }}
          >
            {ticks.map((sec) => (
              <div
                key={sec}
                className="absolute top-0 bottom-0 border-l border-[#2B2F37] pl-1 text-[10px] font-mono tabular-nums text-[#7A818E] flex items-center"
                style={{ left: `${sec * zoomPxPerSec}px` }}
              >
                {formatTimecode(sec).slice(3, 8)}
              </div>
            ))}

            {/* In / Out Range Band */}
            {inPoint !== null && outPoint !== null && outPoint > inPoint && (
              <div
                className="absolute top-0 h-1.5 bg-[#38BDF8]/80 pointer-events-none"
                style={{
                  left: `${inPoint * zoomPxPerSec}px`,
                  width: `${(outPoint - inPoint) * zoomPxPerSec}px`,
                }}
              />
            )}

            {/* Markers */}
            {markers.map((m) => (
              <div
                key={m.id}
                title={`${m.label} (${formatTimecode(m.time)})`}
                className="absolute top-1 -translate-x-1/2 z-10 pointer-events-none"
                style={{ left: `${m.time * zoomPxPerSec}px` }}
              >
                <div
                  className={`w-2.5 h-3.5 rounded-t-sm ${
                    m.color === 'amber'
                      ? 'bg-[#F59E0B]'
                      : m.color === 'emerald'
                        ? 'bg-[#10B981]'
                        : m.color === 'coral'
                          ? 'bg-[#E5734A]'
                          : 'bg-[#38BDF8]'
                  }`}
                  style={{ clipPath: 'polygon(0 0, 100% 0, 100% 65%, 50% 100%, 0 65%)' }}
                />
              </div>
            ))}
          </div>

          {/* Track Lanes */}
          <div className="divide-y divide-[#1E2127]">
            {tracks.map((track) => {
              const laneClips = clips.filter((c) => c.trackId === track.id);
              return (
                <div key={track.id} className="h-14 relative bg-[#121417]">
                  {laneClips.map((clip) => {
                    const isSelected = selectedClipIds.includes(clip.id);
                    const leftPx = clip.startTime * zoomPxPerSec;
                    const widthPx = Math.max(22, clip.duration * zoomPxPerSec);

                    const clipColors =
                      clip.kind === 'title'
                        ? 'bg-[#3B2A1E] border-[#D97706]'
                        : clip.kind === 'audio'
                          ? 'bg-[#173329] border-[#10B981]'
                          : 'bg-[#1B2C3E] border-[#3B82F6]';

                    return (
                      <div
                        key={clip.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (track.locked) return;

                          if (activeTool === 'blade') {
                            const splitTime = clientXToTime(e.clientX);
                            onBladeSplitAt(clip.id, splitTime);
                            return;
                          }

                          onSelectClip(clip.id, e.shiftKey);
                          setDrag({
                            type: 'move',
                            clipId: clip.id,
                            startX: e.clientX,
                            origStart: clip.startTime,
                            origTrack: clip.trackId,
                          });
                        }}
                        className={`absolute top-1.5 bottom-1.5 rounded border overflow-hidden flex flex-col justify-between transition-shadow ${clipColors} ${
                          isSelected
                            ? 'ring-2 ring-[#E5734A] border-[#E5734A] z-10'
                            : 'opacity-95 hover:brightness-110'
                        } ${track.muted ? 'opacity-45' : ''} ${
                          activeTool === 'blade' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                        }`}
                        style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                      >
                        {/* Top Clip Label Strip */}
                        <div className="px-1.5 py-0.5 flex items-center justify-between gap-1 bg-black/35 text-[10px] text-[#F3F4F6] truncate pointer-events-none">
                          <span className="truncate font-medium">{clip.name}</span>
                          <span className="font-mono tabular-nums text-[#C4C9D4] shrink-0">
                            {clip.duration.toFixed(1)}s
                          </span>
                        </div>

                        {/* Visual Content: Thumbnail Filmstrip OR Audio Waveform OR Title preview */}
                        {clip.kind === 'video' && clip.thumbnail && (
                          <div className="flex-1 flex overflow-hidden opacity-75 pointer-events-none">
                            <img
                              src={clip.thumbnail}
                              alt={clip.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-16 object-cover shrink-0 border-r border-black/30"
                            />
                            <div className="flex-1 bg-gradient-to-r from-black/20 to-transparent" />
                          </div>
                        )}

                        {clip.kind === 'audio' && (
                          <div className="flex-1 flex items-end gap-[2px] px-1 pb-1 pointer-events-none">
                            {(clip.waveformSeed ?? [0.4, 0.7, 0.5, 0.8, 0.6]).map((amp, i) => {
                              const dbScale = Math.max(0.15, Math.min(1.3, (clip.volumeDb + 36) / 36));
                              const hPct = Math.min(95, Math.max(10, amp * dbScale * 100));
                              return (
                                <span
                                  key={i}
                                  className="flex-1 bg-[#34D399]/80 rounded-t-[1px]"
                                  style={{ height: `${hPct}%` }}
                                />
                              );
                            })}
                          </div>
                        )}

                        {clip.kind === 'title' && (
                          <div className="flex-1 px-2 flex items-center text-[10px] text-[#FCD34D] truncate pointer-events-none">
                            T · {clip.titleData?.headline ?? 'Title Overlay'}
                          </div>
                        )}

                        {/* Transition Badge Handle */}
                        {clip.transitionIn && (
                          <div
                            title={`Transition: ${clip.transitionIn.type} (${clip.transitionIn.duration}s)`}
                            className="absolute left-0 top-0 bottom-0 w-3 bg-[#E5734A]/60 border-r border-[#E5734A] pointer-events-none"
                          />
                        )}

                        {/* Left Trim Handle */}
                        {activeTool !== 'blade' && !track.locked && (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectClip(clip.id, false);
                              setDrag({
                                type: 'trim-left',
                                clipId: clip.id,
                                startX: e.clientX,
                                origStart: clip.startTime,
                                origDuration: clip.duration,
                              });
                            }}
                            title="Drag to Trim In"
                            className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#E5734A]/80"
                          />
                        )}

                        {/* Right Trim Handle */}
                        {activeTool !== 'blade' && !track.locked && (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectClip(clip.id, false);
                              setDrag({
                                type: 'trim-right',
                                clipId: clip.id,
                                startX: e.clientX,
                                origDuration: clip.duration,
                              });
                            }}
                            title="Drag to Trim Out"
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#E5734A]/80"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Hover Blade Cut Guide */}
          {activeTool === 'blade' && hoverBladeX !== null && (
            <div
              className="absolute top-7 bottom-0 w-px bg-[#FBBF24] pointer-events-none z-20"
              style={{ left: `${hoverBladeX}px` }}
            />
          )}

          {/* Red Playhead Line + Handle */}
          <div
            className="absolute top-0 bottom-0 w-[1.5px] bg-[#E5734A] pointer-events-none z-30"
            style={{ left: `${playhead * zoomPxPerSec}px` }}
          >
            <div
              className="w-3 h-3.5 -translate-x-[5.5px] bg-[#E5734A]"
              style={{ clipPath: 'polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
