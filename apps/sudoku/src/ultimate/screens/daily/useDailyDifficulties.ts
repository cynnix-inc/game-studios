import React from 'react';
import type { Difficulty } from '@cynnix-studios/sudoku-core';
import { loadDailyByDateKey, loadDailyDifficulties } from '../../../services/daily';

export function useDailyDifficulties(todayKey: string, selectedDateKey?: string): Readonly<Record<string, Difficulty | undefined>> {
  const [levels, setLevels] = React.useState<Record<string, Difficulty> | null>(null);
  React.useEffect(() => {
    let active = true;
    setLevels(null);
    void loadDailyDifficulties(todayKey).then((result) => {
      if (active) setLevels(result);
    });
    return () => { active = false; };
  }, [todayKey]);

  // Wait for the index first. Only a legacy or incomplete index needs a
  // separate lookup, and then only for the date the player actually chose.
  React.useEffect(() => {
    if (!levels || !selectedDateKey || levels[selectedDateKey]) return;
    let active = true;
    void loadDailyByDateKey(selectedDateKey).then((daily) => {
      if (active && daily.ok) setLevels({ ...levels, [selectedDateKey]: daily.payload.difficulty });
    }).catch(() => {
      // Local results and saved puzzles are still useful offline.
    });
    return () => { active = false; };
  }, [levels, selectedDateKey]);
  return levels ?? {};
}
