/**
 * SimulatorView — composition root of the editing simulator.
 *
 * Responsibilities are split into modules; this component only wires them together:
 *   - editor state + undo/redo ........ engine/editorReducer (useReducer, pure)
 *   - timeline operations ............. engine/operations (pure)
 *   - keyboard → command .............. hooks/useCommandKeyboard + commands/keymap + commands/registry
 *   - playback clock / media .......... media/PlaybackEngine + media/MediaRuntime
 *   - challenge evaluation ............ challenges/evaluator
 *   - software-specific configuration . commands/software + commands/bindings
 * There are no side effects inside state updaters: commands read the current store and dispatch
 * actions; media and persistence react to state in effects.
 */
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Flag, Link2, Magnet, Maximize2, MousePointer, Pause, Play, Redo2, Scissors, SkipBack, SkipForward,
  SlidersHorizontal, Sparkles, Trash2, Undo2, Volume2, ZoomIn, ZoomOut,
} from 'lucide-react';
import type {
  CustomMapping, EditingChallenge, MediaAsset, OSProfile, PracticeArea, SoftwareId, TimelinePreset, WorkspaceLayout,
} from '../types/editor';
import { getAsset, getDefaultSandboxClips, MEDIA_ASSETS } from '../data/mediaAssets';
import { createStore, editorReducer } from '../engine/editorReducer';
import { createDocument, FRAME, primaryClip, sequenceEnd } from '../engine/model';
import { canRun, getCommand, type CommandContext, type CommandId, type SourceSelection } from '../commands/registry';
import { buildKeymap, primaryChord } from '../commands/keymap';
import { displayChord, reservedReason } from '../commands/keys';
import type { ShortcutBinding } from '../commands/bindings';
import { SOFTWARE_CONFIGS, SOFTWARE_IDS } from '../commands/software';
import { PlaybackEngine } from '../media/PlaybackEngine';
import { MediaRuntime } from '../media/MediaRuntime';
import { selectFrame, selectRate, usePlaybackSelector } from '../media/usePlayback';
import { evaluateChallenge, type EvaluationResult } from '../challenges/evaluator';
import { useCommandKeyboard } from '../hooks/useCommandKeyboard';
import { usePracticeTimer } from '../persistence/practiceTime';
import { formatTimecode } from '../utils/timecode';
import { InspectorPanel } from './simulator/InspectorPanel';
import { TimelineTrackArea } from './simulator/TimelineTrackArea';
import { ProgramViewer } from './simulator/ProgramViewer';
import { SourceViewer, type SourceRange } from './simulator/SourceViewer';
import { MediaPool } from './simulator/MediaPool';
import { ChallengeStrip } from './simulator/ChallengeStrip';

export interface ChallengeAttemptResult {
  score: number;
  passed: boolean;
  shortcutsUsed: number;
}

export interface SimulatorViewProps {
  software: SoftwareId;
  onChangeSoftware: (sw: SoftwareId) => void;
  version: string;
  onChangeVersion: (version: string) => void;
  osProfile: OSProfile;
  onChangeOS: (os: OSProfile) => void;
  customMappings: Record<string, CustomMapping>;
  /** Mount with a new `key` to load a different challenge/preset. */
  activeChallenge: EditingChallenge | null;
  initialPreset?: TimelinePreset | null;
  onExitChallenge: () => void;
  onChallengeAttempt: (challengeId: string, result: ChallengeAttemptResult) => void;
  onPracticeTime: (area: PracticeArea, seconds: number) => void;
}

const DEFAULT_SOURCE_LENGTH = 4.5;
const HUD_MS = 1800;

function presetFor(challenge: EditingChallenge | null, preset?: TimelinePreset | null): TimelinePreset {
  if (challenge) return challenge.initialState;
  if (preset) return preset;
  return { clips: getDefaultSandboxClips(), playhead: 1.5 };
}

const sourceRangeFor = (asset: MediaAsset, length = DEFAULT_SOURCE_LENGTH): SourceRange => ({
  asset,
  sourceIn: 0,
  sourceOut: Math.min(length, asset.duration),
});

function toSelection(r: SourceRange): SourceSelection {
  const syncAsset = r.asset.syncAudioAssetId ? getAsset(r.asset.syncAudioAssetId) : undefined;
  return { asset: r.asset, syncAsset, sourceIn: r.sourceIn, sourceOut: r.sourceOut };
}

