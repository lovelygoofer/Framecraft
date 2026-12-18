import { VisualDemonstration } from '../types/editor';
import { createClipFromAsset, MEDIA_ASSETS } from './mediaAssets';
import { assetUrl } from '../media/assetUrl';

const asset = (id: string) => MEDIA_ASSETS.find((a) => a.id === id)!;

export const VISUAL_DEMONSTRATIONS: VisualDemonstration[] = [
  {
    id: 'demo-interface-orientation',
    level: 1,
    levelTitle: 'Level 1 · Interface Orientation & Workspace',
    title: 'DaVinci Resolve Edit Page Anatomy',
    software: 'davinci',
    durationLabel: '45s walkthrough',
    summary:
      'Tour the four core Edit Page zones: Media Pool, Dual Viewers (Source vs. Timeline), the Edit Toolbar, and the Multi-Track Timeline.',
    originalSummary: 'Empty timeline with raw A-Roll and B-Roll clips resting inside the Media Pool bins.',
    finalSummary: 'Source clip inspected with In/Out marks and inserted cleanly onto V1 with Inspector properties visible.',
    previewImage: assetUrl('src/assets/images/clip_city_timelapse_1797583856647.jpg'),
    finalPreviewImage: assetUrl('src/assets/images/clip_interview_studio_1797583858404.jpg'),
    steps: [
      {
        title: 'Inspect Footage in the Media Pool',
        explanation:
          'Select any clip inside the Media Pool on the left to load it into the Source Viewer without modifying your sequence yet.',
        keystroke: ['Click'],
        highlightZone: 'media-pool',
        targetControlLabel: 'Media Pool Bin',
        playheadTarget: 0,
        previewNote: 'Source clip loaded into left Source Viewer.',
      },
      {
        title: 'Mark In & Out in Source Viewer',
        explanation:
          'Press I to set an In point and O to set an Out point so you only bring the clean usable portion onto your timeline.',
        keystroke: ['I', 'O'],
        highlightZone: 'source-viewer',
        targetControlLabel: 'Source In/Out Range',
        playheadTarget: 2,
        previewNote: 'Trimmed 4-second range highlighted on source bar.',
      },
      {
        title: 'Append to Timeline & Open Inspector',
        explanation:
          'Press Shift + F12 (or click Append) to place the clip on Track V1, then review Zoom and Color parameters in the right Inspector.',
        keystroke: ['Shift', 'F12'],
        highlightZone: 'inspector',
        targetControlLabel: 'Inspector Panel',
        playheadTarget: 4,
        previewNote: 'Clip placed on V1 and active in Program Viewer.',
      },
    ],
    simulatorPreset: {
      clips: [
        createClipFromAsset(asset('asset-city'), 'V1', 0, { id: 'demo1-v1', duration: 5 }),
      ],
      playhead: 1.5,
    },
  },
  {
    id: 'demo-jkl-navigation',
    level: 2,
    levelTitle: 'Level 2 · Timeline Navigation & Shuttle',
    title: 'Precision J-K-L Shuttle & Marker Dropping',
    software: 'davinci',
    durationLabel: '50s walkthrough',
    summary:
      'Scrub rapidly across interview footage using J, K, and L shuttle keys while dropping color-coded markers on key dialogue beats.',
    originalSummary: 'Unmarked 12-second interview clip with no edit cues or playhead flags.',
    finalSummary: 'Key story moments flagged with timeline markers and In/Out selection ready for trimming.',
    previewImage: assetUrl('src/assets/images/clip_interview_studio_1797583858404.jpg'),
    finalPreviewImage: assetUrl('src/assets/images/clip_interview_studio_1797583858404.jpg'),
    steps: [
      {
        title: 'Shuttle Forward with L',
        explanation:
          'Keep your fingers on J, K, and L instead of dragging the mouse. Press L to play forward smoothly.',
        keystroke: ['L'],
        highlightZone: 'program-viewer',
        targetControlLabel: 'Transport Shuttle',
        playheadTarget: 3.2,
        previewNote: 'Playhead gliding forward at 1x speed.',
      },
      {
        title: 'Pause Instantly with K',
        explanation:
          'Tap K the moment your subject pauses between sentences to park the red playhead cleanly on the silent gap.',
        keystroke: ['K'],
        highlightZone: 'timeline',
        targetControlLabel: 'Timeline Playhead',
        playheadTarget: 4.5,
        previewNote: 'Playhead parked exactly at 01:00:04:12.',
      },
      {
        title: 'Drop a Timeline Marker with M',
        explanation:
          'Press M to drop a marker at the playhead so you can snap cuts cleanly to the beat later.',
        keystroke: ['M'],
        highlightZone: 'timeline',
        targetControlLabel: 'Timecode Ruler Marker',
        playheadTarget: 4.5,
        previewNote: 'Blue marker pin placed on timeline ruler.',
      },
    ],
    simulatorPreset: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'demo2-v1', duration: 9, linkId: 'demo2-link' }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, { id: 'demo2-a1', duration: 9, linkId: 'demo2-link' }),
      ],
      playhead: 1.0,
    },
  },
  {
    id: 'demo-blade-ripple',
    level: 3,
    levelTitle: 'Level 3 · Cutting, Splitting & Ripple Delete',
    title: 'Remove Dead Air with Razor Split & Ripple Delete',
    software: 'davinci',
    durationLabel: '60s walkthrough',
    summary:
      'Slice out an awkward mid-sentence pause without leaving a black gap on the timeline using Cmd/Ctrl+B and Shift+Backspace.',
    originalSummary: 'Continuous interview take containing a 2.5-second silent pause in the middle.',
    finalSummary: 'Pause cleanly removed and trailing clip snapped flush with zero black gap.',
    previewImage: assetUrl('src/assets/images/clip_interview_studio_1797583858404.jpg'),
    finalPreviewImage: assetUrl('src/assets/images/clip_coffee_broll_1797583856141.jpg'),
    steps: [
      {
        title: 'Split Start of Pause (Cmd/Ctrl + B)',
        explanation:
          'Park the playhead where the speaker finishes phrase one and press Cmd+B (Ctrl+B on Windows) to razor-split at the playhead.',
        keystroke: ['Cmd', 'B'],
        highlightZone: 'toolbar',
        targetControlLabel: 'Blade / Razor Split',
        playheadTarget: 3.5,
        previewNote: 'Clip sliced cleanly into two segments at 01:00:03:12.',
      },
      {
        title: 'Split End of Pause',
        explanation:
          'Advance the playhead to where speech resumes (observe the flat audio waveform) and press Cmd+B again to isolate the silence.',
        keystroke: ['Cmd', 'B'],
        highlightZone: 'timeline',
        targetControlLabel: 'Audio Waveform Gap',
        playheadTarget: 6.0,
        previewNote: 'Middle 2.5s silent segment isolated.',
      },
      {
        title: 'Ripple Delete (Shift + Backspace)',
        explanation:
          'Select the isolated silent clip and press Shift + Backspace. Unlike regular Backspace, Ripple Delete closes the gap automatically.',
        keystroke: ['Shift', 'Backspace'],
        highlightZone: 'timeline',
        targetControlLabel: 'Ripple Delete Action',
        playheadTarget: 3.5,
        previewNote: 'Gap closed—downstream clip pulled left seamlessly.',
      },
    ],
    simulatorPreset: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'demo3-v1', duration: 9.5, linkId: 'demo3-link' }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, { id: 'demo3-a1', duration: 9.5, linkId: 'demo3-link' }),
      ],
      playhead: 3.5,
      markers: [
        { id: 'm-pause-start', time: 3.5, label: 'Pause Start', color: 'amber' },
        { id: 'm-pause-end', time: 6.0, label: 'Resume Speech', color: 'emerald' },
      ],
    },
  },
  {
    id: 'demo-audio-ducking',
    level: 4,
    levelTitle: 'Level 4 · Audio Editing & Mixing',
    title: 'Balance Dialogue & Duck Background Music',
    software: 'davinci',
    durationLabel: '55s walkthrough',
    summary:
      'Set spoken dialogue cleanly above the underscore bed by adjusting dB gain in the Inspector and adding smooth audio fades.',
    originalSummary: 'Underscore music track at 0 dB overpowering spoken interview dialogue.',
    finalSummary: 'Dialogue clear at +2 dB while music sits warmly underneath at -18 dB with 1.0s fade-in/out.',
    previewImage: assetUrl('src/assets/images/clip_interview_studio_1797583858404.jpg'),
    finalPreviewImage: assetUrl('src/assets/images/clip_coffee_broll_1797583856141.jpg'),
    steps: [
      {
        title: 'Select Music Bed on Track A2',
        explanation:
          'Click the underscore clip on Track A2. Notice its tall waveform bars peaking near the top of the clip.',
        keystroke: ['A'],
        highlightZone: 'timeline',
        targetControlLabel: 'Track A2 Music Clip',
        playheadTarget: 2.0,
        previewNote: 'A2 music track selected.',
      },
      {
        title: 'Duck Volume to -18 dB in Inspector',
        explanation:
          'Open the Audio tab in the Inspector and lower Volume to -18 dB so the vocal track stays intelligible.',
        keystroke: ['Drag'],
        highlightZone: 'inspector',
        targetControlLabel: 'Audio Volume Slider',
        playheadTarget: 2.0,
        previewNote: 'A2 waveform visually shrinks as gain drops to -18 dB.',
      },
      {
        title: 'Apply Smooth Fade In & Fade Out',
        explanation:
          'Add 1.0s Fade In and Fade Out handles so the underscore enters and exits naturally without abrupt clicks.',
        keystroke: ['Fade'],
        highlightZone: 'inspector',
        targetControlLabel: 'Audio Fade Controls',
        playheadTarget: 0.5,
        previewNote: 'Linear fade ramps active on music clip.',
      },
    ],
    simulatorPreset: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'demo4-v1', duration: 8, linkId: 'demo4-link' }),
        createClipFromAsset(asset('asset-dialogue-a1'), 'A1', 0, { id: 'demo4-a1', duration: 8, linkId: 'demo4-link', volumeDb: -2 }),
        createClipFromAsset(asset('asset-music-bed'), 'A2', 0, { id: 'demo4-a2', duration: 8, volumeDb: 0, fadeIn: 0, fadeOut: 0 }),
      ],
      playhead: 2.0,
    },
  },
  {
    id: 'demo-titles-transitions',
    level: 5,
    levelTitle: 'Level 5 · Transitions & Lower-Third Titles',
    title: 'Layer a Lower Third on V2 & Add Cross Dissolve',
    software: 'davinci',
    durationLabel: '50s walkthrough',
    summary:
      'Overlay a speaker nameplate on Track V2 above A-Roll and smooth a B-Roll cut using a Cross Dissolve transition.',
    originalSummary: 'Hard jump cut between interview and espresso B-Roll with no speaker title.',
    finalSummary: 'Clean Lower Third stacked on V2 and 0.8s Cross Dissolve blending into coffee B-Roll.',
    previewImage: assetUrl('src/assets/images/clip_interview_studio_1797583858404.jpg'),
    finalPreviewImage: assetUrl('src/assets/images/clip_coffee_broll_1797583856141.jpg'),
    steps: [
      {
        title: 'Stack Lower Third on Track V2',
        explanation:
          'Place a Title clip on V2 above your main interview on V1 so it composites cleanly without overwriting video.',
        keystroke: ['Drag'],
        highlightZone: 'media-pool',
        targetControlLabel: 'Titles & FX Bin',
        playheadTarget: 1.5,
        previewNote: 'Lower Third visible in Program Viewer.',
      },
      {
        title: 'Customize Title Text in Inspector',
        explanation:
          'Select the V2 title clip and update Headline and Subtitle text inside the Inspector Title tab.',
        keystroke: ['Type'],
        highlightZone: 'inspector',
        targetControlLabel: 'Title Inspector',
        playheadTarget: 2.2,
        previewNote: 'Typography updated live over video frame.',
      },
      {
        title: 'Apply Cross Dissolve (Cmd/Ctrl + T)',
        explanation:
          'Select the incoming B-Roll clip on V1 and press Cmd+T (Ctrl+T) to apply a smooth Cross Dissolve transition.',
        keystroke: ['Cmd', 'T'],
        highlightZone: 'program-viewer',
        targetControlLabel: 'Program Composite',
        playheadTarget: 5.8,
        previewNote: 'Smooth blend visible mid-transition.',
      },
    ],
    simulatorPreset: {
      clips: [
        createClipFromAsset(asset('asset-interview'), 'V1', 0, { id: 'demo5-v1', duration: 6 }),
        createClipFromAsset(asset('asset-coffee'), 'V1', 6, { id: 'demo5-v2', duration: 5 }),
      ],
      playhead: 1.8,
    },
  },
  {
    id: 'demo-color-keyframes',
    level: 6,
    levelTitle: 'Level 6 · Color Balance & Keyframe Motion',
    title: 'Warm Dawn Exposure Grade & Subtle Push-In Keyframe',
    software: 'davinci',
    durationLabel: '65s walkthrough',
    summary:
      'Correct cool underexposed B-Roll using Inspector color controls, then animate a smooth 1.0x to 1.15x slow push-in.',
    originalSummary: 'Static cool-toned runner footage with flat exposure.',
    finalSummary: 'Balanced warm golden grade with subtle documentary push-in motion across the clip.',
    previewImage: assetUrl('src/assets/images/clip_neon_runner_1797583856111.jpg'),
    finalPreviewImage: assetUrl('src/assets/images/clip_mountain_drone_1797583857642.jpg'),
    steps: [
      {
        title: 'Lift Exposure & Contrast',
        explanation:
          'In the Video Inspector, nudge Exposure to +15 and Contrast to +12 to add cinematic depth to flat shadows.',
        keystroke: ['Drag'],
        highlightZone: 'inspector',
        targetControlLabel: 'Color Exposure & Contrast',
        playheadTarget: 2.0,
        previewNote: 'Midtones brighten cleanly in Program Viewer.',
      },
      {
        title: 'Warm Color Temperature',
        explanation:
          'Slide Temperature slightly warm (+18) to match adjacent sunrise mountain footage.',
        keystroke: ['Drag'],
        highlightZone: 'inspector',
        targetControlLabel: 'Color Temperature',
        playheadTarget: 3.0,
        previewNote: 'Cool blue cast shifts toward balanced morning warmth.',
      },
      {
        title: 'Enable Zoom Keyframes (1.00x → 1.18x)',
        explanation:
          'Toggle Keyframe Animation in Transform and set Start Zoom to 1.00x and End Zoom to 1.18x for smooth motion.',
        keystroke: ['Space'],
        highlightZone: 'program-viewer',
        targetControlLabel: 'Animated Zoom Preview',
        playheadTarget: 4.5,
        previewNote: 'Frame smoothly zooms in as playhead advances.',
      },
    ],
    simulatorPreset: {
      clips: [
        createClipFromAsset(asset('asset-runner'), 'V1', 0, { id: 'demo6-v1', duration: 6 }),
        createClipFromAsset(asset('asset-mountain'), 'V1', 6, { id: 'demo6-v2', duration: 6 }),
      ],
      playhead: 2.0,
    },
  },
];
