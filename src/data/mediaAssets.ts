import { MediaAsset, TimelineClip } from '../types/editor';
import { createClipFromAsset } from '../engine/clipFactory';
import { assetUrl } from '../media/assetUrl';

// Clip construction lives in the engine; re-exported here for existing imports.
export { createClipFromAsset, nextClipId, DEFAULT_GRADE, DEFAULT_KEYFRAMES, DEFAULT_TRANSFORM } from '../engine/clipFactory';

const IMG = (file: string) => assetUrl(`src/assets/images/${file}`);

export const MEDIA_ASSETS: MediaAsset[] = [
  {
    id: 'asset-interview',
    src: 'media/interview.mp4',
    syncAudioAssetId: 'asset-dialogue-a1',
    name: 'A001_Interview_Sarah.mov',
    bin: 'A-Roll',
    kind: 'video',
    duration: 12,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: IMG('clip_interview_studio_1797583858404.jpg'),
    description: 'Studio A-Roll interview with filmmaker Sarah Jenkins (natural window key).',
  },
  {
    id: 'asset-city',
    src: 'media/city.mp4',
    name: 'B002_City_Dusk_Timelapse.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 8,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: IMG('clip_city_timelapse_1797583856647.jpg'),
    description: 'Downtown dusk avenue timelapse with warm street light trails.',
  },
  {
    id: 'asset-coffee',
    src: 'media/coffee.mp4',
    name: 'B003_Espresso_Pour_CU.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 6,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: IMG('clip_coffee_broll_1797583856141.jpg'),
    description: 'Macro close-up of espresso extraction with tungsten rim light.',
  },
  {
    id: 'asset-mountain',
    src: 'media/mountain.mp4',
    name: 'B004_Ridge_Sunrise_Drone.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 9,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: IMG('clip_mountain_drone_1797583857642.jpg'),
    description: 'Wide aerial drone pass over misty evergreen ridge at sunrise.',
  },
  {
    id: 'asset-runner',
    src: 'media/runner.mp4',
    name: 'B005_Bridge_Runner_Dawn.mov',
    bin: 'B-Roll',
    kind: 'video',
    duration: 7,
    fps: 24,
    resolution: '3840x2160',
    thumbnail: IMG('clip_neon_runner_1797583856111.jpg'),
    description: 'Blue-hour tracking shot of runner pausing along urban bridge.',
  },
  {
    id: 'asset-dialogue-a1',
    src: 'media/dialogue.m4a',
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
    src: 'media/music.m4a',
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
    src: 'media/whoosh.m4a',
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

export function getAsset(id: string): MediaAsset {
  const asset = MEDIA_ASSETS.find((a) => a.id === id);
  if (!asset) throw new Error(`Unknown media asset ${id}`);
  return asset;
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
      linkId: 'sandbox-link-1',
    }),
    createClipFromAsset(coffee, 'V1', 6, {
      id: 'sandbox-v1-2',
      duration: 4.5,
      transitionIn: { type: 'cross-dissolve', duration: 0.625 },
    }),
    createClipFromAsset(mountain, 'V1', 10.5, {
      id: 'sandbox-v1-3',
      duration: 5.5,
    }),
    createClipFromAsset(title, 'V2', 1.2, {
      id: 'sandbox-v2-1',
      duration: 4,
    }),
    createClipFromAsset(dialogue, 'A1', 0, {
      id: 'sandbox-a1-1',
      duration: 6,
      linkId: 'sandbox-link-1',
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
