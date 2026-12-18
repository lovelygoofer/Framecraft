import { EditingChallenge } from '../types/editor';
import { createClipFromAsset, MEDIA_ASSETS } from './mediaAssets';
import { all, contiguous, fail, fromOrigin, linkedInSync, onlyOrigins, onTrack, pass, sourceRanges, timingUnchanged, TOL } from '../challenges/evaluator';
import { clipEnd, EPS } from '../engine/model';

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
          linkId: 'ch1-link',
        }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, {
          id: 'ch1-a1',
          duration: 9.5,
          linkId: 'ch1-link',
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
        id: 'c1-removed',
        label: 'Exactly the 3.5s–6.0s pause is removed from the interview picture',
        check: ({ doc }) => sourceRanges(doc, 'ch1-v1', 'V1', [[0, 3.5], [6, 9.5]]),
      },
      {
        id: 'c1-sync',
        label: 'Dialogue is cut identically and stays linked and in sync',
        check: ({ doc }) => all(sourceRanges(doc, 'ch1-a1', 'A1', [[0, 3.5], [6, 9.5]]), linkedInSync(doc, 'ch1-v1', 'ch1-a1')),
      },
      {
        id: 'c1-no-gap',
        label: 'Gap closed: picture and sound play continuously from 0s (≈7.0s total)',
        check: ({ doc }) => all(contiguous(doc, 'V1'), contiguous(doc, 'A1')),
      },
      {
        id: 'c1-clean',
        label: 'No other footage added to the timeline',
        check: ({ doc }) =>
          all(onlyOrigins(doc, 'V1', ['ch1-v1']), onlyOrigins(doc, 'A1', ['ch1-a1']), onlyOrigins(doc, 'V2', []), onlyOrigins(doc, 'A2', [])),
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
        label: 'All 3 original B-Roll shots stay on V1, once each, in their original order',
        check: ({ doc }) => {
          const v1 = onTrack(doc, 'V1');
          const order = v1.map((c) => c.originClipId ?? c.id);
          if (v1.some((c) => !['ch2-v1', 'ch2-v2', 'ch2-v3'].includes(c.originClipId ?? c.id))) return fail('V1 contains footage that is not part of the montage');
          return order.join() === 'ch2-v1,ch2-v2,ch2-v3' ? pass() : fail(`V1 order is ${v1.map((c) => c.name).join(' → ')}`);
        },
      },
      {
        id: 'c2-pacing',
        label: 'Each shot is trimmed to 3.0s or shorter (and at least 1s)',
        check: ({ doc }) => {
          for (const id of ['ch2-v1', 'ch2-v2', 'ch2-v3']) {
            const segs = fromOrigin(doc, id).filter((c) => c.trackId === 'V1');
            const dur = segs.reduce((t, c) => t + c.duration, 0);
            if (dur > 3 + EPS) return fail(`${segs[0]?.name ?? id} is ${dur.toFixed(2)}s long`);
            if (dur < 1 - EPS) return fail(`${segs[0]?.name ?? id} is shorter than 1s`);
          }
          return pass();
        },
      },
      {
        id: 'c2-flush',
        label: 'Shots sit flush back-to-back from 0s with no gaps (6–9s total)',
        check: ({ doc }) => {
          const c = contiguous(doc, 'V1');
          if (!c.passed) return c;
          const end = Math.max(...onTrack(doc, 'V1').map(clipEnd));
          return end >= 6 - TOL && end <= 9 + TOL ? pass() : fail(`Montage is ${end.toFixed(2)}s long`);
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
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'ch3-v1', duration: 8, linkId: 'ch3-link' }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, { id: 'ch3-a1', duration: 8, linkId: 'ch3-link', volumeDb: -4 }),
        createClipFromAsset(asset('asset-music-bed'), 'A2', 0, { id: 'ch3-a2', duration: 8, volumeDb: 2, fadeIn: 0, fadeOut: 0 }),
      ],
      playhead: 1.5,
    },
    criteria: [
      {
        id: 'c3-dialogue',
        label: 'Raise the A1 dialogue clip to +2 dB or higher',
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch3-a1');
          if (!segs.length || segs.some((c) => c.trackId !== 'A1')) return fail('The dialogue clip must stay on A1');
          const low = segs.find((c) => c.volumeDb < 2);
          return low ? fail(`Dialogue is at ${low.volumeDb.toFixed(1)} dB`) : pass();
        },
      },
      {
        id: 'c3-music',
        label: 'Duck the A2 music clip to -16 dB or lower (but keep it audible, above -30 dB)',
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch3-a2');
          if (!segs.length || segs.some((c) => c.trackId !== 'A2')) return fail('The music clip must stay on A2');
          const bad = segs.find((c) => c.volumeDb > -16 || c.volumeDb < -30 || c.muted);
          if (bad) return fail(`Music is at ${bad.volumeDb.toFixed(1)} dB`);
          return doc.tracks.find((t) => t.id === 'A2')?.muted ? fail('A2 is muted — duck it, do not mute it') : pass();
        },
      },
      {
        id: 'c3-fade',
        label: 'Add a Fade In of at least 0.5s to the start of the music',
        check: ({ doc }) => {
          const first = fromOrigin(doc, 'ch3-a2')[0];
          return first && first.fadeIn >= 0.5 - EPS ? pass() : fail(`Music fade in is ${(first?.fadeIn ?? 0).toFixed(2)}s`);
        },
      },
      {
        id: 'c3-timing',
        label: 'Leave clip timing unchanged (mix only)',
        check: (ctx) => timingUnchanged(ctx, ['ch3-v1', 'ch3-a1', 'ch3-a2']),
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
        label: 'Place a Title clip on Track V2 over the edit (at least 1s over the picture)',
        check: ({ doc }) => {
          const titles = onTrack(doc, 'V2').filter((c) => c.kind === 'title');
          if (!titles.length) return fail('No title clip on V2');
          const picEnd = Math.max(0, ...onTrack(doc, 'V1').map(clipEnd));
          const overlaps = titles.some((t) => Math.min(clipEnd(t), picEnd) - Math.max(t.startTime, 0) >= 1 - EPS);
          return overlaps ? pass() : fail('The title does not sit over the video');
        },
      },
      {
        id: 'c4-title-edited',
        label: 'Customize the V2 Title headline text',
        check: ({ doc }) =>
          onTrack(doc, 'V2').some((c) => c.kind === 'title' && c.titleData && c.titleData.headline.trim().length > 0 && c.titleData.headline.trim() !== 'Sarah Jenkins')
            ? pass()
            : fail('Headline still reads "Sarah Jenkins" (or is empty)'),
      },
      {
        id: 'c4-dissolve',
        label: 'Cross Dissolve sits on the cut between the interview and the Espresso shot',
        check: ({ doc }) => {
          const espresso = fromOrigin(doc, 'ch4-v2')[0];
          const interview = fromOrigin(doc, 'ch4-v1');
          if (!espresso || !interview.length) return fail('Keep both V1 clips on the timeline');
          if (espresso.transitionIn?.type !== 'cross-dissolve') return fail('The Espresso clip has no Cross Dissolve at its head');
          const cut = interview.find((c) => Math.abs(clipEnd(c) - espresso.startTime) <= TOL && c.trackId === espresso.trackId);
          return cut ? pass() : fail('The dissolve is not on a cut — the Espresso clip must follow the interview with no gap');
        },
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
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch5-v1');
          const low = segs.find((c) => c.grade.exposure < 10);
          return segs.length && !low ? pass() : fail(`Runner exposure is ${(low ?? segs[0])?.grade.exposure ?? 'missing'}`);
        },
      },
      {
        id: 'c5-contrast',
        label: 'Increase Runner clip Contrast to +8 or higher',
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch5-v1');
          const low = segs.find((c) => c.grade.contrast < 8);
          return segs.length && !low ? pass() : fail(`Runner contrast is ${(low ?? segs[0])?.grade.contrast ?? 'missing'}`);
        },
      },
      {
        id: 'c5-temp',
        label: 'Warm Runner clip Temperature to +12 or higher',
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch5-v1');
          const low = segs.find((c) => c.grade.temperature < 12);
          return segs.length && !low ? pass() : fail(`Runner temperature is ${(low ?? segs[0])?.grade.temperature ?? 'missing'}`);
        },
      },
      {
        id: 'c5-reference',
        label: 'Leave the Mountain reference shot ungraded',
        check: ({ doc, initial }) => {
          const before = initial.clips.find((c) => c.id === 'ch5-v2')!;
          const changed = fromOrigin(doc, 'ch5-v2').some((c) => JSON.stringify(c.grade) !== JSON.stringify(before.grade));
          return changed ? fail('The Mountain shot is the reference — grade the Runner to match it instead') : pass();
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
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch6-v2');
          return segs.length && segs.every((c) => c.keyframes.enabled) ? pass() : fail('Keyframe Motion is off on the Mountain Drone clip');
        },
      },
      {
        id: 'c6-kf-zoom',
        label: 'Push in: End Zoom ≥ 1.15x and at least 0.12 above Start Zoom',
        check: ({ doc }) => {
          const segs = fromOrigin(doc, 'ch6-v2');
          const first = segs[0];
          const last = segs[segs.length - 1];
          if (!first?.keyframes.enabled) return fail('Enable Keyframe Motion first');
          const ok = last.keyframes.endZoom >= 1.15 - EPS && last.keyframes.endZoom - first.keyframes.startZoom >= 0.12 - EPS;
          return ok ? pass() : fail(`Zoom goes ${first.keyframes.startZoom.toFixed(2)}x → ${last.keyframes.endZoom.toFixed(2)}x`);
        },
      },
      {
        id: 'c6-v2-cutaway',
        label: 'A B-Roll cutaway on V2 covers at least 1s of the interview',
        check: ({ doc }) => {
          const interview = fromOrigin(doc, 'ch6-v1');
          const cutaways = onTrack(doc, 'V2').filter((c) => c.kind === 'video' && MEDIA_ASSETS.find((a) => a.id === c.assetId)?.bin === 'B-Roll');
          if (!cutaways.length) return fail('No B-Roll video clip on V2');
          const covered = cutaways.some((cw) => interview.some((iv) => Math.min(clipEnd(cw), clipEnd(iv)) - Math.max(cw.startTime, iv.startTime) >= 1 - EPS));
          return covered ? pass() : fail('The cutaway is not above the interview');
        },
      },
    ],
  },
];
