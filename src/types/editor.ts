export type SoftwareId = 'davinci' | 'after-effects' | 'capcut';

export type WorkspaceLayout = 'standard' | 'dual-viewer' | 'timeline-focus';

export type OSProfile = 'mac' | 'win';

export type NavSection = 'simulator' | 'shortcuts' | 'demonstrations' | 'challenges' | 'progress';

export type EditTool = 'select' | 'trim' | 'dynamic-trim' | 'blade';

export type TrackId = 'V2' | 'V1' | 'A1' | 'A2';

export interface MediaAsset {
  id: string;
  name: string;
  bin: 'A-Roll' | 'B-Roll' | 'Audio & SFX' | 'Titles & FX';
  kind: 'video' | 'audio' | 'title';
  duration: number; // seconds — full source media length
  fps: number;
  resolution?: string;
  /**
   * Playable media file, relative to the app base URL (e.g. 'media/interview.mp4').
   * Titles are generators and have no file. See docs/ARCHITECTURE.md › Media.
   */
  src?: string;
  /** Sync-sound partner: editing this video asset onto the timeline also places this audio asset, linked. */
  syncAudioAssetId?: string;
  thumbnail?: string;
  waveformSeed?: number[];
  defaultColor?: string;
  description: string;
  titlePreset?: {
    headline: string;
    subtitle: string;
  };
}

export interface ClipColorGrade {
  exposure: number; // -100 to 100
  contrast: number; // -50 to 50
  saturation: number; // -100 to 100
  temperature: number; // -50 to 50
}

export interface ClipTransform {
  zoom: number; // 0.5 to 2.5 (1 = 100%)
  posX: number; // -200 to 200 px
  posY: number; // -200 to 200 px
  rotation: number; // -45 to 45 deg
  cropLeft: number; // 0 to 40 %
  cropRight: number; // 0 to 40 %
}

export interface ClipKeyframes {
  enabled: boolean;
  startZoom: number;
  endZoom: number;
  startPosY: number;
  endPosY: number;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  name: string;
  trackId: TrackId;
  kind: 'video' | 'audio' | 'title';
  startTime: number; // timeline start in seconds
  duration: number; // visible duration on timeline in seconds
  sourceIn: number; // media offset in seconds
  maxDuration: number; // full source media length (source out may never exceed this, except titles)
  /**
   * Link group: every clip sharing a linkId is linked (e.g. picture + sync sound).
   * Invariant: a group has >= 2 members and at most one member per track.
   */
  linkId?: string;
  /**
   * Identity of the clip this one was derived from (by split / overwrite). Stable across edits, so
   * challenge evaluation can check "the interview clip" no matter how many times it was cut.
   * Defaults to the clip's own id.
   */
  originClipId?: string;
  /** @deprecated legacy pairwise link; converted to linkId by normalizeClips(). Do not write. */
  linkedClipId?: string;
  thumbnail?: string;
  waveformSeed?: number[];
  volumeDb: number; // -36 to +12
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  muted?: boolean;
  transitionIn?: {
    type: 'cross-dissolve' | 'dip-to-color';
    duration: number;
  };
  transitionOut?: {
    type: 'cross-dissolve' | 'dip-to-color';
    duration: number;
  };
  transform: ClipTransform;
  keyframes: ClipKeyframes;
  grade: ClipColorGrade;
  titleData?: {
    headline: string;
    subtitle: string;
    fontSize: number;
    yOffset: number;
  };
}

export interface TrackState {
  id: TrackId;
  label: string;
  kind: 'video' | 'audio';
  muted: boolean;
  solo: boolean;
  locked: boolean;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: 'blue' | 'amber' | 'emerald' | 'coral';
}

/**
 * The undoable editing document. Everything in here is captured by undo/redo.
 * Owned by src/engine (reducer); UI must never mutate it directly.
 */
export interface EditorDocument {
  clips: TimelineClip[];
  tracks: TrackState[];
  markers: TimelineMarker[];
  inPoint: number | null;
  outPoint: number | null;
  selectedClipIds: string[];
  /**
   * The clip the user clicked most recently (the Inspector target). Always one of
   * `selectedClipIds`, or null when nothing is selected. With Linked Selection a click selects the
   * whole link group, but only the clicked clip becomes primary. Read it with `primaryClip(doc)`.
   */
  primaryClipId: string | null;
  /** Monotonic counter used for deterministic id generation inside the reducer. */
  seq: number;
}

