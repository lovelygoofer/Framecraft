import { EditingChallenge } from '../types/editor';
import { createClipFromAsset, MEDIA_ASSETS } from './mediaAssets';

const asset = (id: string) => MEDIA_ASSETS.find((a) => a.id === id)!;

export const EDITING_CHALLENGES: EditingChallenge[] = [
  {
    id: 'ch-basic-split-remove',
    level: 3,
    category: 'Basic Editing',
    title: 'Split & Ripple Delete Unwanted Footage',
    software: 'davinci',
    difficulty: 'Beginner',
    estimatedMinutes: 3,
    objective:
      'Cut out the 2.5-second silent pause between the two markers (3.5s to 6.0s) and close the gap so the interview plays continuously without dead air.',
    referenceSummary: 'Single seamless sequence ~7.0s long with zero gaps between V1 segments.',
    requiredShortcuts: ['Cmd/Ctrl + B (or Blade B)', 'Shift + Backspace (Ripple Delete)'],
    hints: [
      'Move the playhead to 3.5s (the amber marker) and press Cmd+B / Ctrl+B to split the clip.',
      'Move the playhead to 6.0s (the emerald marker) and press Cmd+B / Ctrl+B again.',
      'Select the middle segment (3.5s–6.0s) and press Shift+Backspace to Ripple Delete and close the gap.',
    ],
    initialState: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, {
          id: 'ch1-v1',
          duration: 9.5,
          linkedClipId: 'ch1-a1',
        }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, {
          id: 'ch1-a1',
          duration: 9.5,
          linkedClipId: 'ch1-v1',
        }),
      ],
      playhead: 3.5,
      markers: [
        { id: 'ch1-m1', time: 3.5, label: 'Cut In (3.5s)', color: 'amber' },
        { id: 'ch1-m2', time: 6.0, label: 'Cut Out (6.0s)', color: 'emerald' },
      ],
    },
    criteria: [
      {
        id: 'c1-split',
        label: 'Split the interview clip into at least two segments',
        check: (state) => state.clips.filter((c) => c.trackId === 'V1').length >= 2,
      },
      {
        id: 'c1-duration',
        label: 'Remove ~2.5s of dead air (total V1 duration between 6.2s and 7.6s)',
        check: (state) => {
          const total = state.clips
            .filter((c) => c.trackId === 'V1')
            .reduce((acc, c) => acc + c.duration, 0);
          return total >= 6.2 && total <= 7.6;
        },
      },
      {
        id: 'c1-no-gap',
        label: 'Close the timeline gap (no gap > 0.15s between V1 clips)',
        check: (state) => {
          const v1 = state.clips
            .filter((c) => c.trackId === 'V1')
            .sort((a, b) => a.startTime - b.startTime);
          if (v1.length < 2) return false;
          if (v1[0].startTime > 0.15) return false;
          for (let i = 1; i < v1.length; i++) {
            const gap = v1[i].startTime - (v1[i - 1].startTime + v1[i - 1].duration);
            if (gap > 0.15) return false;
          }
          return true;
        },
      },
    ],
  },
  {
    id: 'ch-story-montage',
    level: 3,
    category: 'Storytelling & Pacing',
    title: 'Tighten a 3-Shot Morning Montage',
    software: 'davinci',
    difficulty: 'Beginner',
    estimatedMinutes: 4,
    objective:
      'Trim these three long B-Roll shots down into a punchy rhythmic montage where each clip lasts 3.0 seconds or less and sits flush back-to-back.',
    referenceSummary: '3 sequential B-Roll clips on V1, each ≤ 3.0s, totaling 6.0s–9.0s with zero gaps.',
    requiredShortcuts: ['Drag Clip Edges (Trim)', 'N (Snapping)', 'Shift + Backspace'],
    hints: [
      'Use Selection Mode (A) and drag the right edge of each clip inward until its duration is ≤ 3.0s.',
      'Ensure Snapping (N) is active, then drag clips left so they snap tightly end-to-end with no black gaps.',
    ],
    initialState: {
      clips: [
        createClipFromAsset(asset('asset-city'), 'V1', 0, { id: 'ch2-v1', duration: 6.5 }),
        createClipFromAsset(asset('asset-coffee'), 'V1', 6.5, { id: 'ch2-v2', duration: 5.5 }),
        createClipFromAsset(asset('asset-mountain'), 'V1', 12.0, { id: 'ch2-v3', duration: 6.0 }),
      ],
      playhead: 0,
    },
    criteria: [
      {
        id: 'c2-count',
        label: 'Keep all 3 B-Roll clips on Track V1',
        check: (state) => state.clips.filter((c) => c.trackId === 'V1').length >= 3,
      },
      {
        id: 'c2-pacing',
        label: 'Trim every V1 clip to 3.2s or shorter for snappy pacing',
        check: (state) => {
          const v1 = state.clips.filter((c) => c.trackId === 'V1');
          return v1.length >= 3 && v1.every((c) => c.duration <= 3.2);
        },
      },
      {
        id: 'c2-flush',
        label: 'Eliminate all gaps between V1 clips',
        check: (state) => {
          const v1 = state.clips
            .filter((c) => c.trackId === 'V1')
            .sort((a, b) => a.startTime - b.startTime);
          if (v1.length < 3 || v1[0].startTime > 0.15) return false;
          for (let i = 1; i < v1.length; i++) {
            const gap = v1[i].startTime - (v1[i - 1].startTime + v1[i - 1].duration);
            if (Math.abs(gap) > 0.15) return false;
          }
          return true;
        },
      },
    ],
  },
  {
    id: 'ch-audio-balance',
    level: 4,
    category: 'Audio',
    title: 'Balance Dialogue & Duck Underscore Music',
    software: 'davinci',
    difficulty: 'Beginner',
    estimatedMinutes: 3,
    objective:
      'Fix an overpowering music mix: boost A1 spoken dialogue to at least +2 dB, duck A2 background music to -16 dB or lower, and add at least a 0.5s Fade In on the music.',
    referenceSummary: 'Clear vocal presence on A1 (+2 dB+) over warm, faded underscore on A2 (-16 dB or lower).',
    requiredShortcuts: ['Click Clip -> Inspector Audio Tab'],
    hints: [
      'Click the A1 dialogue clip, open the Audio tab in the right Inspector, and raise Volume to +2 dB or higher.',
      'Click the A2 music clip and pull Volume down to -16 dB or lower.',
      'Increase the Fade In slider on the A2 music clip to at least 0.5s.',
    ],
    initialState: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'ch3-v1', duration: 8, linkedClipId: 'ch3-a1' }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, { id: 'ch3-a1', duration: 8, linkedClipId: 'ch3-v1', volumeDb: -4 }),
        createClipFromAsset(asset('asset-music-bed'), 'A2', 0, { id: 'ch3-a2', duration: 8, volumeDb: 2, fadeIn: 0, fadeOut: 0 }),
      ],
      playhead: 1.5,
    },
    criteria: [
      {
        id: 'c3-dialogue',
        label: 'Raise A1 Dialogue volume to +2 dB or higher',
        check: (state) => {
          const a1 = state.clips.find((c) => c.trackId === 'A1');
          return Boolean(a1 && a1.volumeDb >= 2);
        },
      },
      {
        id: 'c3-music',
        label: 'Duck A2 Music volume to -16 dB or lower',
        check: (state) => {
          const a2 = state.clips.find((c) => c.trackId === 'A2');
          return Boolean(a2 && a2.volumeDb <= -16);
        },
      },
      {
        id: 'c3-fade',
        label: 'Add a Fade In (≥ 0.5s) to the A2 Music track',
        check: (state) => {
          const a2 = state.clips.find((c) => c.trackId === 'A2');
          return Boolean(a2 && a2.fadeIn >= 0.5);
        },
      },
    ],
  },
  {
    id: 'ch-visual-titles-dissolve',
    level: 5,
    category: 'Visual Editing',
    title: 'Add Lower Third Title & Cross Dissolve',
    software: 'davinci',
    difficulty: 'Beginner',
    estimatedMinutes: 4,
    objective:
      'Add a Lower Third title clip from the Media Pool onto Track V2, customize the headline text, and apply a Cross Dissolve transition onto the second video clip on V1.',
    referenceSummary: 'Custom Lower Third overlay stacked on V2 plus smooth Cross Dissolve into B-Roll.',
    requiredShortcuts: ['Cmd/Ctrl + T (Add Transition)'],
    hints: [
      'Open the Titles & FX bin in the Media Pool and click "Add to V2" on Title_Lower_Third_Clean.',
      'Select the new V2 clip and edit its Headline text in the Inspector Title tab.',
      'Click the second V1 clip (Espresso) and press Cmd+T / Ctrl+T (or click Transition in Toolbar).',
    ],
    initialState: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'ch4-v1', duration: 5.5 }),
        createClipFromAsset(asset('asset-coffee'), 'V1', 5.5, { id: 'ch4-v2', duration: 5.0 }),
      ],
      playhead: 2.0,
    },
    criteria: [
      {
        id: 'c4-title',
        label: 'Place a Title clip on Track V2',
        check: (state) => state.clips.some((c) => c.trackId === 'V2' && c.kind === 'title'),
      },
      {
        id: 'c4-title-edited',
        label: 'Customize the V2 Title headline text',
        check: (state) =>
          state.clips.some(
            (c) =>
              c.trackId === 'V2' &&
              c.kind === 'title' &&
              c.titleData &&
              c.titleData.headline.trim().length > 0 &&
              c.titleData.headline !== 'Sarah Jenkins'
          ),
      },
      {
        id: 'c4-dissolve',
        label: 'Apply a Cross Dissolve transition to a V1 clip',
        check: (state) => state.clips.some((c) => c.trackId === 'V1' && Boolean(c.transitionIn)),
      },
    ],
  },
  {
    id: 'ch-color-grade',
    level: 6,
    category: 'Visual Editing',
    title: 'Exposure Correction & Warm Sunrise Match',
    software: 'davinci',
    difficulty: 'Intermediate',
    estimatedMinutes: 3,
    objective:
      'Match the cool blue-hour runner footage to the warm sunrise mountain shot by lifting Exposure (+10 or higher), boosting Contrast (+8 or higher), and warming Temperature (+12 or higher).',
    referenceSummary: 'Balanced, punchy warm grade on the runner shot matching the golden ridge palette.',
    requiredShortcuts: ['Inspector Video -> Color Grade'],
    hints: [
      'Select B005_Bridge_Runner_Dawn.mov on V1.',
      'Open the Video tab in the Inspector and scroll to Color & Exposure.',
      'Set Exposure ≥ +10, Contrast ≥ +8, and Temperature ≥ +12.',
    ],
    initialState: {
      clips: [
        createClipFromAsset(asset('asset-runner'), 'V1', 0, { id: 'ch5-v1', duration: 5.5 }),
        createClipFromAsset(asset('asset-mountain'), 'V1', 5.5, { id: 'ch5-v2', duration: 5.5 }),
      ],
      playhead: 2.0,
    },
    criteria: [
      {
        id: 'c5-exp',
        label: 'Lift Runner clip Exposure to +10 or higher',
        check: (state) => {
          const runner = state.clips.find((c) => c.assetId === 'asset-runner');
          return Boolean(runner && runner.grade.exposure >= 10);
        },
      },
      {
        id: 'c5-contrast',
        label: 'Increase Runner clip Contrast to +8 or higher',
        check: (state) => {
          const runner = state.clips.find((c) => c.assetId === 'asset-runner');
          return Boolean(runner && runner.grade.contrast >= 8);
        },
      },
      {
        id: 'c5-temp',
        label: 'Warm Runner clip Temperature to +12 or higher',
        check: (state) => {
          const runner = state.clips.find((c) => c.assetId === 'asset-runner');
          return Boolean(runner && runner.grade.temperature >= 12);
        },
      },
    ],
  },
  {
    id: 'ch-advanced-keyframes',
    level: 7,
    category: 'Advanced Techniques',
    title: 'Keyframe Ken Burns Push-In & B-Roll Cutaway',
    software: 'davinci',
    difficulty: 'Intermediate',
    estimatedMinutes: 5,
    objective:
      'Enable Keyframe Motion on the Mountain Drone clip with a smooth push-in (End Zoom ≥ 1.15x), and place a B-Roll cutaway clip on V2 above the main V1 interview.',
    referenceSummary: 'Animated push-in on landscape shot + B-Roll cutaway stacked on V2.',
    requiredShortcuts: ['Inspector Keyframes', 'Media Pool -> Add to V2'],
    hints: [
      'Select the Mountain Drone clip on V1 and enable "Keyframe Motion" in the Inspector.',
      'Set End Zoom to 1.15x or higher so the frame gradually pushes in during playback.',
      'Select any B-Roll clip in the Media Pool and add it onto Track V2.',
    ],
    initialState: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'ch6-v1', duration: 6.0 }),
        createClipFromAsset(asset('asset-mountain'), 'V1', 6.0, { id: 'ch6-v2', duration: 6.0 }),
      ],
      playhead: 7.5,
    },
    criteria: [
      {
        id: 'c6-kf-enabled',
        label: 'Enable Keyframe Motion on the Mountain Drone clip',
        check: (state) => {
          const mtn = state.clips.find((c) => c.assetId === 'asset-mountain');
          return Boolean(mtn && mtn.keyframes.enabled);
        },
      },
      {
        id: 'c6-kf-zoom',
        label: 'Set animated zoom delta (End Zoom ≥ Start Zoom + 0.12)',
        check: (state) => {
          const mtn = state.clips.find((c) => c.assetId === 'asset-mountain');
          return Boolean(
            mtn && mtn.keyframes.enabled && mtn.keyframes.endZoom >= mtn.keyframes.startZoom + 0.12
          );
        },
      },
      {
        id: 'c6-v2-cutaway',
        label: 'Stack a Video B-Roll cutaway clip onto Track V2',
        check: (state) => state.clips.some((c) => c.trackId === 'V2' && c.kind === 'video'),
      },
    ],
  },
];
