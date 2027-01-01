import { computeScoreMs } from '@cynnix-studios/sudoku-core';

import { shortDateLabel, weekdayName } from '../daily/dateLabels';
import type { DailyCompletionOutcome } from './dailyCompletionPipeline';
import { formatElapsedSecondsMMSS } from './formatTime';

type Status = DailyCompletionOutcome['status'];

/** "Mon, Dec 14": the one date on the win card. */
export function resultDateLabel(dateKey: string): string {
  const weekday = weekdayName(dateKey).slice(0, 3);
  const date = shortDateLabel(dateKey);
  return weekday ? `${weekday}, ${date}` : date;
}

/** The Daily score and what makes it up, so a flawless score visibly equals the time. */
export function dailyScoreParts({ rawTimeMs, scoreMs, mistakes }: { rawTimeMs: number; scoreMs: number; mistakes: number }) {
  const penalty = computeScoreMs({ raw_time_ms: 0, mistakes_count: mistakes }) / 1000;
  const score = formatElapsedSecondsMMSS(scoreMs / 1000);
  const time = formatElapsedSecondsMMSS(rawTimeMs / 1000);
  const hintSeconds = Math.floor(scoreMs / 1000) - Math.floor(rawTimeMs / 1000) - penalty;
  const extras = [penalty > 0 && `+${penalty}s mistakes`, hintSeconds > 0 && `+${hintSeconds}s hints`]
    .filter((part): part is string => !!part);
  return {
    score,
    time,
    note: extras.length === 0 ? 'No time penalties' : [`Time ${time}`, ...extras].join(' · '),
    spokenNote: extras.length === 0 ? 'No time penalties' : `Time: ${time}. ${extras.join('. ')}`,
  };
}

export type DailyStatusNote = {
  title: string;
  body?: string;
  /** A guest can sign in for the NEXT Daily; this score stays on the device. */
  signIn?: boolean;
  alert?: boolean;
};

/** What happened to the score. A local result, a queued score and a posted score each say which. */
export function dailyStatusNote(status: Status | null, rank: number | null, guest: boolean): DailyStatusNote {
  switch (status) {
    case 'submitted': return { title: rank === null ? 'Score posted' : `Ranked #${rank} by score` };
    case 'queued': return guest
      ? { title: 'Saved on this device', body: 'Sign in before your next Daily to post a score.', signIn: true }
      : { title: 'Saved on this device. Your score is waiting to upload.' };
    case 'practice': return { title: 'Archive practice · No rank or streak change' };
    case 'replay': return { title: 'Replay · Your first result stands' };
    case 'unconfirmed': return { title: 'Score sent. Ranking unconfirmed.' };
    case 'rejected': return { title: 'Saved on this device. The leaderboard declined this score.' };
    case 'error': return { title: 'Couldn’t save this result. Check your device storage.', alert: true };
    default: return { title: 'Saving your result…' };
  }
}