type Hud = { keys: string; label: string; tone: 'info' | 'warn' };

export function SimulatorView(props: SimulatorViewProps) {
  const { software, version, osProfile, customMappings, activeChallenge } = props;
  const config = SOFTWARE_CONFIGS[software];

  // ---- Editor state (pure reducer) ----------------------------------------------------------
  const preset = presetFor(activeChallenge, props.initialPreset);
  const [initialDoc] = useState(() => createDocument(preset));
  const [store, dispatch] = useReducer(editorReducer, initialDoc, (doc) => createStore(doc));
  const storeRef = useRef(store);
  storeRef.current = store;
  const { doc, view } = store;

  // ---- Playback + media ---------------------------------------------------------------------
  const [engine] = useState(() => {
    const e = new PlaybackEngine();
    e.setDuration(sequenceEnd(initialDoc));
    e.seek(preset.playhead);
    return e;
  });
  const [runtime] = useState(() => new MediaRuntime((id) => MEDIA_ASSETS.find((a) => a.id === id)));
  useEffect(() => () => {
    engine.destroy();
    runtime.destroy();
  }, [engine, runtime]);
  useEffect(() => {
    engine.setDuration(sequenceEnd(doc));
  }, [engine, doc]);
  const rate = usePlaybackSelector(engine, selectRate);

  // ---- Panels / layout ----------------------------------------------------------------------
  const [layout, setLayout] = useState<WorkspaceLayout>('standard');
  const [showMediaPool, setShowMediaPool] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [focusedClipId, setFocusedClipId] = useState<string | null>(null);
  const [source, setSource] = useState<SourceRange>(() => sourceRangeFor(MEDIA_ASSETS[0]));
  const timelineBoxRef = useRef<HTMLDivElement | null>(null);

  // ---- Keymap -------------------------------------------------------------------------------
  const keymap = useMemo(() => buildKeymap(software, version, osProfile, customMappings), [software, version, osProfile, customMappings]);
  const shortcutFor = useCallback(
    (id: CommandId): string | null => {
      const b = keymap.bindings.find((x) => x.commandId === id);
      const chord = b ? primaryChord(b, osProfile, customMappings) : '';
      return chord ? displayChord(chord) : null;
    },
    [keymap, osProfile, customMappings],
  );

  // ---- Feedback HUD -------------------------------------------------------------------------
  const [hud, setHud] = useState<Hud | null>(null);
  const hudTimer = useRef<number | null>(null);
  const flash = useCallback((h: Hud) => {
    setHud(h);
    if (hudTimer.current !== null) window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHud(null), HUD_MS);
  }, []);
  useEffect(() => () => {
    if (hudTimer.current !== null) window.clearTimeout(hudTimer.current);
  }, []);
  // Reducer notices (e.g. "Track is locked") surface in the HUD.
  useEffect(() => {
    if (store.notice) flash({ keys: '', label: store.notice.text, tone: 'warn' });
  }, [store.notice, flash]);

  // ---- Commands -----------------------------------------------------------------------------
  const usedCommands = useRef(new Set<CommandId>());
  const keyboardBindingsUsed = useRef(new Set<string>());

  const zoomToFit = useCallback(() => {
    const width = (timelineBoxRef.current?.clientWidth ?? 900) - 160 - 48;
    dispatch({ type: 'setZoom', pxPerSec: width / Math.max(4, sequenceEnd(storeRef.current.doc)) });
  }, []);

  const runCommand = useCallback(
    (id: CommandId, opts: { via?: ShortcutBinding; source?: SourceRange } = {}) => {
      const cmd = getCommand(id);
      const ctx: CommandContext = {
        store: storeRef.current,
        dispatch,
        transport: engine,
        source: toSelection(opts.source ?? source),
        ui: { zoomToFit },
      };
      runtime.unlockAudio();
      const keys = opts.via ? displayChord(primaryChord(opts.via, osProfile, customMappings)) : shortcutFor(id) ?? '';
      const check = canRun(cmd, ctx);
      if (!check.ok) {
        flash({ keys, label: check.reason, tone: 'warn' });
        return;
      }
      const outcome = cmd.run(ctx);
      if (outcome && !outcome.ok) {
        flash({ keys, label: outcome.reason, tone: 'warn' });
        return;
      }
      usedCommands.current.add(id);
      if (opts.via) keyboardBindingsUsed.current.add(opts.via.id);
      flash({ keys, label: opts.via?.label ?? cmd.label, tone: 'info' });
    },
    [engine, runtime, source, zoomToFit, osProfile, customMappings, shortcutFor, flash],
  );

  useCommandKeyboard({
    keymap,
    os: osProfile,
    enabled: true,
    onBinding: (binding) => runCommand(binding.commandId, { via: binding }),
    onEscape: () => dispatch({ type: 'gestureCancel' }),
  });

  usePracticeTimer(activeChallenge ? 'challenges' : 'simulator', props.onPracticeTime);

  // ---- Challenge ----------------------------------------------------------------------------
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const verify = () => {
    if (!activeChallenge) return;
    const result = evaluateChallenge(activeChallenge, { doc: storeRef.current.doc, initial: initialDoc, usedCommands: [...usedCommands.current] });
    setEvaluation(result);
    props.onChallengeAttempt(activeChallenge.id, { score: result.score, passed: result.passed, shortcutsUsed: keyboardBindingsUsed.current.size });
  };
  const reset = () => {
    engine.pause();
    dispatch({ type: 'load', doc: initialDoc });
    engine.seek(preset.playhead);
    setFocusedClipId(null);
    setEvaluation(null);
    usedCommands.current.clear();
    keyboardBindingsUsed.current.clear();
  };

  // ---- Derived ------------------------------------------------------------------------------
  // Ephemeral UI focus hint: never creates a second selection source of truth because it is
  // only honored while present inside doc.selectedClipIds. Without a focus hint, fall back to the
  // engine's primary clip (doc.primaryClipId: the last clicked clip, restored by undo/redo).
  const primaryClipId =
    focusedClipId && doc.selectedClipIds.includes(focusedClipId)
      ? focusedClipId
      : (primaryClip(doc)?.id ?? null);
  const selectedClip = primaryClipId ? (doc.clips.find((c) => c.id === primaryClipId) ?? null) : null;
  const linkedAudioClip =
    selectedClip && selectedClip.linkId && selectedClip.kind !== 'audio'
      ? (doc.clips.find((c) => c.linkId === selectedClip.linkId && c.kind === 'audio') ?? null)
      : null;

  const handleSelectClip = useCallback((clipId: string | null, additive: boolean) => {
    setFocusedClipId(clipId);
    dispatch({ type: 'select', clipId, additive });
  }, []);

  const handleJumpToLinkedAudio = useCallback((audioClipId: string) => {
    setFocusedClipId(audioClipId);
    if (!storeRef.current.doc.selectedClipIds.includes(audioClipId)) {
      dispatch({ type: 'select', clipId: audioClipId, additive: false });
    }
  }, []);
  const bindingLabel = (id: CommandId, text: string) => {
    const k = shortcutFor(id);
    return k ? `${text} (${k})` : text;
  };
  const reservedNote = (id: CommandId) => {
    const b = keymap.bindings.find((x) => x.commandId === id);
    return b ? reservedReason(primaryChord(b, osProfile, customMappings), osProfile) : null;
  };

  const seekTo = (t: number) => {
    engine.pause();
    engine.seek(t);
  };

  const tool = (id: CommandId, Icon: React.ComponentType<{ className?: string }>, text: string, active: boolean) => (
    <button
      key={id}
      type="button"
      onClick={() => runCommand(id)}
      aria-pressed={active}
      className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
        active ? 'bg-[#E5734A] text-[#111214]' : 'bg-[#21242B] text-[#C4C9D4] hover:text-white hover:bg-[#2A2E37]'
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      {bindingLabel(id, text)}
    </button>
  );

  const action = (id: CommandId, Icon: React.ComponentType<{ className?: string }>, iconClass: string, text: string, disabled = false) => {
    const reserved = reservedNote(id);
    return (
      <button
        type="button"
        onClick={() => runCommand(id)}
        disabled={disabled}
        title={reserved ? `${shortcutFor(id)} ${reserved}; use this button in the browser` : undefined}
        className="px-2.5 py-1.5 rounded text-xs font-medium bg-[#21242B] hover:bg-[#2A2E37] disabled:opacity-40 text-[#E6E8EC] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
      >
        <Icon className={`w-3.5 h-3.5 ${iconClass}`} />
        {bindingLabel(id, text)}
      </button>
    );
  };

  const iconToggle = (id: CommandId, Icon: React.ComponentType<{ className?: string }>, text: string, active: boolean) => (
    <button
      type="button"
      onClick={() => runCommand(id)}
      title={bindingLabel(id, text)}
      aria-label={text}
      aria-pressed={active}
      className={`p-1.5 rounded cursor-pointer ${active ? 'bg-[#263244] text-[#7CC4FA]' : 'text-[#8B929E] hover:text-white'}`}
    >
      <Icon className="w-4 h-4" />
    </button>
  );

  return (
    <div className="flex-1 flex flex-col bg-[#111214] overflow-hidden" onPointerDownCapture={() => runtime.unlockAudio()}>
      {/* Software / version / layout / OS bar */}
      <div className="min-h-11 px-4 py-1.5 border-b border-[#262930] bg-[#16181C] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1 p-0.5 bg-[#111214] border border-[#262930] rounded-md">
            {SOFTWARE_IDS.map((id) => (
              <button key={id} type="button" onClick={() => props.onChangeSoftware(id)} aria-pressed={software === id}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${software === id ? 'bg-[#262A33] text-[#F3F4F6]' : 'text-[#8B929E] hover:text-[#D1D5DB]'}`}>
                {SOFTWARE_CONFIGS[id].displayName}
                {SOFTWARE_CONFIGS[id].supportLevel === 'preview' && <span className="ml-1 text-[9px] uppercase text-[#F59E0B]">preview</span>}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-[#8B929E]">
            Version
            <select value={version} onChange={(e) => props.onChangeVersion(e.target.value)}
              className="bg-[#111214] border border-[#262930] rounded px-1.5 py-0.5 text-[11px] text-[#E6E8EC]">
              {config.versions.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <div className="flex items-center gap-1 p-0.5 bg-[#111214] border border-[#262930] rounded-md">
            {([
              { id: 'standard', label: 'Edit Page' },
              { id: 'dual-viewer', label: 'Dual Viewer' },
              { id: 'timeline-focus', label: 'Timeline Focus' },
            ] as { id: WorkspaceLayout; label: string }[]).map((p) => (
              <button key={p.id} type="button"
                onClick={() => { setLayout(p.id); setShowMediaPool(p.id !== 'timeline-focus'); }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${layout === p.id ? 'bg-[#262A33] text-[#F3F4F6]' : 'text-[#8B929E] hover:text-[#D1D5DB]'}`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {(['Media Pool', 'Inspector'] as const).map((name) => {
            const on = name === 'Media Pool' ? showMediaPool : showInspector;
            return (
              <button key={name} type="button"
                onClick={() => (name === 'Media Pool' ? setShowMediaPool((v) => !v) : setShowInspector((v) => !v))}
                className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${on ? 'border-[#383D47] bg-[#22252C] text-[#E6E8EC]' : 'border-[#262930] text-[#8B929E] hover:text-[#D1D5DB]'}`}>
                {name === 'Media Pool' ? config.terms.mediaPool : name}
              </button>
            );
          })}
          <div className="flex items-center gap-1 p-0.5 bg-[#111214] border border-[#262930] rounded-md">
            {(['mac', 'win'] as OSProfile[]).map((os) => (
              <button key={os} type="button" onClick={() => props.onChangeOS(os)} aria-pressed={osProfile === os}
                className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer ${osProfile === os ? 'bg-[#262A33] text-[#F3F4F6]' : 'text-[#8B929E]'}`}>
                {os === 'mac' ? 'macOS' : 'Windows'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {config.supportLevel === 'preview' && (
        <div className="px-4 py-1 text-[11px] bg-[#2A2113] text-[#FCD34D] border-b border-[#3A2E17] shrink-0">
          {config.displayName} mode is a preview: it uses the {config.displayName} keyboard shortcuts on the shared editing engine (timeline behaviour follows DaVinci Resolve).
        </div>
      )}

      {activeChallenge && (
        <ChallengeStrip challenge={activeChallenge} evaluation={evaluation} onVerify={verify} onReset={reset} onExit={props.onExitChallenge} />
      )}

      {/* Upper workspace */}
      <div className="flex-1 min-h-[290px] flex overflow-hidden">
        {showMediaPool && (
          <MediaPool
            title={config.terms.mediaPool}
            activeAssetId={source.asset.id}
            onLoadSource={(asset) => setSource(sourceRangeFor(asset))}
            onAppend={(asset) => {
              const r = sourceRangeFor(asset, asset.duration);
              setSource(r);
              runCommand('edit.append', { source: r });
            }}
            onPlaceOnTop={(asset) => {
              const r = sourceRangeFor(asset, 4);
              setSource(r);
              runCommand('edit.placeOnTop', { source: r });
            }}
            appendLabel={bindingLabel('edit.append', 'Append to the end of the timeline')}
            placeOnTopLabel={bindingLabel('edit.placeOnTop', 'Place on top (V2) at the playhead')}
          />
        )}

        <section className="flex-1 bg-[#111214] flex flex-col overflow-hidden min-w-0">
          <div className="flex-1 flex gap-3 p-3 overflow-hidden">
            {layout !== 'timeline-focus' && (
              <SourceViewer range={source} onChangeRange={setSource} onRunCommand={(id) => runCommand(id)} shortcutFor={shortcutFor} />
            )}
            <div className="flex-1 bg-[#16181C] border border-[#262930] rounded flex flex-col overflow-hidden min-w-0">
              <div className="h-8 px-3 border-b border-[#262930] flex items-center justify-between shrink-0">
                <span className="text-xs font-medium text-[#D1D5DB] truncate">{config.workspaceLabel(version)}</span>
                <TimecodeDisplay engine={engine} />
              </div>
              <ProgramViewer doc={doc} engine={engine} runtime={runtime} />
              <div className="h-10 px-3 border-t border-[#262930] bg-[#141619] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#8B929E]">
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{rate === 0 ? 'PAUSED' : `${rate}x`}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => runCommand('transport.goToStart')} title={bindingLabel('transport.goToStart', 'Go to start')} className="p-1.5 text-[#9AA1AC] hover:text-white rounded cursor-pointer">
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => runCommand('transport.playPause')} title={bindingLabel('transport.playPause', 'Play / Pause')}
                    className="px-3 py-1 bg-[#252932] hover:bg-[#323743] text-[#F3F4F6] rounded flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    {rate === 0 ? <><Play className="w-3.5 h-3.5" />Play</> : <><Pause className="w-3.5 h-3.5" />Pause</>}
                  </button>
                  <button type="button" onClick={() => runCommand('transport.goToEnd')} title={bindingLabel('transport.goToEnd', 'Go to end')} className="p-1.5 text-[#9AA1AC] hover:text-white rounded cursor-pointer">
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#8B929E]">Dur {formatTimecode(sequenceEnd(doc)).slice(3)}</div>
              </div>
            </div>
          </div>
        </section>

        {showInspector && (
          <div className="w-64 lg:w-72 shrink-0 h-full overflow-hidden">
            <InspectorPanel
              clip={selectedClip}
              selectedCount={doc.selectedClipIds.length}
              linkedAudioClip={linkedAudioClip}
              onSelectClip={handleJumpToLinkedAudio}
              onUpdateClip={(clipId, updater, key) =>
                dispatch({ type: 'updateClip', clipId, updater, coalesceKey: key ? `${clipId}:${key}` : undefined, at: Date.now() })
              }
            />
          </div>
        )}
      </div>

      {/* Edit toolbar */}
      <div className="h-11 px-4 border-t border-[#262930] bg-[#181A1E] flex items-center justify-between gap-4 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5">
          {tool('tool.select', MousePointer, 'Select', view.activeTool === 'select')}
          {tool('tool.trim', SlidersHorizontal, 'Trim', view.activeTool === 'trim')}
          {tool('tool.blade', Scissors, 'Blade', view.activeTool === 'blade')}
          <div className="w-px h-5 bg-[#2B2F37] mx-1" />
          {action('edit.splitAtPlayhead', Scissors, 'text-[#FBBF24]', 'Split')}
          {action('edit.deleteRipple', Trash2, 'text-[#F87171]', 'Ripple Delete', doc.selectedClipIds.length === 0)}
          {action('edit.addTransition', Sparkles, 'text-[#7CC4FA]', 'Cross Dissolve')}
          <div className="w-px h-5 bg-[#2B2F37] mx-1" />
          {iconToggle('toggle.snapping', Magnet, 'Snapping', view.snapping)}
          {iconToggle('toggle.linkedSelection', Link2, 'Linked Selection', view.linkedSelection)}
          <button type="button" onClick={() => runCommand('marker.add')} title={bindingLabel('marker.add', 'Add Marker')} aria-label="Add marker" className="p-1.5 rounded text-[#9AA1AC] hover:text-white cursor-pointer">
            <Flag className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {hud && (
            <div role="status" className={`px-2.5 py-1 bg-[#111214] border rounded flex items-center gap-2 text-xs ${hud.tone === 'warn' ? 'border-[#F59E0B]/70' : 'border-[#E5734A]/60'}`}>
              {hud.keys && <span className="font-mono font-semibold text-[#E5734A]">{hud.keys}</span>}
              <span className={hud.tone === 'warn' ? 'text-[#FDE68A]' : 'text-[#D1D5DB]'}>{hud.label}</span>
            </div>
          )}
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => runCommand('history.undo')} disabled={store.past.length === 0} title={bindingLabel('history.undo', 'Undo')} aria-label="Undo" className="p-1.5 rounded text-[#9AA1AC] hover:text-white disabled:opacity-35 cursor-pointer">
              <Undo2 className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => runCommand('history.redo')} disabled={store.future.length === 0} title={bindingLabel('history.redo', 'Redo')} aria-label="Redo" className="p-1.5 rounded text-[#9AA1AC] hover:text-white disabled:opacity-35 cursor-pointer">
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => runCommand('view.zoomOut')} title={bindingLabel('view.zoomOut', 'Zoom Out')} aria-label="Zoom out" className="p-1.5 text-[#9AA1AC] hover:text-white cursor-pointer"><ZoomOut className="w-4 h-4" /></button>
            <button type="button" onClick={() => runCommand('view.zoomToFit')} title={bindingLabel('view.zoomToFit', 'Zoom to Fit')} aria-label="Zoom to fit" className="p-1.5 text-[#9AA1AC] hover:text-white cursor-pointer"><Maximize2 className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => runCommand('view.zoomIn')} title={bindingLabel('view.zoomIn', 'Zoom In')} aria-label="Zoom in" className="p-1.5 text-[#9AA1AC] hover:text-white cursor-pointer"><ZoomIn className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div ref={timelineBoxRef} className="h-[268px] shrink-0 flex flex-col">
        <TimelineTrackArea
          doc={doc}
          view={view}
          engine={engine}
          primaryClipId={primaryClipId}
          onFocusClip={setFocusedClipId}
          onScrub={seekTo}
          onSelectClip={handleSelectClip}
          onMoveBegin={(clipId, clipIds) => dispatch({ type: 'moveBegin', clipId, clipIds })}
          onMoveUpdate={(rawDelta) => dispatch({ type: 'moveUpdate', rawDelta, playhead: engine.getTime() })}
          onTrimBegin={(clipId, edge) => dispatch({ type: 'trimBegin', clipId, edge })}
          onTrimUpdate={(rawEdgeTime) => dispatch({ type: 'trimUpdate', rawEdgeTime, playhead: engine.getTime() })}
          onGestureEnd={() => dispatch({ type: 'gestureEnd' })}
          onGestureCancel={() => dispatch({ type: 'gestureCancel' })}
          onBladeAt={(clipId, time) => {
            dispatch({ type: 'split', time, clipIds: [clipId] });
            usedCommands.current.add('edit.splitAtPlayhead');
            flash({ keys: 'Blade', label: 'Split clip', tone: 'info' });
          }}
          onToggleTrackFlag={(trackId, flag) => dispatch({ type: 'toggleTrackFlag', trackId, flag })}
        />
      </div>
    </div>
  );
}

function TimecodeDisplay({ engine }: { engine: PlaybackEngine }) {
  const frame = usePlaybackSelector(engine, selectFrame);
  return <span className="text-xs font-mono tabular-nums text-[#E5734A] font-medium">{formatTimecode(frame * FRAME)}</span>;
}
