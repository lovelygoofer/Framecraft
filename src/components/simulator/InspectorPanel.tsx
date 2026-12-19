import { createContext, useContext, useRef, useState } from 'react';
import { Sliders, Volume2, Type, RotateCcw, Link2, ArrowRight } from 'lucide-react';
import { TimelineClip } from '../../types/editor';
import { DEFAULT_GRADE, DEFAULT_KEYFRAMES, DEFAULT_TRANSFORM } from '../../data/mediaAssets';

interface InspectorPanelProps {
  clip: TimelineClip | null;
  selectedCount?: number;
  linkedAudioClip?: TimelineClip | null;
  onSelectClip?: (clipId: string) => void;
  /**
   * coalesceKey identifies the control being edited: consecutive edits with the same key within
   * a short window become ONE undo step (dragging a slider is one step, not hundreds).
   */
  onUpdateClip: (clipId: string, updater: (prev: TimelineClip) => TimelineClip, coalesceKey?: string) => void;
}

/** The control that currently has focus sets the coalesce key used for its edits. */
const CoalesceKeyContext = createContext<(key: string | undefined) => void>(() => {});


type InspectorTab = 'video' | 'audio' | 'title';

function defaultTabForClip(clip: TimelineClip | null): InspectorTab {
  if (!clip) return 'video';
  if (clip.kind === 'audio') return 'audio';
  if (clip.kind === 'title') return 'title';
  return 'video';
}

