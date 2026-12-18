import { ClipColorGrade, ClipKeyframes, ClipTransform, MediaAsset, TimelineClip, TrackId } from '../types/editor';

export const DEFAULT_TRANSFORM: ClipTransform = {
  zoom: 1,
  posX: 0,
  posY: 0,
  rotation: 0,
  cropLeft: 0,
  cropRight: 0,
};

export const DEFAULT_KEYFRAMES: ClipKeyframes = {
  enabled: false,
  startZoom: 1,
  endZoom: 1.15,
  startPosY: 0,
  endPosY: 0,
};

export const DEFAULT_GRADE: ClipColorGrade = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
};

export const MEDIA_ASSETS: MediaAsset[] = [
  {
    id: 'asset-interview',
    name: 'A001_Interview_Sarah.mov',
    bin: 'A-Roll',
    kind: 'video',
    duration: 12,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: '/src/assets/images/clip_interview_studio_1797583858404.jpg',
    description: 'Studio A-Roll interview with filmmaker Sarah Jenkins (natural window key).',
  },
  {
    id: 'asset-city',
    name: 'B002_City_Dusk_Timelapse.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 8,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: '/src/assets/images/clip_city_timelapse_1797583856647.jpg',
    description: 'Downtown dusk avenue timelapse with warm street light trails.',
  },
  {
    id: 'asset-coffee',
    name: 'B003_Espresso_Pour_CU.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 6,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: '/src/assets/images/clip_coffee_broll_1797583856141.jpg',
    description: 'Macro close-up of espresso extraction with tungsten rim light.',
  },
  {
    id: 'asset-mountain',
    name: 'B004_Ridge_Sunrise_Drone.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 9,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: '/src/assets/images/clip_mountain_drone_1797583857642.jpg',
    description: 'Wide aerial drone pass over misty evergreen ridge at sunrise.',
  },
  {
    id: 'asset-runner',
    name: 'B005_Bridge_Runner_Dawn.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 7,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: '/src/assets/images/clip_neon_runner_1797583856111.jpg',
    description: 'Blue-hour tracking shot of runner pausing along urban bridge.',
  },
  {
    id: 'asset-dialogue-a1',
    name: 'A001_Interview_Boom.wav',
    bin: 'Audio & SFX',
    kind: 'audio',
    duration: 12,
    fps: 24,
    waveformSeed: [0.45, 0.72, 0.65, 0.81, 0.3, 0.08, 0.06, 0.09, 0.76, 0.85, 0.62, 0.78, 0.4, 0.69, 0.55],
    description: 'Clean shotgun dialogue track synced to Sarah interview.',
  },
  {
    id: 'asset-music-bed',
    name: 'M01_Warm_Pulse_Underscore.wav',
    bin: 'Audio & SFX',
    kind: 'audio',
    duration: 24,
    fps: 24,
    waveformSeed: [0.55, 0.62, 0.58, 0.66, 0.7, 0.61, 0.64, 0.68, 0.59, 0.65, 0.72, 0.63, 0.6, 0.67, 0.58],
    description: 'Ambient documentary underscore bed (48 kHz / 24-bit).',
  },
  {
    id: 'asset-whoosh-sfx',
    name: 'SFX_Soft_Transition_Air.wav',
    bin: 'Audio & SFX',
    kind: 'audio',
    duration: 2,
    fps: 24,
    waveformSeed: [0.1, 0.25, 0.55, 0.92, 0.64, 0.3, 0.12],
    description: 'Subtle cinematic air whoosh for visual transitions.',
  },
  {
    id: 'asset-title-lower',
    name: 'Title_Lower_Third_Clean',
    bin: 'Titles & FX',
    kind: 'title',
    duration: 5,
    fps: 24,
    description: 'Minimalist documentary lower-third nameplate.',
    titlePreset: {
      headline: 'Sarah Jenkins',
      subtitle: 'Documentary Filmmaker',
    },
  },
  {
    id: 'asset-title-opener',
    name: 'Title_Chapter_Card',
    bin: 'Titles & FX',
    kind: 'title',
    duration: 4,
    fps: 24,
    description: 'Centered editorial chapter opener title.',
    titlePreset: {
      headline: 'Morning Craft',
      subtitle: 'Episode 01 · Seattle',
    },
  },
];

let clipSeq = 100;
export function nextClipId(prefix = 'clip'): string {
  clipSeq += 1;
  return `${prefix}-${clipSeq}`;
}

export function createClipFromAsset(
  asset: MediaAsset,
  trackId: TrackId,
  startTime: number,
  overrides: Partial<TimelineClip> = {}
): TimelineClip {
  return {
    id: overrides.id ?? nextClipId(),
    assetId: asset.id,
    name: asset.name,
    trackId,
    kind: asset.kind,
    startTime,
    duration: overrides.duration ?? asset.duration,
    sourceIn: overrides.sourceIn ?? 0,
    maxDuration: asset.duration,
    thumbnail: asset.thumbnail,
    waveformSeed: asset.waveformSeed,
    volumeDb: overrides.volumeDb ?? (asset.bin === 'Audio & SFX' && asset.id === 'asset-music-bed' ? -6 : 0),
    fadeIn: overrides.fadeIn ?? 0,
    fadeOut: overrides.fadeOut ?? 0,
    transform: { ...DEFAULT_TRANSFORM, ...(overrides.transform ?? {}) },
    keyframes: { ...DEFAULT_KEYFRAMES, ...(overrides.keyframes ?? {}) },
    grade: { ...DEFAULT_GRADE, ...(overrides.grade ?? {}) },
    titleData: asset.titlePreset
      ? {
          headline: asset.titlePreset.headline,
          subtitle: asset.titlePreset.subtitle,
          fontSize: 24,
          yOffset: 0,
        }
      : overrides.titleData,
    ...overrides,
  };
}

export function getDefaultSandboxClips(): TimelineClip[] {
  const interview = MEDIA_ASSETS.find((a) => a.id === 'asset-interview')!;
  const coffee = MEDIA_ASSETS.find((a) => a.id === 'asset-coffee')!;
  const mountain = MEDIA_ASSETS.find((a) => a.id === 'asset-mountain')!;
  const dialogue = MEDIA_ASSETS.find((a) => a.id === 'asset-dialogue-a1')!;
  const music = MEDIA_ASSETS.find((a) => a.id === 'asset-music-bed')!;
  const title = MEDIA_ASSETS.find((a) => a.id === 'asset-title-lower')!;

  return [
    createClipFromAsset(interview, 'V1', 0, {
      id: 'sandbox-v1-1',
      duration: 6,
      linkedClipId: 'sandbox-a1-1',
    }),
    createClipFromAsset(coffee, 'V1', 6, {
      id: 'sandbox-v1-2',
      duration: 4.5,
      transitionIn: { type: 'cross-dissolve', duration: 0.6 },
    }),
    createClipFromAsset(mountain, 'V1', 10.5, {
      id: 'sandbox-v1-3',
      duration: 5.5,
    }),
    createClipFromAsset(title, 'V2', 1.2, {
      id: 'sandbox-v2-1',
      duration: 4.0,
    }),
    createClipFromAsset(dialogue, 'A1', 0, {
      id: 'sandbox-a1-1',
      duration: 6,
      linkedClipId: 'sandbox-v1-1',
      volumeDb: 0,
    }),
    createClipFromAsset(music, 'A2', 0, {
      id: 'sandbox-a2-1',
      duration: 16,
      volumeDb: -16,
      fadeIn: 0.8,
      fadeOut: 1.2,
    }),
  ];
}
