import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Film,
  FolderOpen,
  HelpCircle,
  Link2,
  Magnet,
  Maximize2,
  MousePointer,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
  Flag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  EditingChallenge,
  EditorState,
  EditTool,
  MediaAsset,
  OSProfile,
  SoftwareId,
  TimelineClip,
  TrackId,
  TrackState,
  WorkspaceLayout,
} from '../types/editor';
import {
  createClipFromAsset,
  getDefaultSandboxClips,
  MEDIA_ASSETS,
  nextClipId,
} from '../data/mediaAssets';
import { formatTimecode } from '../utils/timecode';
import { InspectorPanel } from './simulator/InspectorPanel';
import { TimelineTrackArea } from './simulator/TimelineTrackArea';

interface SimulatorViewProps {
  software: SoftwareId;
  onChangeSoftware: (sw: SoftwareId) => void;
  osProfile: OSProfile;
  onChangeOS: (os: OSProfile) => void;
  activeChallenge: EditingChallenge | null;
  initialPreset?: {
    clips: TimelineClip[];
    playhead: number;
    markers?: EditorState['markers'];
  } | null;
  onExitChallenge: () => void;
  onCompleteChallenge: (challengeId: string, score: number, shortcutsUsed: number) => void;
}

const DEFAULT_TRACKS: TrackState[] = [
  { id: 'V2', label: 'Overlay / Title', kind: 'video', muted: false, solo: false, locked: false },
  { id: 'V1', label: 'Primary Video', kind: 'video', muted: false, solo: false, locked: false },
  { id: 'A1', label: 'Dialogue', kind: 'audio', muted: false, solo: false, locked: false },
  { id: 'A2', label: 'Music & SFX', kind: 'audio', muted: false, solo: false, locked: false },
];

