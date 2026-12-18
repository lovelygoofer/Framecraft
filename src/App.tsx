import { useCallback, useEffect, useRef, useState } from 'react';
import { TopNav } from './components/TopNav';
import { SimulatorView, type ChallengeAttemptResult } from './components/SimulatorView';
import { ShortcutLabView } from './components/ShortcutLabView';
import { DemonstrationsView } from './components/DemonstrationsView';
import { ChallengesView } from './components/ChallengesView';
import { ProgressView } from './components/ProgressView';
import type { EditingChallenge, NavSection, OSProfile, PracticeArea, SoftwareId, TimelinePreset, UserProgress, VisualDemonstration } from './types/editor';
import { LocalStorageProgressRepository, type ProgressRepository } from './persistence/repository';
import {
  addPracticeTime, markDemoCompleted, recordChallengeAttempt, recordShortcutAttempt, resetProgress,
  setCustomMapping, setOSProfile, setSkipIntro, setSoftwareVersion,
} from './persistence/progress';
import { resolveVersion } from './commands/software';
import { usePracticeTimer } from './persistence/practiceTime';

/** Counts active time in sections that don't track their own. */
function PracticeTimer({ area, onFlush }: { area: PracticeArea; onFlush: (area: PracticeArea, s: number) => void }) {
  usePracticeTimer(area, onFlush);
  return null;
}

/** Replace with a cloud implementation of ProgressRepository; nothing else changes. */
const localRepository = new LocalStorageProgressRepository();
const repository: ProgressRepository = localRepository;

const SAVE_DEBOUNCE_MS = 300;

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('simulator');
  const [software, setSoftware] = useState<SoftwareId>('davinci');
  const [progress, setProgress] = useState<UserProgress>(() => localRepository.loadSync().progress);

  // Persist after state changes (never inside state updaters). Debounced; flushed on unload.
  const latest = useRef(progress);
  const firstRender = useRef(true);
  useEffect(() => {
    latest.current = progress;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const id = window.setTimeout(() => void repository.save(progress), SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [progress]);
  useEffect(() => {
    const flush = () => void repository.save(latest.current);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const [activeChallenge, setActiveChallenge] = useState<EditingChallenge | null>(null);
  const [demoPreset, setDemoPreset] = useState<TimelinePreset | null>(null);
  /** Changes whenever the simulator must load a different timeline (remounts it). */
  const [simulatorSession, setSimulatorSession] = useState(0);
  const [shortcutModeRequest, setShortcutModeRequest] = useState<{ mode: 'learn' | 'drill' | 'test'; prioritizeMissed: boolean; nonce: number }>({
    mode: 'learn',
    prioritizeMissed: false,
    nonce: 0,
  });

  const version = resolveVersion(software, progress.softwareVersions[software]);

  const onChangeOS = (os: OSProfile) => setProgress((p) => setOSProfile(p, os));
  const onPracticeTime = useCallback((area: PracticeArea, seconds: number) => setProgress((p) => addPracticeTime(p, area, seconds)), []);
  const onChallengeAttempt = (id: string, r: ChallengeAttemptResult) => setProgress((p) => recordChallengeAttempt(p, id, r));

  const handleStartChallenge = (challenge: EditingChallenge) => {
    setDemoPreset(null);
    setActiveChallenge(challenge);
    setSoftware(challenge.software);
    setSimulatorSession((n) => n + 1);
    setActiveSection('simulator');
  };

  const handlePracticeDemo = (demo: VisualDemonstration) => {
    setActiveChallenge(null);
    setDemoPreset(demo.simulatorPreset);
    setSoftware(demo.software);
    setSimulatorSession((n) => n + 1);
    setActiveSection('simulator');
  };

  const handleQuickDrill = () => {
    setShortcutModeRequest((r) => ({ mode: 'drill', prioritizeMissed: true, nonce: r.nonce + 1 }));
    setActiveSection('shortcuts');
  };

  return (
    <div className="min-h-screen h-screen flex flex-col bg-[#111214] text-[#E6E8EC] overflow-hidden">
      <TopNav activeSection={activeSection} onNavigate={setActiveSection} onQuickDrill={handleQuickDrill} />

      <nav aria-label="Mobile navigation" className="md:hidden flex items-center gap-1 px-3 py-1.5 bg-[#16181C] border-b border-[#262930] overflow-x-auto shrink-0">
        {(['simulator', 'shortcuts', 'demonstrations', 'challenges', 'progress'] as NavSection[]).map((sec) => (
          <button key={sec} type="button" onClick={() => setActiveSection(sec)}
            className={`px-2.5 py-1 text-xs font-medium rounded capitalize whitespace-nowrap shrink-0 cursor-pointer ${activeSection === sec ? 'bg-[#E5734A] text-[#111214]' : 'text-[#9AA1AC]'}`}>
            {sec}
          </button>
        ))}
      </nav>

      <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {activeSection === 'simulator' && (
          <SimulatorView
            key={simulatorSession}
            software={software}
            onChangeSoftware={setSoftware}
            version={version}
            onChangeVersion={(v) => setProgress((p) => setSoftwareVersion(p, software, v))}
            osProfile={progress.osProfile}
            onChangeOS={onChangeOS}
            customMappings={progress.customMappings}
            activeChallenge={activeChallenge}
            initialPreset={demoPreset}
            onExitChallenge={() => {
              setActiveChallenge(null);
              setSimulatorSession((n) => n + 1);
            }}
            onChallengeAttempt={onChallengeAttempt}
            onPracticeTime={onPracticeTime}
          />
        )}

        {activeSection === 'shortcuts' && (
          <ShortcutLabView
            key={shortcutModeRequest.nonce}
            software={software}
            onChangeSoftware={setSoftware}
            version={version}
            osProfile={progress.osProfile}
            onChangeOS={onChangeOS}
            progress={progress}
            initialMode={shortcutModeRequest.mode}
            prioritizeMissed={shortcutModeRequest.prioritizeMissed}
            onRecordAttempt={(id, correct, ms) => setProgress((p) => recordShortcutAttempt(p, id, correct, ms))}
            onSetCustomMapping={(id, os, chord) => setProgress((p) => setCustomMapping(p, id, os, chord))}
            onPracticeTime={onPracticeTime}
          />
        )}

        {activeSection === 'demonstrations' && <PracticeTimer area="demonstrations" onFlush={onPracticeTime} />}
        {activeSection === 'demonstrations' && (
          <DemonstrationsView
            progress={progress}
            onToggleSkipIntro={() => setProgress((p) => setSkipIntro(p, !p.skipIntro))}
            onMarkDemoCompleted={(id) => setProgress((p) => markDemoCompleted(p, id))}
            onPracticeInSimulator={handlePracticeDemo}
          />
        )}

        {activeSection === 'challenges' && <ChallengesView progress={progress} onStartChallenge={handleStartChallenge} />}

        {activeSection === 'progress' && (
          <ProgressView progress={progress} onDrillMissed={handleQuickDrill} onResetProgress={() => setProgress((p) => resetProgress(p))} />
        )}
      </main>
    </div>
  );
}
