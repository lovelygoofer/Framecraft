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
  duration: number; // seconds
  fps: number;
  resolution?: string;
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
  maxDuration: number; // full source media length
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

export interface EditorState {
  clips: TimelineClip[];
  tracks: TrackState[];
  markers: TimelineMarker[];
  playhead: number;
  inPoint: number | null;
  outPoint: number | null;
  selectedClipIds: string[];
  activeTool: EditTool;
  snapping: boolean;
  linkedSelection: boolean;
  zoomPxPerSec: number;
}

export type ShortcutCategory =
  | 'Timeline Navigation'
  | 'Cutting & Trimming'
  | 'Tools & Modes'
  | 'Track & View'
  | 'Color & Audio';

export interface ShortcutItem {
  id: string;
  software: SoftwareId;
  category: ShortcutCategory;
  action: string;
  description: string;
  macKeys: string[]; // e.g. ['Cmd', 'B'] or ['B']
  winKeys: string[]; // e.g. ['Ctrl', 'B'] or ['B']
  codeKey: string; // normalized primary key e.g. 'KeyB'
  requiresMod?: boolean; // Cmd/Ctrl
  requiresShift?: boolean;
  requiresAlt?: boolean;
  visualEffect: string;
}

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
  simulatorPreset: {
    clips: TimelineClip[];
    playhead: number;
    markers?: TimelineMarker[];
  };
}

export type ChallengeCategory =
  | 'Basic Editing'
  | 'Storytelling & Pacing'
  | 'Audio'
  | 'Visual Editing'
  | 'Advanced Techniques';

export interface ChallengeCriterion {
  id: string;
  label: string;
  check: (state: EditorState, usedShortcuts: string[]) => boolean;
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
  initialState: {
    clips: TimelineClip[];
    playhead: number;
    markers?: TimelineMarker[];
  };
  criteria: ChallengeCriterion[];
}

export interface ShortcutStats {
  attempts: number;
  correct: number;
  totalResponseMs: number;
  missedCount: number;
  lastPracticedAt?: number;
}

export interface UserProgress {
  completedChallenges: Record<string, { score: number; completedAt: number; shortcutsUsed: number }>;
  completedDemos: string[];
  shortcutStats: Record<string, ShortcutStats>;
  customMappings: Record<string, { macKeys: string[]; winKeys: string[] }>;
  osProfile: OSProfile;
  skipIntro: boolean;
  totalPracticeMinutes: number;
}
