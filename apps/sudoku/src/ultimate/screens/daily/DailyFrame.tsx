import React from 'react';
import { AppState, ScrollView, useWindowDimensions, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { nowUtcDateKey } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeScreen } from '../../../components/make/MakeScreen';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { getArchiveDateKeys } from '../../../services/dailyCalendarModel';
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

export function DailyFrame({
  title,
  onBack,
  onToday,
  period,
  heading,
  onPrevious,
  onNext,
  children,
}: {
  title: string;
  onBack: () => void;
  onToday?: () => void;
  period: 'month' | 'day';
  heading: string;
  onPrevious?: () => void;
  onNext?: () => void;
  children: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const compact = height < 740;
  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          alignItems: 'center',
          paddingHorizontal: width < 375 ? 16 : 24,
          paddingVertical: compact ? 12 : 24,
        }}
      >
        <View style={{ width: '100%', maxWidth: 500 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: compact ? 10 : 24 }}>
            <View style={{ width: 58, alignItems: 'flex-start' }}>
              <MakeButton
                title=""
                variant="ghost"
                elevation="flat"
                accessibilityLabel="Back"
                leftIcon={<ChevronLeft size={22} color={theme.text.primary} />}
                contentStyle={{ minHeight: 46, minWidth: 46 }}
                onPress={onBack}
              />
            </View>
            <MakeText accessibilityRole="header" weight="semibold" style={{ flex: 1, fontSize: 18, textAlign: 'center' }}>
              {title}
            </MakeText>
            <View style={{ width: 58 }}>
              {onToday ? (
                <MakeButton
                  title="Today"
                  variant="ghost"
                  accessibilityLabel="Jump back to today"
                  titleStyle={{ fontSize: 14, color: theme.accent }}
                  contentStyle={{ minHeight: 46, paddingHorizontal: 0 }}
                  onPress={onToday}
                />
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <MakeButton
              title=""
              variant="ghost"
              accessibilityLabel={`Previous ${period}`}
              disabled={!onPrevious}
              onPress={onPrevious}
              leftIcon={<ChevronLeft size={21} color={onPrevious ? theme.text.primary : theme.text.muted} />}
              contentStyle={{ minHeight: 46, minWidth: 46 }}
            />
            <MakeText
              accessibilityRole="header"
              weight="bold"
              style={{ flex: 1, fontSize: width < 375 ? 20 : width < 440 ? 23 : 28, textAlign: 'center', letterSpacing: -0.7 }}
            >
              {heading}
            </MakeText>
            <MakeButton
              title=""
              variant="ghost"
              accessibilityLabel={`Next ${period}`}
              disabled={!onNext}
              onPress={onNext}
              leftIcon={<ChevronRight size={21} color={onNext ? theme.text.primary : theme.text.muted} />}
              contentStyle={{ minHeight: 46, minWidth: 46 }}
            />
          </View>
          {children}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}