export function SimulatorView({
  software,
  onChangeSoftware,
  osProfile,
  onChangeOS,
  activeChallenge,
  initialPreset,
  onExitChallenge,
  onCompleteChallenge,
}: SimulatorViewProps) {
  const [layout, setLayout] = useState<WorkspaceLayout>('standard');
  const [showMediaPool, setShowMediaPool] = useState(true);
  const [showInspector, setShowInspector] = useState(true);

  const [binFilter, setBinFilter] = useState<'All' | MediaAsset['bin']>('All');
  const [mediaQuery, setMediaQuery] = useState('');
  const [sourceAsset, setSourceAsset] = useState<MediaAsset>(MEDIA_ASSETS[0]);
  const [sourceTime, setSourceTime] = useState(0);
  const [sourceIn, setSourceIn] = useState(0);
  const [sourceOut, setSourceOut] = useState(4.5);

  const buildInitialState = (): EditorState => {
    const baseClips = activeChallenge
      ? activeChallenge.initialState.clips.map((c) => ({ ...c }))
      : initialPreset
        ? initialPreset.clips.map((c) => ({ ...c }))
        : getDefaultSandboxClips();

    return {
      clips: baseClips,
      tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
      markers: activeChallenge?.initialState.markers
        ? [...activeChallenge.initialState.markers]
        : initialPreset?.markers
          ? [...initialPreset.markers]
          : [],
      playhead: activeChallenge
        ? activeChallenge.initialState.playhead
        : initialPreset
          ? initialPreset.playhead
          : 1.5,
      inPoint: null,
      outPoint: null,
      selectedClipIds: baseClips[0] ? [baseClips[0].id] : [],
      activeTool: 'select',
      snapping: true,
      linkedSelection: true,
      zoomPxPerSec: 64,
    };
  };

  const [editorState, setEditorState] = useState<EditorState>(buildInitialState);
  const [history, setHistory] = useState<TimelineClip[][]>([]);
  const [redoStack, setRedoStack] = useState<TimelineClip[][]>([]);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(0); // 0 paused, 1 play, -1/2/etc shuttle
  const [keyHud, setKeyHud] = useState<{ keys: string; label: string } | null>(null);
  const [usedShortcuts, setUsedShortcuts] = useState<string[]>([]);
  const [showHints, setShowHints] = useState(false);
  const [showReference, setShowReference] = useState(false);
  const [evaluationResult, setEvaluationResult] = useState<{
    passed: boolean;
    results: { id: string; label: string; passed: boolean }[];
  } | null>(null);

  const hudTimeoutRef = useRef<number | null>(null);

  // Sync when activeChallenge or initialPreset changes
  useEffect(() => {
    setEditorState(buildInitialState());
    setHistory([]);
    setRedoStack([]);
    setPlaybackSpeed(0);
    setEvaluationResult(null);
    setUsedShortcuts([]);
    setShowHints(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChallenge?.id, initialPreset]);

  const flashKeyHud = (keys: string, label: string) => {
    setKeyHud({ keys, label });
    setUsedShortcuts((prev) => (prev.includes(label) ? prev : [...prev, label]));
    if (hudTimeoutRef.current) window.clearTimeout(hudTimeoutRef.current);
    hudTimeoutRef.current = window.setTimeout(() => setKeyHud(null), 1800);
  };

  const pushHistory = (prevClips: TimelineClip[]) => {
    setHistory((h) => [...h.slice(-24), prevClips.map((c) => ({ ...c }))]);
    setRedoStack([]);
  };

  const sequenceEnd = useMemo(
    () => editorState.clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 8),
    [editorState.clips]
  );

  // Playback loop
  useEffect(() => {
    if (playbackSpeed === 0) return;
    let last = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setEditorState((prev) => {
        const nextPlayhead = prev.playhead + dt * playbackSpeed;
        if (nextPlayhead >= sequenceEnd + 0.5) {
          setPlaybackSpeed(0);
          return { ...prev, playhead: sequenceEnd };
        }
        if (nextPlayhead < 0) {
          setPlaybackSpeed(0);
          return { ...prev, playhead: 0 };
        }
        return { ...prev, playhead: nextPlayhead };
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playbackSpeed, sequenceEnd]);

  // Core editing actions
  const splitClipAt = (clipId: string, splitTime: number) => {
    setEditorState((prev) => {
      const target = prev.clips.find((c) => c.id === clipId);
      if (!target) return prev;
      if (splitTime <= target.startTime + 0.15 || splitTime >= target.startTime + target.duration - 0.15) {
        return prev;
      }

      const splitOffset = splitTime - target.startTime;
      const idsToSplit = [target.id];
      if (prev.linkedSelection && target.linkedClipId) {
        const linked = prev.clips.find((c) => c.id === target.linkedClipId);
        if (
          linked &&
          splitTime > linked.startTime + 0.15 &&
          splitTime < linked.startTime + linked.duration - 0.15
        ) {
          idsToSplit.push(linked.id);
        }
      }

      pushHistory(prev.clips);
      const nextClips: TimelineClip[] = [];
      const newIds: string[] = [];

      for (const c of prev.clips) {
        if (!idsToSplit.includes(c.id)) {
          nextClips.push(c);
          continue;
        }
        const leftId = c.id;
        const rightId = nextClipId('seg');
        newIds.push(rightId);

        const leftPart: TimelineClip = {
          ...c,
          id: leftId,
          duration: splitOffset,
        };
        const rightPart: TimelineClip = {
          ...c,
          id: rightId,
          startTime: splitTime,
          duration: c.duration - splitOffset,
          sourceIn: c.sourceIn + splitOffset,
          transitionIn: undefined,
          linkedClipId: undefined,
        };
        nextClips.push(leftPart, rightPart);
      }

      return {
        ...prev,
        clips: nextClips,
        selectedClipIds: newIds.length > 0 ? [newIds[0]] : prev.selectedClipIds,
      };
    });
  };

  const splitAtPlayhead = () => {
    const t = editorState.playhead;
    const underPlayhead = editorState.clips.filter(
      (c) => t > c.startTime + 0.15 && t < c.startTime + c.duration - 0.15
    );
    if (underPlayhead.length === 0) return;

    const primary =
      underPlayhead.find((c) => editorState.selectedClipIds.includes(c.id)) ?? underPlayhead[0];
    splitClipAt(primary.id, t);
  };

  const deleteSelected = (ripple: boolean) => {
    setEditorState((prev) => {
      if (prev.selectedClipIds.length === 0) return prev;
      pushHistory(prev.clips);

      const idsToRemove = new Set(prev.selectedClipIds);
      if (prev.linkedSelection) {
        for (const c of prev.clips) {
          if (idsToRemove.has(c.id) && c.linkedClipId) {
            idsToRemove.add(c.linkedClipId);
          }
        }
      }

      const removedClips = prev.clips.filter((c) => idsToRemove.has(c.id));
      let remaining = prev.clips.filter((c) => !idsToRemove.has(c.id));

      if (ripple && removedClips.length > 0) {
        for (const rem of removedClips) {
          remaining = remaining.map((c) => {
            if (c.trackId === rem.trackId && c.startTime >= rem.startTime + rem.duration - 0.05) {
              return { ...c, startTime: Math.max(0, c.startTime - rem.duration) };
            }
            return c;
          });
        }
      }

      return {
        ...prev,
        clips: remaining,
        selectedClipIds: [],
      };
    });
  };

  const addCrossDissolveToSelected = () => {
    setEditorState((prev) => {
      if (prev.selectedClipIds.length === 0) return prev;
      pushHistory(prev.clips);
      return {
        ...prev,
        clips: prev.clips.map((c) =>
          prev.selectedClipIds.includes(c.id) && c.kind !== 'audio'
            ? { ...c, transitionIn: { type: 'cross-dissolve', duration: 0.8 } }
            : c
        ),
      };
    });
  };

  const insertFromSource = (mode: 'insert' | 'append' | 'v2') => {
    const dur = Math.max(1, sourceOut - sourceIn);
    setEditorState((prev) => {
      pushHistory(prev.clips);
      const targetTrack: TrackId =
        mode === 'v2' || sourceAsset.kind === 'title'
          ? 'V2'
          : sourceAsset.kind === 'audio'
            ? 'A2'
            : 'V1';

      let startTime = prev.playhead;
      if (mode === 'append') {
        startTime = prev.clips
          .filter((c) => c.trackId === targetTrack)
          .reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
      }

      let nextClips = [...prev.clips];
      if (mode === 'insert') {
        nextClips = nextClips.map((c) =>
          c.trackId === targetTrack && c.startTime >= startTime - 0.05
            ? { ...c, startTime: c.startTime + dur }
            : c
        );
      }

      const newClip = createClipFromAsset(sourceAsset, targetTrack, startTime, {
        duration: dur,
        sourceIn,
      });

      return {
        ...prev,
        clips: [...nextClips, newClip],
        selectedClipIds: [newClip.id],
        playhead: startTime + dur,
      };
    });
  };

  const undo = () => {
    if (history.length === 0) return;
    const prevClips = history[history.length - 1];
    setRedoStack((r) => [...r, editorState.clips.map((c) => ({ ...c }))]);
    setHistory((h) => h.slice(0, -1));
    setEditorState((prev) => ({ ...prev, clips: prevClips, selectedClipIds: [] }));
  };

  const redo = () => {
    if (redoStack.length === 0) return;
    const nextClips = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, editorState.clips.map((c) => ({ ...c }))]);
    setRedoStack((r) => r.slice(0, -1));
    setEditorState((prev) => ({ ...prev, clips: nextClips, selectedClipIds: [] }));
  };

  const addMarkerAtPlayhead = () => {
    setEditorState((prev) => ({
      ...prev,
      markers: [
        ...prev.markers,
        {
          id: `m-${Date.now()}`,
          time: prev.playhead,
          label: `Beat ${prev.markers.length + 1}`,
          color: 'blue',
        },
      ],
    }));
  };

  // Global Keyboard Shortcut Engine inside Simulator
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      const mod = osProfile === 'mac' ? e.metaKey : e.ctrlKey;
      const modLabel = osProfile === 'mac' ? 'Cmd' : 'Ctrl';
      const key = e.key.toLowerCase();

      if (e.code === 'Space') {
        e.preventDefault();
        setPlaybackSpeed((s) => (s === 0 ? 1 : 0));
        flashKeyHud('Space', 'Play / Pause');
        return;
      }

      if (mod && e.shiftKey && key === 'z') {
        e.preventDefault();
        redo();
        flashKeyHud(`${modLabel}+Shift+Z`, 'Redo');
        return;
      }

      if (mod && key === 'z') {
        e.preventDefault();
        undo();
        flashKeyHud(`${modLabel}+Z`, 'Undo');
        return;
      }

      if (mod && e.shiftKey && key === 'l') {
        e.preventDefault();
        setEditorState((prev) => ({ ...prev, linkedSelection: !prev.linkedSelection }));
        flashKeyHud(`${modLabel}+Shift+L`, 'Toggle Linked Selection');
        return;
      }

      if (mod && key === 'b') {
        e.preventDefault();
        splitAtPlayhead();
        flashKeyHud(`${modLabel}+B`, 'Razor Split at Playhead');
        return;
      }

      if (mod && e.shiftKey && key === 'd' && software === 'after-effects') {
        e.preventDefault();
        splitAtPlayhead();
        flashKeyHud(`${modLabel}+Shift+D`, 'Split Layer at CTI');
        return;
      }

      if (mod && key === 't') {
        e.preventDefault();
        addCrossDissolveToSelected();
        flashKeyHud(`${modLabel}+T`, 'Add Cross Dissolve');
        return;
      }

      if (e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault();
        deleteSelected(true);
        flashKeyHud('Shift+Backspace', 'Ripple Delete');
        return;
      }

      if (!mod && !e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault();
        deleteSelected(false);
        flashKeyHud('Backspace', 'Lift Delete');
        return;
      }

      if (e.shiftKey && key === 'z') {
        e.preventDefault();
        setEditorState((prev) => ({ ...prev, zoomPxPerSec: 46 }));
        flashKeyHud('Shift+Z', 'Zoom to Fit');
        return;
      }

      if (e.shiftKey && e.key === 'F12') {
        e.preventDefault();
        insertFromSource('append');
        flashKeyHud('Shift+F12', 'Append Clip to End');
        return;
      }

      if (e.key === 'F9') {
        e.preventDefault();
        insertFromSource('insert');
        flashKeyHud('F9', 'Insert Clip at Playhead');
        return;
      }

      if (mod) return;

      if (key === 'a') {
        setEditorState((prev) => ({ ...prev, activeTool: 'select' }));
        flashKeyHud('A', 'Selection Mode');
      } else if (key === 'b') {
        setEditorState((prev) => ({ ...prev, activeTool: 'blade' }));
        flashKeyHud('B', 'Blade Edit Mode');
      } else if (key === 't') {
        setEditorState((prev) => ({ ...prev, activeTool: 'trim' }));
        flashKeyHud('T', 'Trim Edit Mode');
      } else if (key === 'n') {
        setEditorState((prev) => ({ ...prev, snapping: !prev.snapping }));
        flashKeyHud('N', 'Toggle Snapping');
      } else if (key === 'l') {
        setPlaybackSpeed((s) => (s >= 1 ? Math.min(4, s * 2) : 1));
        flashKeyHud('L', 'Shuttle Forward');
      } else if (key === 'k') {
        setPlaybackSpeed(0);
        flashKeyHud('K', 'Shuttle Stop');
      } else if (key === 'j') {
        setPlaybackSpeed((s) => (s <= -1 ? Math.max(-4, s * 2) : -1));
        flashKeyHud('J', 'Shuttle Reverse');
      } else if (key === 'i') {
        setEditorState((prev) => ({ ...prev, inPoint: prev.playhead }));
        flashKeyHud('I', 'Mark In');
      } else if (key === 'o') {
        setEditorState((prev) => ({ ...prev, outPoint: prev.playhead }));
        flashKeyHud('O', 'Mark Out');
      } else if (key === 'm') {
        addMarkerAtPlayhead();
        flashKeyHud('M', 'Add Marker');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setEditorState((prev) => ({ ...prev, playhead: Math.max(0, prev.playhead - 1 / 24) }));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setEditorState((prev) => ({ ...prev, playhead: prev.playhead + 1 / 24 }));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [osProfile, software, editorState.playhead, editorState.selectedClipIds, history, redoStack, sourceAsset, sourceIn, sourceOut]);

  // Active clips under playhead for Program Viewer composite
  const t = editorState.playhead;
  const activeV1 = editorState.clips.find(
    (c) => c.trackId === 'V1' && t >= c.startTime && t < c.startTime + c.duration
  );
  const activeV2 = editorState.clips.find(
    (c) => c.trackId === 'V2' && t >= c.startTime && t < c.startTime + c.duration
  );
  const activeAudio = editorState.clips.filter(
    (c) => (c.trackId === 'A1' || c.trackId === 'A2') && t >= c.startTime && t < c.startTime + c.duration
  );

  // Audio VU Meter dB computation
  const audioLevelPercent = useMemo(() => {
    if (playbackSpeed === 0 || activeAudio.length === 0) return 0;
    const anySolo = editorState.tracks.some((tr) => tr.kind === 'audio' && tr.solo);
    let maxPower = 0;
    for (const ac of activeAudio) {
      const tr = editorState.tracks.find((x) => x.id === ac.trackId);
      if (!tr || tr.muted) continue;
      if (anySolo && !tr.solo) continue;
      const normalized = Math.max(0.05, Math.min(1, (ac.volumeDb + 36) / 42));
      const pulse = 0.78 + 0.22 * Math.abs(Math.sin(t * 7 + ac.startTime));
      maxPower = Math.max(maxPower, normalized * pulse);
    }
    return Math.round(maxPower * 100);
  }, [playbackSpeed, activeAudio, editorState.tracks, t]);

  const selectedClip = useMemo(
    () => editorState.clips.find((c) => editorState.selectedClipIds.includes(c.id)) ?? null,
    [editorState.clips, editorState.selectedClipIds]
  );

  const filteredMedia = useMemo(
    () =>
      MEDIA_ASSETS.filter((m) => {
        if (binFilter !== 'All' && m.bin !== binFilter) return false;
        if (mediaQuery && !m.name.toLowerCase().includes(mediaQuery.toLowerCase())) return false;
        return true;
      }),
    [binFilter, mediaQuery]
  );

  const runChallengeCheck = () => {
    if (!activeChallenge) return;
    const results = activeChallenge.criteria.map((cr) => ({
      id: cr.id,
      label: cr.label,
      passed: cr.check(editorState, usedShortcuts),
    }));
    const passed = results.every((r) => r.passed);
    setEvaluationResult({ passed, results });
    if (passed) {
      const passedCount = results.filter((r) => r.passed).length;
      const score = Math.round((passedCount / results.length) * 100);
      onCompleteChallenge(activeChallenge.id, score, usedShortcuts.length);
    }
  };

  const renderVideoLayerStyle = (clip: TimelineClip): React.CSSProperties => {
    const progress = Math.min(1, Math.max(0, (t - clip.startTime) / Math.max(0.1, clip.duration)));
    const zoom = clip.keyframes.enabled
      ? clip.keyframes.startZoom + (clip.keyframes.endZoom - clip.keyframes.startZoom) * progress
      : clip.transform.zoom;

    let opacity = 1;
    if (clip.transitionIn && t - clip.startTime < clip.transitionIn.duration) {
      opacity = Math.max(0.1, (t - clip.startTime) / clip.transitionIn.duration);
    }

    const brightness = 1 + clip.grade.exposure / 100;
    const contrast = 1 + clip.grade.contrast / 100;
    const saturate = 1 + clip.grade.saturation / 100;
    const sepia = clip.grade.temperature > 0 ? clip.grade.temperature / 100 : 0;
    const hueRotate = clip.grade.temperature < 0 ? clip.grade.temperature * 0.7 : 0;

    return {
      transform: `translate(${clip.transform.posX}px, ${clip.transform.posY}px) scale(${zoom}) rotate(${clip.transform.rotation}deg)`,
      clipPath: `inset(0 ${clip.transform.cropRight}% 0 ${clip.transform.cropLeft}%)`,
      opacity,
      filter: `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) sepia(${sepia}) hue-rotate(${hueRotate}deg)`,
    };
  };

  const softwareDisplayName =
    software === 'davinci'
      ? 'DaVinci Resolve 19 · Edit'
      : software === 'after-effects'
        ? 'After Effects · Composition'
        : 'CapCut Desktop · Timeline';

  const modKeyLabel = osProfile === 'mac' ? 'Cmd' : 'Ctrl';

  return (
    <div className="flex-1 flex flex-col bg-[#111214] overflow-hidden">
      {/* Workspace Mode & Software Switcher Bar */}
      <div className="min-h-11 px-4 py-1.5 border-b border-[#262930] bg-[#16181C] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          {/* Software Switcher */}
          <div className="flex items-center gap-1 p-0.5 bg-[#111214] border border-[#262930] rounded-md">
            {(
              [
                { id: 'davinci', label: 'DaVinci Resolve' },
                { id: 'after-effects', label: 'After Effects' },
                { id: 'capcut', label: 'CapCut' },
              ] as { id: SoftwareId; label: string }[]
            ).map((sw) => (
              <button
                key={sw.id}
                type="button"
                onClick={() => onChangeSoftware(sw.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  software === sw.id
                    ? 'bg-[#262A33] text-[#F3F4F6]'
                    : 'text-[#8B929E] hover:text-[#D1D5DB]'
                }`}
              >
                {sw.label}
              </button>
            ))}
          </div>

          {/* Workspace Layout Switcher */}
          <div className="flex items-center gap-1 p-0.5 bg-[#111214] border border-[#262930] rounded-md">
            {(
              [
                { id: 'standard', label: 'Edit Page' },
                { id: 'dual-viewer', label: 'Dual Viewer' },
                { id: 'timeline-focus', label: 'Timeline Focus' },
              ] as { id: WorkspaceLayout; label: string }[]
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setLayout(preset.id);
                  if (preset.id === 'timeline-focus') {
                    setShowMediaPool(false);
                  } else {
                    setShowMediaPool(true);
                  }
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  layout === preset.id
                    ? 'bg-[#262A33] text-[#F3F4F6]'
                    : 'text-[#8B929E] hover:text-[#D1D5DB]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowMediaPool((v) => !v)}
            className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${
              showMediaPool
                ? 'border-[#383D47] bg-[#22252C] text-[#E6E8EC]'
                : 'border-[#262930] text-[#8B929E] hover:text-[#D1D5DB]'
            }`}
          >
            Media Pool
          </button>
          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${
              showInspector
                ? 'border-[#383D47] bg-[#22252C] text-[#E6E8EC]'
                : 'border-[#262930] text-[#8B929E] hover:text-[#D1D5DB]'
            }`}
          >
            Inspector
          </button>

          {/* OS Keymap Switch */}
          <div className="flex items-center gap-1 p-0.5 bg-[#111214] border border-[#262930] rounded-md">
            <button
              type="button"
              onClick={() => onChangeOS('mac')}
              className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer ${
                osProfile === 'mac' ? 'bg-[#262A33] text-[#F3F4F6]' : 'text-[#8B929E]'
              }`}
            >
              macOS
            </button>
            <button
              type="button"
              onClick={() => onChangeOS('win')}
              className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer ${
                osProfile === 'win' ? 'bg-[#262A33] text-[#F3F4F6]' : 'text-[#8B929E]'
              }`}
            >
              Windows
            </button>
          </div>
        </div>
      </div>

      {/* Active Challenge Objective Strip */}
      {activeChallenge && (
        <div className="px-4 py-2.5 bg-[#1A1E24] border-b border-[#2D323B] shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs text-[#9AA1AC] mb-0.5">
                <span className="font-semibold text-[#E5734A]">Active Challenge</span>
                <span aria-hidden="true">·</span>
                <span>{activeChallenge.category}</span>
                <span aria-hidden="true">·</span>
                <span>{activeChallenge.title}</span>
              </div>
              <p className="text-sm text-[#E6E8EC]">{activeChallenge.objective}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowHints((h) => !h)}
                className="px-3 py-1.5 text-xs font-medium text-[#D1D5DB] bg-[#242830] hover:bg-[#2D323C] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showHints ? 'Hide Hints' : 'Hints'}
                {showHints ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => setShowReference((r) => !r)}
                className="px-3 py-1.5 text-xs font-medium text-[#D1D5DB] bg-[#242830] hover:bg-[#2D323C] rounded-md cursor-pointer whitespace-nowrap"
              >
                {showReference ? 'Hide Target' : 'Reference Target'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditorState(buildInitialState());
                  setEvaluationResult(null);
                  setUsedShortcuts([]);
                }}
                className="px-3 py-1.5 text-xs font-medium text-[#D1D5DB] bg-[#242830] hover:bg-[#2D323C] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="button"
                onClick={runChallengeCheck}
                className="px-4 py-1.5 text-xs font-semibold text-[#111214] bg-[#22C55E] hover:bg-[#34D399] rounded-md cursor-pointer whitespace-nowrap"
              >
                Verify Solution
              </button>
              <button
                type="button"
                onClick={onExitChallenge}
                className="px-2.5 py-1.5 text-xs text-[#9AA1AC] hover:text-white cursor-pointer whitespace-nowrap"
              >
                Exit
              </button>
            </div>
          </div>

          {showHints && (
            <div className="mt-2.5 pt-2.5 border-t border-[#2A2F38] grid md:grid-cols-3 gap-3 text-xs text-[#C4C9D4]">
              {activeChallenge.hints.map((hint, idx) => (
                <div key={idx} className="bg-[#131519] border border-[#262930] rounded p-2.5">
                  <span className="font-mono text-[#E5734A] mr-1.5">0{idx + 1}.</span>
                  {hint}
                </div>
              ))}
            </div>
          )}

          {showReference && (
            <div className="mt-2.5 pt-2.5 border-t border-[#2A2F38] flex flex-wrap items-center justify-between gap-4 text-xs text-[#D1D5DB]">
              <div>
                <span className="font-semibold text-[#F3F4F6]">Expected Result: </span>
                {activeChallenge.referenceSummary}
              </div>
              <div className="text-[#9AA1AC]">
                Recommended: {activeChallenge.requiredShortcuts.join(' · ')}
              </div>
            </div>
          )}

          {evaluationResult && (
            <div className="mt-2.5 pt-2.5 border-t border-[#2A2F38] flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                {evaluationResult.results.map((r) => (
                  <div key={r.id} className="flex items-center gap-1.5 text-xs">
                    {r.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                    ) : (
                      <CircleAlert className="w-4 h-4 text-[#F59E0B] shrink-0" />
                    )}
                    <span className={r.passed ? 'text-[#D1FAE5]' : 'text-[#FDE68A]'}>{r.label}</span>
                  </div>
                ))}
              </div>
              <span
                className={`text-xs font-semibold ${
                  evaluationResult.passed ? 'text-[#22C55E]' : 'text-[#F59E0B]'
                }`}
              >
                {evaluationResult.passed
                  ? 'PASSED · Challenge Completed'
                  : 'INCOMPLETE · Adjust timeline and re-verify'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Upper Workspace Grid: Media Pool | Viewers | Inspector */}
      <div className="flex-1 min-h-[290px] flex overflow-hidden">
        {/* Left Media Pool */}
        {showMediaPool && (
          <aside className="w-64 lg:w-72 shrink-0 bg-[#181A1E] border-r border-[#262930] flex flex-col overflow-hidden">
            <div className="h-9 px-3 border-b border-[#262930] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E6E8EC]">
                <FolderOpen className="w-3.5 h-3.5 text-[#E5734A]" />
                <span>{software === 'after-effects' ? 'Project Bin' : 'Media Pool'}</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#8B929E]">
                {filteredMedia.length} items
              </span>
            </div>

            {/* Search & Bin Filters */}
            <div className="p-2 border-b border-[#262930] space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={mediaQuery}
                  onChange={(e) => setMediaQuery(e.target.value)}
                  placeholder="Search footage, audio, titles..."
                  className="w-full bg-[#111214] border border-[#262930] rounded pl-8 pr-2.5 py-1 text-xs text-[#E6E8EC] placeholder:text-[#6B7280] focus:outline-none focus:border-[#E5734A]"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {(['All', 'A-Roll', 'B-Roll', 'Audio & SFX', 'Titles & FX'] as const).map((bin) => (
                  <button
                    key={bin}
                    type="button"
                    onClick={() => setBinFilter(bin)}
                    className={`px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap ${
                      binFilter === bin
                        ? 'bg-[#2C313A] text-[#F3F4F6]'
                        : 'text-[#8B929E] hover:text-[#D1D5DB]'
                    }`}
                  >
                    {bin}
                  </button>
                ))}
              </div>
            </div>

            {/* Clip List */}
            <div className="flex-1 overflow-y-auto studio-scroll p-2 space-y-1.5">
              {filteredMedia.map((asset) => {
                const isActive = sourceAsset.id === asset.id;
                return (
                  <div
                    key={asset.id}
                    onClick={() => {
                      setSourceAsset(asset);
                      setSourceTime(0);
                      setSourceIn(0);
                      setSourceOut(Math.min(4.5, asset.duration));
                    }}
                    className={`p-2 rounded border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#22262E] border-[#E5734A]'
                        : 'bg-[#14161A] border-[#24272E] hover:border-[#373C46]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {asset.thumbnail ? (
                        <img
                          src={asset.thumbnail}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-16 h-9 object-cover rounded shrink-0 border border-black/40"
                        />
                      ) : (
                        <div className="w-16 h-9 rounded shrink-0 bg-[#1B2228] border border-[#2D3642] flex items-center justify-center text-[10px] font-mono text-[#7CC4FA]">
                          {asset.kind === 'audio' ? 'WAV' : 'TITLE'}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#E6E8EC] truncate">{asset.name}</div>
                        <div className="text-[11px] text-[#8B929E] font-mono tabular-nums mt-0.5">
                          {asset.bin} · {asset.duration.toFixed(1)}s
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSourceAsset(asset);
                          setEditorState((prev) => {
                            pushHistory(prev.clips);
                            const track: TrackId =
                              asset.kind === 'title'
                                ? 'V2'
                                : asset.kind === 'audio'
                                  ? 'A2'
                                  : 'V1';
                            const end = prev.clips
                              .filter((c) => c.trackId === track)
                              .reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
                            const newClip = createClipFromAsset(asset, track, end);
                            return {
                              ...prev,
                              clips: [...prev.clips, newClip],
                              selectedClipIds: [newClip.id],
                            };
                          });
                        }}
                        className="px-2 py-0.5 text-[11px] bg-[#242830] hover:bg-[#323742] text-[#E6E8EC] rounded flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Add
                      </button>
                      {asset.kind === 'video' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditorState((prev) => {
                              pushHistory(prev.clips);
                              const newClip = createClipFromAsset(asset, 'V2', prev.playhead, {
                                duration: Math.min(4, asset.duration),
                              });
                              return {
                                ...prev,
                                clips: [...prev.clips, newClip],
                                selectedClipIds: [newClip.id],
                              };
                            });
                          }}
                          className="px-2 py-0.5 text-[11px] bg-[#242830] hover:bg-[#323742] text-[#93C5FD] rounded cursor-pointer"
                        >
                          Add to V2
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Center Viewers (Source + Program) */}
        <section className="flex-1 bg-[#111214] flex flex-col overflow-hidden min-w-0">
          <div className="flex-1 flex gap-3 p-3 overflow-hidden">
            {/* Source Viewer */}
            {layout !== 'timeline-focus' && (
              <div className="flex-1 bg-[#16181C] border border-[#262930] rounded flex flex-col overflow-hidden min-w-0">
                <div className="h-8 px-3 border-b border-[#262930] flex items-center justify-between shrink-0">
                  <span className="text-xs font-medium text-[#9AA1AC] truncate">
                    Source · {sourceAsset.name}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[#E6E8EC]">
                    {formatTimecode(sourceTime, 0)}
                  </span>
                </div>
                <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden">
                  {sourceAsset.thumbnail ? (
                    <img
                      src={sourceAsset.thumbnail}
                      alt={sourceAsset.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-center p-4">
                      <Film className="w-7 h-7 text-[#6B7280] mx-auto mb-2" />
                      <div className="text-xs font-medium text-[#D1D5DB]">{sourceAsset.name}</div>
                      <div className="text-[11px] text-[#8B929E] mt-1">{sourceAsset.description}</div>
                    </div>
                  )}
                </div>
                {/* Source Scrubber + Insert Controls */}
                <div className="p-2 border-t border-[#262930] bg-[#141619] space-y-1.5 shrink-0">
                  <input
                    type="range"
                    min={0}
                    max={sourceAsset.duration}
                    step={0.05}
                    value={sourceTime}
                    onChange={(e) => setSourceTime(parseFloat(e.target.value))}
                    className="w-full accent-[#38BDF8] h-1 bg-[#272A32] rounded cursor-pointer"
                  />
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSourceIn(Math.min(sourceTime, sourceOut - 0.5))}
                        className="px-2 py-0.5 bg-[#22252C] hover:bg-[#2E323B] text-[#D1D5DB] rounded cursor-pointer font-mono"
                      >
                        In ({sourceIn.toFixed(1)}s)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSourceOut(Math.max(sourceTime, sourceIn + 0.5))}
                        className="px-2 py-0.5 bg-[#22252C] hover:bg-[#2E323B] text-[#D1D5DB] rounded cursor-pointer font-mono"
                      >
                        Out ({sourceOut.toFixed(1)}s)
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => insertFromSource('insert')}
                        className="px-2.5 py-0.5 bg-[#252932] hover:bg-[#323743] text-[#E6E8EC] rounded cursor-pointer"
                      >
                        Insert (F9)
                      </button>
                      <button
                        type="button"
                        onClick={() => insertFromSource('append')}
                        className="px-2.5 py-0.5 bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] font-semibold rounded cursor-pointer"
                      >
                        Append
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Program / Timeline Viewer */}
            <div className="flex-1 bg-[#16181C] border border-[#262930] rounded flex flex-col overflow-hidden min-w-0">
              <div className="h-8 px-3 border-b border-[#262930] flex items-center justify-between shrink-0">
                <span className="text-xs font-medium text-[#D1D5DB] truncate">
                  {softwareDisplayName}
                </span>
                <span className="text-xs font-mono tabular-nums text-[#E5734A] font-medium">
                  {formatTimecode(editorState.playhead)}
                </span>
              </div>

              <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden">
                {/* Base V1 Composite */}
                {activeV1?.thumbnail ? (
                  <img
                    src={activeV1.thumbnail}
                    alt={activeV1.name}
                    referrerPolicy="no-referrer"
                    style={renderVideoLayerStyle(activeV1)}
                    className="w-full h-full object-contain transition-opacity duration-75"
                  />
                ) : (
                  <div className="text-xs font-mono text-[#525866]">TIMELINE GAP · BLACK</div>
                )}

                {/* V2 Overlay (Cutaway Video OR Title) */}
                {activeV2 && activeV2.kind === 'video' && activeV2.thumbnail && (
                  <img
                    src={activeV2.thumbnail}
                    alt={activeV2.name}
                    referrerPolicy="no-referrer"
                    style={renderVideoLayerStyle(activeV2)}
                    className="absolute inset-0 w-full h-full object-contain"
                  />
                )}

                {activeV2 && activeV2.kind === 'title' && activeV2.titleData && (
                  <div className="absolute inset-x-8 bottom-8 pointer-events-none">
                    <div className="inline-block bg-black/75 backdrop-blur-sm border border-white/15 px-4 py-2.5 rounded">
                      <div
                        className="font-semibold text-white leading-tight"
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: `${activeV2.titleData.fontSize}px`,
                        }}
                      >
                        {activeV2.titleData.headline}
                      </div>
                      {activeV2.titleData.subtitle && (
                        <div className="text-xs text-[#D1D5DB] mt-0.5">
                          {activeV2.titleData.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Live Audio Level Meter (Right edge inside viewer) */}
                <div
                  className="absolute right-2.5 top-3 bottom-3 w-3 bg-[#111214]/80 border border-[#2B2F37] rounded-sm p-0.5 flex flex-col justify-end gap-0.5"
                  title="Master Stereo Audio Level"
                >
                  <div
                    className="w-full rounded-xs transition-all duration-100"
                    style={{
                      height: `${audioLevelPercent}%`,
                      background:
                        audioLevelPercent > 85
                          ? '#EF4444'
                          : audioLevelPercent > 65
                            ? '#F59E0B'
                            : '#22C55E',
                    }}
                  />
                </div>
              </div>

              {/* Transport Controls */}
              <div className="h-10 px-3 border-t border-[#262930] bg-[#141619] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#8B929E]">
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{playbackSpeed === 0 ? 'PAUSED' : `${playbackSpeed}x`}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditorState((p) => ({ ...p, playhead: 0 }))}
                    title="Jump to Start"
                    className="p-1.5 text-[#9AA1AC] hover:text-white rounded cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlaybackSpeed((s) => (s === 0 ? 1 : 0))}
                    title="Play / Pause (Space)"
                    className="px-3 py-1 bg-[#252932] hover:bg-[#323743] text-[#F3F4F6] rounded flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                  >
                    {playbackSpeed === 0 ? (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Play
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorState((p) => ({ ...p, playhead: sequenceEnd }))}
                    title="Jump to End"
                    className="p-1.5 text-[#9AA1AC] hover:text-white rounded cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-[11px] font-mono tabular-nums text-[#8B929E]">
                  Dur {formatTimecode(sequenceEnd).slice(3)}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Inspector Panel */}
        {showInspector && (
          <div className="w-64 lg:w-72 shrink-0 h-full overflow-hidden">
            <InspectorPanel
              clip={selectedClip}
              onUpdateClip={(clipId, updater) => {
                setEditorState((prev) => ({
                  ...prev,
                  clips: prev.clips.map((c) => (c.id === clipId ? updater(c) : c)),
                }));
              }}
            />
          </div>
        )}
      </div>

      {/* Edit Toolbar Strip */}
      <div className="h-11 px-4 border-t border-[#262930] bg-[#181A1E] flex items-center justify-between gap-4 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'select', icon: MousePointer, label: 'Select (A)' },
              { id: 'trim', icon: SlidersHorizontal, label: 'Trim (T)' },
              { id: 'blade', icon: Scissors, label: 'Blade (B)' },
            ] as { id: EditTool; icon: React.ComponentType<{ className?: string }>; label: string }[]
          ).map((tool) => {
            const Icon = tool.icon;
            const active = editorState.activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setEditorState((p) => ({ ...p, activeTool: tool.id }));
                  flashKeyHud(tool.label.match(/\(([^)]+)\)/)?.[1] ?? '', tool.label);
                }}
                className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#E5734A] text-[#111214]'
                    : 'bg-[#21242B] text-[#C4C9D4] hover:text-white hover:bg-[#2A2E37]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tool.label}
              </button>
            );
          })}

          <div className="w-px h-5 bg-[#2B2F37] mx-1" />

          <button
            type="button"
            onClick={() => {
              splitAtPlayhead();
              flashKeyHud(`${modKeyLabel}+B`, 'Razor Split at Playhead');
            }}
            className="px-2.5 py-1.5 rounded text-xs font-medium bg-[#21242B] hover:bg-[#2A2E37] text-[#E6E8EC] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Scissors className="w-3.5 h-3.5 text-[#FBBF24]" />
            Split ({modKeyLabel}+B)
          </button>

          <button
            type="button"
            onClick={() => {
              deleteSelected(true);
              flashKeyHud('Shift+Backspace', 'Ripple Delete');
            }}
            disabled={editorState.selectedClipIds.length === 0}
            className="px-2.5 py-1.5 rounded text-xs font-medium bg-[#21242B] hover:bg-[#2A2E37] disabled:opacity-40 text-[#E6E8EC] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 text-[#F87171]" />
            Ripple Delete
          </button>

          <button
            type="button"
            onClick={() => {
              addCrossDissolveToSelected();
              flashKeyHud(`${modKeyLabel}+T`, 'Add Cross Dissolve');
            }}
            disabled={editorState.selectedClipIds.length === 0}
            className="px-2.5 py-1.5 rounded text-xs font-medium bg-[#21242B] hover:bg-[#2A2E37] disabled:opacity-40 text-[#E6E8EC] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#7CC4FA]" />
            Cross Dissolve
          </button>

          <div className="w-px h-5 bg-[#2B2F37] mx-1" />

          <button
            type="button"
            onClick={() => {
              setEditorState((p) => ({ ...p, snapping: !p.snapping }));
              flashKeyHud('N', 'Toggle Snapping');
            }}
            title="Toggle Magnetic Snapping (N)"
            className={`p-1.5 rounded cursor-pointer ${
              editorState.snapping
                ? 'bg-[#263244] text-[#7CC4FA]'
                : 'text-[#8B929E] hover:text-white'
            }`}
          >
            <Magnet className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setEditorState((p) => ({ ...p, linkedSelection: !p.linkedSelection }));
              flashKeyHud(`${modKeyLabel}+Shift+L`, 'Toggle Linked Selection');
            }}
            title="Toggle Linked Selection"
            className={`p-1.5 rounded cursor-pointer ${
              editorState.linkedSelection
                ? 'bg-[#263244] text-[#7CC4FA]'
                : 'text-[#8B929E] hover:text-white'
            }`}
          >
            <Link2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              addMarkerAtPlayhead();
              flashKeyHud('M', 'Add Marker');
            }}
            title="Add Marker (M)"
            className="p-1.5 rounded text-[#9AA1AC] hover:text-white cursor-pointer"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>

        {/* Keystroke Feedback HUD + Undo/Redo + Zoom */}
        <div className="flex items-center gap-3 shrink-0">
          {keyHud && (
            <div className="px-2.5 py-1 bg-[#111214] border border-[#E5734A]/60 rounded flex items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-[#E5734A]">{keyHud.keys}</span>
              <span className="text-[#D1D5DB]">{keyHud.label}</span>
            </div>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={undo}
              disabled={history.length === 0}
              title={`Undo (${modKeyLabel}+Z)`}
              className="p-1.5 rounded text-[#9AA1AC] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoStack.length === 0}
              title={`Redo (${modKeyLabel}+Shift+Z)`}
              className="p-1.5 rounded text-[#9AA1AC] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setEditorState((p) => ({ ...p, zoomPxPerSec: Math.max(30, p.zoomPxPerSec - 14) }))
              }
              title="Zoom Out"
              className="p-1.5 text-[#9AA1AC] hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setEditorState((p) => ({ ...p, zoomPxPerSec: 48 }))}
              title="Zoom to Fit (Shift+Z)"
              className="p-1.5 text-[#9AA1AC] hover:text-white cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setEditorState((p) => ({ ...p, zoomPxPerSec: Math.min(130, p.zoomPxPerSec + 14) }))
              }
              title="Zoom In"
              className="p-1.5 text-[#9AA1AC] hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Lower Multi-Track Magnetic Timeline */}
      <div className="h-[268px] shrink-0 flex flex-col">
        <TimelineTrackArea
          clips={editorState.clips}
          tracks={editorState.tracks}
          markers={editorState.markers}
          playhead={editorState.playhead}
          inPoint={editorState.inPoint}
          outPoint={editorState.outPoint}
          selectedClipIds={editorState.selectedClipIds}
          activeTool={editorState.activeTool}
          snapping={editorState.snapping}
          zoomPxPerSec={editorState.zoomPxPerSec}
          onScrub={(nextT) => {
            setPlaybackSpeed(0);
            setEditorState((prev) => ({ ...prev, playhead: nextT }));
          }}
          onSelectClip={(clipId, multi) => {
            setEditorState((prev) => {
              let nextIds = multi
                ? prev.selectedClipIds.includes(clipId)
                  ? prev.selectedClipIds.filter((x) => x !== clipId)
                  : [...prev.selectedClipIds, clipId]
                : [clipId];

              if (prev.linkedSelection && !multi) {
                const clicked = prev.clips.find((c) => c.id === clipId);
                if (clicked?.linkedClipId) {
                  nextIds = [clipId, clicked.linkedClipId];
                }
              }
              return { ...prev, selectedClipIds: nextIds };
            });
          }}
          onMoveClip={(clipId, newStart) => {
            setEditorState((prev) => {
              const target = prev.clips.find((c) => c.id === clipId);
              if (!target) return prev;
              const delta = newStart - target.startTime;
              const moveLinked = prev.linkedSelection ? target.linkedClipId : undefined;
              return {
                ...prev,
                clips: prev.clips.map((c) => {
                  if (c.id === clipId) return { ...c, startTime: newStart };
                  if (moveLinked && c.id === moveLinked) {
                    return { ...c, startTime: Math.max(0, c.startTime + delta) };
                  }
                  return c;
                }),
              };
            });
          }}
          onTrimClip={(clipId, edge, newTime) => {
            setEditorState((prev) => ({
              ...prev,
              clips: prev.clips.map((c) => {
                if (c.id !== clipId) return c;
                if (edge === 'left') {
                  const clampedStart = Math.max(0, Math.min(newTime, c.startTime + c.duration - 0.4));
                  const diff = clampedStart - c.startTime;
                  return {
                    ...c,
                    startTime: clampedStart,
                    duration: c.duration - diff,
                    sourceIn: Math.max(0, c.sourceIn + diff),
                  };
                }
                const nextDuration = Math.max(0.4, Math.min(c.maxDuration, newTime - c.startTime));
                return { ...c, duration: nextDuration };
              }),
            }));
          }}
          onBladeSplitAt={(clipId, splitTime) => {
            splitClipAt(clipId, splitTime);
            flashKeyHud('Blade', 'Split Clip');
          }}
          onToggleTrackFlag={(trackId, flag) => {
            setEditorState((prev) => ({
              ...prev,
              tracks: prev.tracks.map((tr) =>
                tr.id === trackId ? { ...tr, [flag]: !tr[flag] } : tr
              ),
            }));
          }}
        />
      </div>
    </div>
  );
}
