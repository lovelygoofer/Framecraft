import { useState } from 'react';
import { TopNav } from './components/TopNav';
import { SimulatorView } from './components/SimulatorView';
import { ShortcutLabView } from './components/ShortcutLabView';
import { DemonstrationsView } from './components/DemonstrationsView';
import { ChallengesView } from './components/ChallengesView';
import { ProgressView } from './components/ProgressView';
import {
  EditingChallenge,
  EditorState,
  NavSection,
  OSProfile,
  SoftwareId,
  TimelineClip,
  UserProgress,
  VisualDemonstration,
} from './types/editor';
import {
  loadProgress,
  recordShortcutAttempt,
  resetAllProgress,
  saveProgress,
  setOSProfile,
} from './utils/storage';

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('simulator');
  const [software, setSoftware] = useState<SoftwareId>('davinci');
  const [progress, setProgress] = useState<UserProgress>(() => loadProgress());

  const [activeChallenge, setActiveChallenge] = useState<EditingChallenge | null>(null);
  const [demoPreset, setDemoPreset] = useState<{
    clips: TimelineClip[];
    playhead: number;
    markers?: EditorState['markers'];
  } | null>(null);

  const [shortcutModeRequest, setShortcutModeRequest] = useState<{
    mode: 'learn' | 'drill' | 'test';
    prioritizeMissed: boolean;
    nonce: number;
  }>({ mode: 'learn', prioritizeMissed: false, nonce: 0 });

  const handleChangeOS = (os: OSProfile) => {
    setProgress((prev) => setOSProfile(prev, os));
  };

  const handleRecordShortcut = (shortcutId: string, isCorrect: boolean, responseMs: number) => {
    setProgress((prev) => recordShortcutAttempt(prev, shortcutId, isCorrect, responseMs));
  };

  const handleSaveCustomMapping = (shortcutId: string, keys: string[]) => {
    setProgress((prev) => {
      const nextMappings = { ...prev.customMappings };
      if (keys.length === 0) {
        delete nextMappings[shortcutId];
      } else {
        const existing = nextMappings[shortcutId] ?? { macKeys: keys, winKeys: keys };
        nextMappings[shortcutId] =
          prev.osProfile === 'mac'
            ? { ...existing, macKeys: keys }
            : { ...existing, winKeys: keys };
      }
      const next = { ...prev, customMappings: nextMappings };
      saveProgress(next);
      return next;
    });
  };

  const handleCompleteChallenge = (challengeId: string, score: number, shortcutsUsed: number) => {
    setProgress((prev) => {
      const next: UserProgress = {
        ...prev,
        completedChallenges: {
          ...prev.completedChallenges,
          [challengeId]: {
            score,
            completedAt: Date.now(),
            shortcutsUsed,
          },
        },
      };
      saveProgress(next);
      return next;
    });
  };

  const handleMarkDemoCompleted = (demoId: string) => {
    setProgress((prev) => {
      if (prev.completedDemos.includes(demoId)) return prev;
      const next: UserProgress = {
        ...prev,
        completedDemos: [...prev.completedDemos, demoId],
      };
      saveProgress(next);
      return next;
    });
  };

  const handleStartChallenge = (challenge: EditingChallenge) => {
    setDemoPreset(null);
    setActiveChallenge(challenge);
    setSoftware(challenge.software);
    setActiveSection('simulator');
  };

  const handlePracticeDemo = (demo: VisualDemonstration) => {
    setActiveChallenge(null);
    setDemoPreset(demo.simulatorPreset);
    setSoftware(demo.software);
    setActiveSection('simulator');
  };

  const handleQuickDrill = () => {
    setShortcutModeRequest((r) => ({ mode: 'drill', prioritizeMissed: true, nonce: r.nonce + 1 }));
    setActiveSection('shortcuts');
  };

  return (
    <div className="min-h-screen h-screen flex flex-col bg-[#111214] text-[#E6E8EC] overflow-hidden">
      <TopNav
        activeSection={activeSection}
        onNavigate={(section) => setActiveSection(section)}
        onQuickDrill={handleQuickDrill}
      />

      {/* Mobile compact nav bar for narrow screens */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden flex items-center gap-1 px-3 py-1.5 bg-[#16181C] border-b border-[#262930] overflow-x-auto shrink-0"
      >
        {(['simulator', 'shortcuts', 'demonstrations', 'challenges', 'progress'] as NavSection[]).map(
          (sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setActiveSection(sec)}
              className={`px-2.5 py-1 text-xs font-medium rounded capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === sec ? 'bg-[#E5734A] text-[#111214]' : 'text-[#9AA1AC]'
              }`}
            >
              {sec}
            </button>
          )
        )}
      </nav>

      <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {activeSection === 'simulator' && (
          <SimulatorView
            software={software}
            onChangeSoftware={setSoftware}
            osProfile={progress.osProfile}
            onChangeOS={handleChangeOS}
            activeChallenge={activeChallenge}
            initialPreset={demoPreset}
            onExitChallenge={() => setActiveChallenge(null)}
            onCompleteChallenge={handleCompleteChallenge}
          />
        )}

        {activeSection === 'shortcuts' && (
          <ShortcutLabView
            key={shortcutModeRequest.nonce}
            software={software}
            onChangeSoftware={setSoftware}
            osProfile={progress.osProfile}
            onChangeOS={handleChangeOS}
            progress={progress}
            initialMode={shortcutModeRequest.mode}
            prioritizeMissed={shortcutModeRequest.prioritizeMissed}
            onRecordAttempt={handleRecordShortcut}
            onSaveCustomMapping={handleSaveCustomMapping}
          />
        )}

        {activeSection === 'demonstrations' && (
          <DemonstrationsView
            progress={progress}
            onToggleSkipIntro={() =>
              setProgress((prev) => {
                const next = { ...prev, skipIntro: !prev.skipIntro };
                saveProgress(next);
                return next;
              })
            }
            onMarkDemoCompleted={handleMarkDemoCompleted}
            onPracticeInSimulator={handlePracticeDemo}
          />
        )}

        {activeSection === 'challenges' && (
          <ChallengesView progress={progress} onStartChallenge={handleStartChallenge} />
        )}

        {activeSection === 'progress' && (
          <ProgressView
            progress={progress}
            onDrillMissed={handleQuickDrill}
            onResetProgress={() => setProgress(resetAllProgress())}
          />
        )}
      </main>
    </div>
  );
}
