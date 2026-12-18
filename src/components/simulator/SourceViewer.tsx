/**
 * Source viewer: plays the selected media-pool asset with its own real <video>/<audio> element,
 * lets the learner mark In/Out, and offers the source-edit commands (insert/overwrite/…).
 * The edit itself is performed by the command registry, the same path the keyboard uses.
 */
import { useEffect, useRef, useState } from 'react';
import { Film, Pause, Play } from 'lucide-react';
import type { MediaAsset } from '../../types/editor';
import { assetUrl } from '../../media/assetUrl';
import { formatTimecode } from '../../utils/timecode';
import { FRAME, quantize } from '../../engine/model';
import type { CommandId } from '../../commands/registry';

export interface SourceRange {
  asset: MediaAsset;
  sourceIn: number;
  sourceOut: number;
}

interface Props {
  range: SourceRange;
  onChangeRange: (r: SourceRange) => void;
  onRunCommand: (id: CommandId) => void;
  shortcutFor: (id: CommandId) => string | null;
}

export function SourceViewer({ range, onChangeRange, onRunCommand, shortcutFor }: Props) {
  const { asset, sourceIn, sourceOut } = range;
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const [time, setTime] = useState(sourceIn);
  const [playing, setPlaying] = useState(false);
  const src = asset.src ? assetUrl(asset.src) : null;

  // Reset the local transport when a different asset is loaded.
  useEffect(() => {
    setTime(range.sourceIn);
    setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id]);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    const onTime = () => {
      setTime(el.currentTime);
      if (el.currentTime >= sourceOut && !el.paused) {
        el.pause();
        el.currentTime = sourceOut;
      }
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.pause();
    };
  }, [asset.id, sourceOut]);

  const seek = (t: number) => {
    const v = Math.max(0, Math.min(asset.duration, t));
    setTime(v);
    if (mediaRef.current) mediaRef.current.currentTime = v;
  };

  const togglePlay = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.currentTime >= sourceOut - FRAME) el.currentTime = sourceIn;
      el.play().catch(() => {});
    } else el.pause();
  };

  const markIn = () => onChangeRange({ ...range, sourceIn: quantize(Math.min(time, sourceOut - FRAME)) });
  const markOut = () => onChangeRange({ ...range, sourceOut: quantize(Math.max(time, sourceIn + FRAME)) });
  const label = (id: CommandId, text: string) => {
    const k = shortcutFor(id);
    return k ? `${text} (${k})` : text;
  };
  const pct = (v: number) => `${(v / asset.duration) * 100}%`;

  return (
    <div className="flex-1 bg-[#16181C] border border-[#262930] rounded flex flex-col overflow-hidden min-w-0">
      <div className="h-8 px-3 border-b border-[#262930] flex items-center justify-between shrink-0">
        <span className="text-xs font-medium text-[#9AA1AC] truncate">Source · {asset.name}</span>
        <span className="text-xs font-mono tabular-nums text-[#E6E8EC]">{formatTimecode(time, 0)}</span>
      </div>
      <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden">
        {asset.kind === 'video' && src ? (
          <video key={asset.id} ref={(el) => { mediaRef.current = el; }} src={src} preload="auto" playsInline className="w-full h-full object-contain" />
        ) : asset.kind === 'audio' && src ? (
          <>
            <audio key={asset.id} ref={(el) => { mediaRef.current = el; }} src={src} preload="auto" />
            <div className="text-center p-4">
              <div className="flex items-end gap-[3px] h-16 justify-center mb-2">
                {(asset.waveformSeed ?? [0.4, 0.7, 0.5]).map((a, i) => <span key={i} className="w-2 bg-[#34D399]/80 rounded-t-sm" style={{ height: `${a * 100}%` }} />)}
              </div>
              <div className="text-xs text-[#D1D5DB]">{asset.name}</div>
            </div>
          </>
        ) : (
          <div className="text-center p-4">
            <Film className="w-7 h-7 text-[#6B7280] mx-auto mb-2" />
            <div className="text-xs font-medium text-[#D1D5DB]">{asset.name}</div>
            <div className="text-[11px] text-[#8B929E] mt-1">{asset.description}</div>
          </div>
        )}
      </div>
      <div className="p-2 border-t border-[#262930] bg-[#141619] space-y-1.5 shrink-0">
        <div className="relative">
          <div className="absolute top-0 h-1 bg-[#38BDF8]/40 rounded pointer-events-none" style={{ left: pct(sourceIn), width: `calc(${pct(sourceOut)} - ${pct(sourceIn)})` }} />
          <input
            type="range"
            aria-label="Source position"
            min={0}
            max={asset.duration}
            step={FRAME}
            value={time}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className="w-full accent-[#38BDF8] h-1 bg-[#272A32] rounded cursor-pointer relative"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={togglePlay} disabled={!src} className="p-1 bg-[#22252C] hover:bg-[#2E323B] disabled:opacity-40 text-[#D1D5DB] rounded cursor-pointer" title="Play source">
              {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            <button type="button" onClick={markIn} className="px-2 py-0.5 bg-[#22252C] hover:bg-[#2E323B] text-[#D1D5DB] rounded cursor-pointer font-mono">In {sourceIn.toFixed(2)}s</button>
            <button type="button" onClick={markOut} className="px-2 py-0.5 bg-[#22252C] hover:bg-[#2E323B] text-[#D1D5DB] rounded cursor-pointer font-mono">Out {sourceOut.toFixed(2)}s</button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => onRunCommand('edit.insert')} className="px-2 py-0.5 bg-[#252932] hover:bg-[#323743] text-[#E6E8EC] rounded cursor-pointer">{label('edit.insert', 'Insert')}</button>
            <button type="button" onClick={() => onRunCommand('edit.overwrite')} className="px-2 py-0.5 bg-[#252932] hover:bg-[#323743] text-[#E6E8EC] rounded cursor-pointer">{label('edit.overwrite', 'Overwrite')}</button>
            {asset.kind !== 'audio' && (
              <button type="button" onClick={() => onRunCommand('edit.placeOnTop')} className="px-2 py-0.5 bg-[#252932] hover:bg-[#323743] text-[#93C5FD] rounded cursor-pointer">{label('edit.placeOnTop', 'Place on Top')}</button>
            )}
            <button type="button" onClick={() => onRunCommand('edit.append')} className="px-2 py-0.5 bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] font-semibold rounded cursor-pointer">{label('edit.append', 'Append')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