/** Non-undoable editor UI state (tool, toggles, zoom). Playhead lives in the playback engine. */
export interface EditorViewState {
  activeTool: EditTool;
  snapping: boolean;
  linkedSelection: boolean;
  zoomPxPerSec: number;
}

/** Initial content for the simulator (sandbox, demo preset, challenge). */
export interface TimelinePreset {
  clips: TimelineClip[];
  playhead: number;
  markers?: TimelineMarker[];
}

export type ShortcutCategory =
  | 'Timeline Navigation'
  | 'Cutting & Trimming'
  | 'Tools & Modes'
  | 'Track & View'
  | 'Color & Audio';

export interface DemoStep {
  title: string;
  explanation: string;
  keystroke: string[];
  highlightZone: 'media-pool' | 'source-viewer' | 'program-viewer' | 'toolbar' | 'timeline' | 'inspector';
  targetControlLabel: string;
  playheadTarget: number;
  previewNote: string;
}

export interface VisualDemonstration {
  id: string;
  level: number; // 1 to 7
  levelTitle: string;
  title: string;
  software: SoftwareId;
  durationLabel: string;
  summary: string;
  originalSummary: string;
  finalSummary: string;
  previewImage: string;
  finalPreviewImage: string;
  steps: DemoStep[];
  simulatorPreset: TimelinePreset;
}

export type ChallengeCategory =
  | 'Basic Editing'
  | 'Storytelling & Pacing'
  | 'Audio'
  | 'Visual Editing'
  | 'Advanced Techniques';

/** Context given to every challenge criterion. See src/challenges/evaluator.ts. */
export interface ChallengeEvaluationContext {
  /** Document as the learner left it. */
  doc: EditorDocument;
  /** Document the challenge started from. */
  initial: EditorDocument;
  /** Command ids the learner executed during the attempt. */
  usedCommands: string[];
}

export interface CriterionOutcome {
  passed: boolean;
  /** Human-readable explanation shown when the criterion fails. */
  detail?: string;
}

export interface ChallengeCriterion {
  id: string;
  label: string;
  check: (ctx: ChallengeEvaluationContext) => boolean | CriterionOutcome;
}

export interface EditingChallenge {
  id: string;
  level: number; // 1 to 7
  category: ChallengeCategory;
  title: string;
  software: SoftwareId;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  estimatedMinutes: number;
  objective: string;
  referenceSummary: string;
  requiredShortcuts: string[];
  hints: string[];
  initialState: TimelinePreset;
  criteria: ChallengeCriterion[];
}

export interface ShortcutStats {
  attempts: number;
  correct: number;
  totalResponseMs: number;
  missedCount: number;
  lastPracticedAt?: number;
}

export interface CustomMapping {
  /** Chord strings, e.g. 'Cmd+Shift+B'. Undefined = use the default binding on that OS. */
  mac?: string;
  win?: string;
}

export interface ChallengeAttemptRecord {
  attempts: number;
  bestScore: number; // 0-100, share of criteria passed
  lastScore: number;
  lastAttemptAt: number;
}

export type PracticeArea = 'simulator' | 'shortcuts' | 'demonstrations' | 'challenges';

/** Persisted learner progress (schema v2). See src/persistence. */
export interface UserProgress {
  schemaVersion: 2;
  /** Completion: challenge passed at least once. */
  completedChallenges: Record<string, { score: number; completedAt: number; shortcutsUsed: number }>;
  /** Proficiency inputs: every verification attempt, passed or not. */
  challengeAttempts: Record<string, ChallengeAttemptRecord>;
  completedDemos: string[];
  /** Keyed by shortcut binding id (e.g. 'dr-split-playhead'). */
  shortcutStats: Record<string, ShortcutStats>;
  /** Keyed by shortcut binding id. */
  customMappings: Record<string, CustomMapping>;
  osProfile: OSProfile;
  skipIntro: boolean;
  /** Actual measured active practice time, in seconds. */
  practiceSeconds: number;
  practiceSecondsByArea: Record<PracticeArea, number>;
  /** Selected product version per software (e.g. { davinci: '19' }). */
  softwareVersions: Partial<Record<SoftwareId, string>>;
}
