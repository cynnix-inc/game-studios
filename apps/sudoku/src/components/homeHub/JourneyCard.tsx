import React from 'react';
import { Pressable, View } from 'react-native';
import { Lock, Map } from 'lucide-react-native';

import { MakeCard } from '../make/MakeCard';
import { MakeText } from '../make/MakeText';
import { useMakeTheme } from '../make/MakeThemeProvider';

function DisabledIconButton({
  label,
  icon: Icon,
  color,
}: {
  label: string;
  icon: React.ComponentType<{ width?: number; height?: number; color?: string }>;
  color: string;
}) {
  const { theme: makeTheme } = useMakeTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled
      style={{
        width: 36,
        height: 36,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: makeTheme.card.border,
        backgroundColor: makeTheme.card.hoverBackground,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon width={16} height={16} color={color} />
    </Pressable>
  );
}

export function JourneyCard({ isMd }: { isMd: boolean }) {
  const { theme: makeTheme } = useMakeTheme();
  // Disabled state reads as muted (secondary/muted text on a full-opacity flat card),
  // not washed out via a card-wide opacity fade.
  return (
    <MakeCard style={{ borderRadius: 12 }}>
      <View style={{ padding: isMd ? 16 : 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <View
              style={{
                width: isMd ? 32 : 28,
                height: isMd ? 32 : 28,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: makeTheme.card.border,
                backgroundColor: makeTheme.card.hoverBackground,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Map width={isMd ? 18 : 16} height={isMd ? 18 : 16} color={makeTheme.text.muted} />
            </View>

            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MakeText tone="secondary" weight="semibold" style={{ fontSize: isMd ? 16 : 14 }}>
                  Journey
                </MakeText>
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: makeTheme.card.border,
                    backgroundColor: makeTheme.card.hoverBackground,
                  }}
                >
                  <MakeText tone="secondary" weight="bold" style={{ fontSize: 10, letterSpacing: 0.5 }}>
                    COMING SOON
                  </MakeText>
                </View>
              </View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <DisabledIconButton label="Journey map" icon={Map} color={makeTheme.text.muted} />
            <DisabledIconButton label="Journey locked" icon={Lock} color={makeTheme.text.muted} />
          </View>
        </View>
      </View>
    </MakeCard>
  );
}