export function InspectorPanel({
  clip,
  selectedCount = 0,
  linkedAudioClip = null,
  onSelectClip,
  onUpdateClip: onUpdate,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>(() => defaultTabForClip(clip));
  const [prevClipId, setPrevClipId] = useState<string | null>(clip?.id ?? null);
  if ((clip?.id ?? null) !== prevClipId) {
    setPrevClipId(clip?.id ?? null);
    setTab(defaultTabForClip(clip));
  }
  const keyRef = useRef<string | undefined>(undefined);
  const setKey = (k: string | undefined) => {
    keyRef.current = k;
  };
  const onUpdateClip = (clipId: string, updater: (prev: TimelineClip) => TimelineClip) => onUpdate(clipId, updater, keyRef.current);

  const hasAudio = Boolean(clip && (clip.kind === 'audio' || clip.waveformSeed?.length));
  const showAudioTab = Boolean(clip && (hasAudio || linkedAudioClip));
  const effectiveTab: InspectorTab = !clip
    ? 'video'
    : clip.kind === 'audio'
      ? 'audio'
      : tab === 'audio' && !showAudioTab
        ? defaultTabForClip(clip)
        : tab === 'title' && clip.kind !== 'title'
          ? 'video'
          : tab;

  if (!clip) {
    return (
      <aside className="w-full h-full bg-[#181A1E] border-l border-[#262930] flex flex-col">
        <div className="h-9 px-3 border-b border-[#262930] flex items-center justify-between">
          <span className="text-xs font-semibold text-[#D1D5DB]">Inspector</span>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <Sliders className="w-6 h-6 text-[#525866] mb-2" />
          <p className="text-xs text-[#9AA1AC] leading-relaxed">
            Select any clip on the timeline to adjust Transform, Color Grade, Audio Gain, or Title typography.
          </p>
        </div>
      </aside>
    );
  }

  return (
    <CoalesceKeyContext.Provider value={setKey}>
    <aside className="w-full h-full bg-[#181A1E] border-l border-[#262930] flex flex-col overflow-hidden">
      <div className="h-9 px-3 border-b border-[#262930] flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-semibold text-[#E6E8EC] truncate min-w-0" title={clip.name}>
          Inspector · {clip.name}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {selectedCount > 1 && (
            <span className="text-[10px] font-mono tabular-nums text-[#E5734A]" title={`${selectedCount} clips currently selected`}>
              {selectedCount} selected
            </span>
          )}
          <span className="text-[11px] font-mono tabular-nums text-[#8B929E]">{clip.trackId}</span>
        </div>
      </div>

      {/* Inspector Tabs */}
      <div className="flex border-b border-[#262930] bg-[#141619] shrink-0">
        {clip.kind !== 'audio' && (
          <button
            type="button"
            onClick={() => setTab('video')}
            className={`flex-1 py-2 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              effectiveTab === 'video'
                ? 'border-[#E5734A] text-[#F3F4F6] bg-[#1C1E23]'
                : 'border-transparent text-[#8B929E] hover:text-[#D1D5DB]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Video
          </button>
        )}
        {clip.kind === 'title' && (
          <button
            type="button"
            onClick={() => setTab('title')}
            className={`flex-1 py-2 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              effectiveTab === 'title'
                ? 'border-[#E5734A] text-[#F3F4F6] bg-[#1C1E23]'
                : 'border-transparent text-[#8B929E] hover:text-[#D1D5DB]'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            Title
          </button>
        )}
        {showAudioTab && (
          <button
            type="button"
            onClick={() => setTab('audio')}
            className={`flex-1 py-2 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              effectiveTab === 'audio'
                ? 'border-[#E5734A] text-[#F3F4F6] bg-[#1C1E23]'
                : 'border-transparent text-[#8B929E] hover:text-[#D1D5DB]'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            Audio
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-4">
        {effectiveTab === 'video' && clip.kind !== 'audio' && (
          <>
            {/* Transform Section */}
            <section className="space-y-2.5 pb-3 border-b border-[#262930]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#D1D5DB]">Transform</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(clip.id, (c) => ({
                      ...c,
                      transform: { ...DEFAULT_TRANSFORM },
                      keyframes: { ...DEFAULT_KEYFRAMES },
                    }))
                  }
                  className="text-[11px] text-[#8B929E] hover:text-[#E6E8EC] flex items-center gap-1 cursor-pointer"
                  title="Reset Transform"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              <SliderRow
                label="Zoom"
                value={clip.transform.zoom}
                min={0.6}
                max={2.2}
                step={0.02}
                unit="x"
                format={(v) => v.toFixed(2)}
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, zoom: val } }))
                }
              />
              <SliderRow
                label="Position X"
                value={clip.transform.posX}
                min={-160}
                max={160}
                step={2}
                unit="px"
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, posX: val } }))
                }
              />
              <SliderRow
                label="Position Y"
                value={clip.transform.posY}
                min={-120}
                max={120}
                step={2}
                unit="px"
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, posY: val } }))
                }
              />
              <SliderRow
                label="Crop Left"
                value={clip.transform.cropLeft}
                min={0}
                max={35}
                step={1}
                unit="%"
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, cropLeft: val } }))
                }
              />
              <SliderRow
                label="Crop Right"
                value={clip.transform.cropRight}
                min={0}
                max={35}
                step={1}
                unit="%"
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, cropRight: val } }))
                }
              />
            </section>

            {/* Keyframe Motion */}
            <section className="space-y-2.5 pb-3 border-b border-[#262930]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#D1D5DB]">Keyframe Motion</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(clip.id, (c) => ({
                      ...c,
                      keyframes: { ...c.keyframes, enabled: !c.keyframes.enabled },
                    }))
                  }
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    clip.keyframes.enabled
                      ? 'bg-[#E5734A] text-[#111214]'
                      : 'bg-[#252830] text-[#9AA1AC] hover:text-white'
                  }`}
                >
                  {clip.keyframes.enabled ? 'Keyframes On' : 'Enable'}
                </button>
              </div>
              {clip.keyframes.enabled && (
                <div className="space-y-2.5 pt-1">
                  <SliderRow
                    label="Start Zoom"
                    value={clip.keyframes.startZoom}
                    min={0.8}
                    max={1.8}
                    step={0.02}
                    unit="x"
                    format={(v) => v.toFixed(2)}
                    onChange={(val) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        keyframes: { ...c.keyframes, startZoom: val },
                      }))
                    }
                  />
                  <SliderRow
                    label="End Zoom"
                    value={clip.keyframes.endZoom}
                    min={0.8}
                    max={2.0}
                    step={0.02}
                    unit="x"
                    format={(v) => v.toFixed(2)}
                    onChange={(val) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        keyframes: { ...c.keyframes, endZoom: val },
                      }))
                    }
                  />
                </div>
              )}
            </section>

            {/* Color & Exposure */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#D1D5DB]">Color & Exposure</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(clip.id, (c) => ({ ...c, grade: { ...DEFAULT_GRADE } }))
                  }
                  className="text-[11px] text-[#8B929E] hover:text-[#E6E8EC] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              <SliderRow
                label="Exposure"
                value={clip.grade.exposure}
                min={-40}
                max={40}
                step={1}
                unit=""
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, grade: { ...c.grade, exposure: val } }))
                }
              />
              <SliderRow
                label="Contrast"
                value={clip.grade.contrast}
                min={-30}
                max={40}
                step={1}
                unit=""
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, grade: { ...c.grade, contrast: val } }))
                }
              />
              <SliderRow
                label="Saturation"
                value={clip.grade.saturation}
                min={-80}
                max={60}
                step={2}
                unit=""
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, grade: { ...c.grade, saturation: val } }))
                }
              />
              <SliderRow
                label="Temperature"
                value={clip.grade.temperature}
                min={-35}
                max={35}
                step={1}
                unit=""
                onChange={(val) =>
                  onUpdateClip(clip.id, (c) => ({ ...c, grade: { ...c.grade, temperature: val } }))
                }
              />
            </section>

            {!hasAudio && linkedAudioClip && (
              <section className="pt-3 border-t border-[#262930] flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5 text-[11px] text-[#9AA1AC]">
                  <Link2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                  <span className="truncate">Audio on {linkedAudioClip.trackId}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectClip?.(linkedAudioClip.id)}
                  className="text-[11px] font-medium text-[#7CC4FA] hover:text-[#BAE6FD] flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  Edit Audio
                  <ArrowRight className="w-3 h-3" />
                </button>
              </section>
            )}
          </>
        )}

        {effectiveTab === 'title' && clip.kind === 'title' && (
          <section className="space-y-3">
            <span className="text-xs font-semibold text-[#D1D5DB] block">Title Typography</span>
            <div>
              <label className="text-[11px] text-[#9AA1AC] block mb-1">Headline</label>
              <input
                type="text"
                onFocus={(e) => setKey(`text:${e.currentTarget.previousElementSibling?.textContent ?? ""}`)}
                onBlur={() => setKey(undefined)}
                value={clip.titleData?.headline ?? ''}
                onChange={(e) =>
                  onUpdateClip(clip.id, (c) => ({
                    ...c,
                    titleData: {
                      headline: e.target.value,
                      subtitle: c.titleData?.subtitle ?? '',
                      fontSize: c.titleData?.fontSize ?? 24,
                      yOffset: c.titleData?.yOffset ?? 0,
                    },
                  }))
                }
                className="w-full bg-[#111214] border border-[#2D3139] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] focus:outline-none focus:border-[#E5734A]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#9AA1AC] block mb-1">Subtitle / Role</label>
              <input
                type="text"
                onFocus={(e) => setKey(`text:${e.currentTarget.previousElementSibling?.textContent ?? ""}`)}
                onBlur={() => setKey(undefined)}
                value={clip.titleData?.subtitle ?? ''}
                onChange={(e) =>
                  onUpdateClip(clip.id, (c) => ({
                    ...c,
                    titleData: {
                      headline: c.titleData?.headline ?? '',
                      subtitle: e.target.value,
                      fontSize: c.titleData?.fontSize ?? 24,
                      yOffset: c.titleData?.yOffset ?? 0,
                    },
                  }))
                }
                className="w-full bg-[#111214] border border-[#2D3139] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] focus:outline-none focus:border-[#E5734A]"
              />
            </div>
            <SliderRow
              label="Font Size"
              value={clip.titleData?.fontSize ?? 24}
              min={16}
              max={40}
              step={1}
              unit="px"
              onChange={(val) =>
                onUpdateClip(clip.id, (c) => ({
                  ...c,
                  titleData: {
                    headline: c.titleData?.headline ?? '',
                    subtitle: c.titleData?.subtitle ?? '',
                    fontSize: val,
                    yOffset: c.titleData?.yOffset ?? 0,
                  },
                }))
              }
            />
          </section>
        )}

        {effectiveTab === 'audio' && hasAudio && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#D1D5DB]">Clip Volume & Fades</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateClip(clip.id, (c) => ({ ...c, volumeDb: 0, fadeIn: 0, fadeOut: 0 }))
                }
                className="text-[11px] text-[#8B929E] hover:text-[#E6E8EC] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>

            <SliderRow
              label="Volume"
              value={clip.volumeDb}
              min={-36}
              max={12}
              step={1}
              unit=" dB"
              format={(v) => (v > 0 ? `+${v}` : `${v}`)}
              onChange={(val) => onUpdateClip(clip.id, (c) => ({ ...c, volumeDb: val }))}
            />
            <SliderRow
              label="Fade In"
              value={clip.fadeIn}
              min={0}
              max={3}
              step={0.1}
              unit="s"
              format={(v) => v.toFixed(1)}
              onChange={(val) => onUpdateClip(clip.id, (c) => ({ ...c, fadeIn: val }))}
            />
            <SliderRow
              label="Fade Out"
              value={clip.fadeOut}
              min={0}
              max={3}
              step={0.1}
              unit="s"
              format={(v) => v.toFixed(1)}
              onChange={(val) => onUpdateClip(clip.id, (c) => ({ ...c, fadeOut: val }))}
            />
          </section>
        )}

        {effectiveTab === 'audio' && !hasAudio && linkedAudioClip && (
          <section className="space-y-3 rounded border border-[#262930] bg-[#141619] p-3">
            <div className="flex items-start gap-2">
              <Link2 className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-medium text-[#E6E8EC]">Audio is on a linked clip</p>
                <p className="text-[11px] text-[#9AA1AC] leading-relaxed">
                  This {clip.trackId} video clip has no embedded audio. Adjust volume and fades on its linked partner{' '}
                  <span className="text-[#D1D5DB] font-medium">{linkedAudioClip.name}</span> ({linkedAudioClip.trackId}).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectClip?.(linkedAudioClip.id)}
              className="w-full py-1.5 px-2.5 rounded bg-[#213347] hover:bg-[#2A415A] text-[#7CC4FA] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              Edit Audio on {linkedAudioClip.trackId}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>
        )}
      </div>
    </aside>
    </CoalesceKeyContext.Provider>
  );
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  format?: (val: number) => string;
  onChange: (val: number) => void;
}

function SliderRow({ label, value, min, max, step, unit, format, onChange }: SliderRowProps) {
  const display = format ? format(value) : String(value);
  const setKey = useContext(CoalesceKeyContext);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#9AA1AC]">{label}</span>
        <span className="font-mono tabular-nums text-[#E6E8EC]">
          {display}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onFocus={() => setKey(`slider:${label}`)}
        onPointerDown={() => setKey(`slider:${label}`)}
        onBlur={() => setKey(undefined)}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-[#E5734A] h-1.5 bg-[#272A32] rounded cursor-pointer"
      />
    </div>
  );
}
