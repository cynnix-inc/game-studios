import React from 'react';
import { AppState, ScrollView, useWindowDimensions, View } from 'react-native';
import { nowUtcDateKey } from '@cynnix-studios/sudoku-core';

import { MakeScreen, screenGutter } from '../../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../../components/make/MakeScreenHeader';
import { getArchiveDateKeys } from '../../../services/dailyCalendarModel';
import { size, space } from '../../../theme/tokens';
import { resolveSelectedDateKey } from './daySelectionModel';

export function useDailySelection(initialDateKey?: string | null) {
  const [now, setNow] = React.useState(Date.now);
  const todayKey = nowUtcDateKey(now);
  const [requested, setRequested] = React.useState(initialDateKey ?? null);
  const availableDateKeys = React.useMemo(() => getArchiveDateKeys(todayKey), [todayKey]);
  const availableKeySet = React.useMemo(() => new Set(availableDateKeys), [availableDateKeys]);
  const selectedDateKey = resolveSelectedDateKey({ requested, todayKey, availableKeySet });

  React.useEffect(() => {
    // Follow the UTC day boundary while the calendar is open, including after sleep.
    const timeout = setTimeout(() => setNow(Date.now()), 60_000 - (now % 60_000));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(Date.now());
    });
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, [now]);

  return { now, todayKey, selectedDateKey, availableDateKeys, selectDate: setRequested };
}

/**
 * The frame Daily Challenge and Rankings share: one centred reading column under the standard
 * screen header (rule X1). The header holds the screen's own name and at most one action.
 */
export function DailyFrame({
  title,
  onBack,
  backLabel,
  trailing,
  children,
}: {
  title: string;
  onBack: () => void;
  /** Spoken label for the back arrow, naming where it goes ("Back to Home"). */
  backLabel?: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: screenGutter(width),
          paddingTop: space[2],
          paddingBottom: space[8],
        }}
      >
        <View style={{ width: '100%', maxWidth: size.column, alignSelf: 'center', gap: space[4] }}>
          <MakeScreenHeader title={title} onBack={onBack} backLabel={backLabel} trailing={trailing} />
          {children}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}
