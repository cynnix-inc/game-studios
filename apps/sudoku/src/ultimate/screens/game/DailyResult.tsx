import React from 'react';
import { View } from 'react-native';
import { computeScoreMs } from '@cynnix-studios/sudoku-core';
import { MakeText } from '../../../components/make/MakeText';
import type { DailyCompletionOutcome } from './dailyCompletionPipeline';
import { formatElapsedSecondsMMSS } from './formatTime';

type Status = DailyCompletionOutcome['status'];

function statusText(status: Status | null, rank: number | null, guest: boolean) {
  switch (status) {
    case 'submitted': return rank === null ? 'Score posted' : `Ranked #${rank} by score`;
    case 'queued': return guest
      ? 'Saved on this device. Sign in before your next Daily to post a score.'
      : 'Saved on this device. Your score is waiting to upload.';
    case 'practice': return 'Archive practice · No rank or streak change';
    case 'replay': return 'Replay · Your first result stands';
    case 'unconfirmed': return 'Score sent. Ranking unconfirmed.';
    case 'rejected': return 'Saved on this device. The leaderboard declined this score.';
    case 'error': return 'Couldn’t save this result. Check your device storage.';
    default: return 'Saving your result…';
  }
}

export function DailyResult({ day, rawTimeMs, scoreMs, mistakes, status, rank, guest }: {
  day: string;
  rawTimeMs: number;
  scoreMs: number;
  mistakes: number;
  status: Status | null;
  rank: number | null;
  guest: boolean;
}) {
  const penalty = computeScoreMs({ raw_time_ms: 0, mistakes_count: mistakes }) / 1000;
  const score = formatElapsedSecondsMMSS(scoreMs / 1000);
  const time = formatElapsedSecondsMMSS(rawTimeMs / 1000);
  const hintSeconds = Math.floor(scoreMs / 1000) - Math.floor(rawTimeMs / 1000) - penalty;
  const breakdown = [`Time ${time}`, penalty > 0 && `+${penalty}s mistakes`, hintSeconds > 0 && `+${hintSeconds}s hints`].filter(Boolean);
  return (
    <View style={{ alignItems: 'center', gap: 5 }}>
      <MakeText tone="secondary" weight="medium">{day} · Daily score</MakeText>
      <MakeText accessibilityLabel={`Score: ${score}`} weight="bold" style={{ fontSize: 44, letterSpacing: -1, fontVariant: ['tabular-nums'] }}>
        {score}
      </MakeText>
      <MakeText accessibilityLabel={`Time: ${time}. ${breakdown.slice(1).join('. ')}`} tone="secondary" style={{ fontSize: 14, textAlign: 'center' }}>
        {breakdown.length === 1 ? 'No time penalties' : breakdown.join(' · ')}
      </MakeText>
      <MakeText accessibilityLiveRegion="polite" style={{ fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 6 }}>
        {statusText(status, rank, guest)}
      </MakeText>
    </View>
  );
}
