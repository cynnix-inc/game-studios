import { getRunTimerElapsedMs } from '@cynnix-studios/sudoku-core';

import { usePlayerStore } from '../../state/usePlayerStore';
import { isRunningInstalled } from '../components/pwa/installHintState';

/**
 * What helps to see the same thing again: the screen, the look, the build, and the board itself when
 * it was sent from a game. Nothing about who is playing.
 */
export function readDetails(look: string, playing: boolean): object {
  const build = Array.from(document.scripts, (script) => /entry-([0-9a-f]{8})/.exec(script.src)?.[1]).find(Boolean);
  const device = {
    screen: `${window.innerWidth} x ${window.innerHeight}, ${window.devicePixelRatio} dots`,
    look,
    app: isRunningInstalled(window) ? 'installed' : 'browser',
    build: build ?? 'unknown',
    browser: navigator.userAgent.slice(0, 200),
  };
  if (!playing) return device;
  const s = usePlayerStore.getState();
  return {
    ...device,
    game: {
      mode: s.mode, variant: s.variantId, level: s.difficulty, date: s.dailyDateKey, replay: s.isReplay, zen: s.zenModeAtStart,
      status: s.runStatus, mistakes: s.mistakes, hints: s.hintsUsedCount,
      seconds: Math.floor(getRunTimerElapsedMs(s.runTimer, s.completedAtMs ?? s.runTimer.pausedAtMs ?? Date.now()) / 1000),
      clues: Array.from(s.puzzle, (digit, i) => (s.givensMask[i] ? digit : '.')).join(''),
      board: Array.from(s.puzzle, (digit) => digit || '.').join(''),
    },
  };
}
