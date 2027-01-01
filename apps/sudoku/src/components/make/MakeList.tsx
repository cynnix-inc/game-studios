import React from 'react';
import { Platform, Pressable, View, type PressableProps } from 'react-native';
import { Check, ChevronDown, ChevronRight, ChevronUp } from 'lucide-react-native';

import { opacity, radius, size, space, type as typeScale } from '../../theme/tokens';
import { MakeText } from './MakeText';
import { useMakeTheme } from './MakeThemeProvider';

type WebState = { pressed: boolean; hovered?: boolean };

const FlatContext = React.createContext(false);

/**
 * A group of rows with a quiet label above it (design system ListRow). Boxed (`surface`, 1px
 * `border`, `radius-lg`) on Settings, the pause menu and sheets; `flat` (no panel, hairline
 * dividers) on Progress, which keeps its calm look (D6).
 */
export function MakeListGroup({
  label,
  labelSize = 'callout',
  flat = false,
  tone,
  children,
  testID,
}: {
  label?: string;
  /** `title3` in Settings; `headline` on the pause menu; `callout` elsewhere. */
  labelSize?: 'callout' | 'headline' | 'title3';
  flat?: boolean;
  /** `danger`: the group stands alone on `danger-surface` (the pause menu's Restart). */
  tone?: 'danger';
  children: React.ReactNode;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View testID={testID}>
      {label ? (
        <MakeText
          accessibilityRole="header"
          style={[typeScale[labelSize], { color: theme.text.secondary, fontWeight: '600', marginBottom: space[2] }]}
        >
          {label}
        </MakeText>
      ) : null}
      <FlatContext.Provider value={flat}>
        <View
          style={
            flat
              ? null
              : {
                  backgroundColor: tone === 'danger' ? theme.danger.surface : theme.card.background,
                  borderWidth: 1,
                  borderColor: tone === 'danger' ? theme.danger.border : theme.card.border,
                  borderRadius: radius.lg,
                  overflow: 'hidden',
                }
          }
        >
          {rows.map((row, i) => (
            <View
              key={i}
              style={
                flat
                  ? { borderBottomWidth: 1, borderBottomColor: theme.card.border }
                  : i > 0
                    ? { borderTopWidth: 1, borderTopColor: theme.card.border }
                    : null
              }
            >
              {row}
            </View>
          ))}
        </View>
      </FlatContext.Provider>
    </View>
  );
}

/** Space between stacked groups (`space-5`). */
export const LIST_GROUP_GAP = space[5];

export type ListRowChevron = 'right' | 'down' | 'up' | 'none';

/**
 * One row: one destination or one action. Leading icon in `accent`, title `headline`, optional
 * subtitle `callout` `text-secondary`, optional value, and a chevron in `text-muted`: right when the
 * row opens another page, down when it opens in place (rule: "tell opening apart from expanding").
 */
export function MakeListRow({
  icon,
  title,
  subtitle,
  value,
  chevron = 'right',
  danger = false,
  selected,
  trailing,
  onPress,
  disabled,
  ...rest
}: Omit<PressableProps, 'children' | 'style'> & {
  /** A lucide icon component; drawn at `size-icon` in `accent` (or `danger`). */
  icon?: React.ComponentType<{ size?: number; color?: string }>;
  title: string;
  subtitle?: string;
  value?: string;
  chevron?: ListRowChevron;
  danger?: boolean;
  /** In a list of choices: the chosen row gets a `surface-hover` ground and a check. */
  selected?: boolean;
  /** Replaces value and chevron (a switch, a button). */
  trailing?: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
  const flat = React.useContext(FlatContext);
  const Icon = icon;
  const ink = danger ? theme.danger.text : theme.text.primary;
  const Chevron = chevron === 'down' ? ChevronDown : chevron === 'up' ? ChevronUp : ChevronRight;

  const body = (hovered: boolean) => (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        minHeight: flat ? 57 : size.row,
        paddingVertical: space[3],
        paddingHorizontal: flat ? 0 : space[4],
        backgroundColor: selected || (hovered && !flat) ? theme.card.hoverBackground : 'transparent',
      }}
    >
      {Icon ? <Icon aria-hidden size={size.icon} color={danger ? theme.danger.text : theme.accent} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <MakeText style={[typeScale.headline, { color: ink }]}>{title}</MakeText>
        {subtitle ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{subtitle}</MakeText> : null}
      </View>
      {trailing ?? (
        <>
          {value ? (
            <MakeText style={[typeScale.callout, { color: theme.text.secondary, fontVariant: ['tabular-nums'] }]}>{value}</MakeText>
          ) : null}
          {selected ? <Check aria-hidden size={size.icon} color={theme.accent} /> : null}
          {chevron !== 'none' && !selected ? <Chevron aria-hidden size={size.icon} color={theme.text.muted} /> : null}
        </>
      )}
    </View>
  );

  if (!onPress) {
    return <View accessible={rest.accessible} accessibilityLabel={rest.accessibilityLabel} testID={rest.testID}>{body(false)}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected !== undefined ? { selected, disabled: Boolean(disabled) } : { disabled: Boolean(disabled) }}
      {...(Platform.OS === 'web' && selected !== undefined ? ({ 'aria-pressed': selected } as unknown as object) : null)}
      onPress={onPress}
      disabled={disabled}
      {...rest}
      style={(state) => ({ opacity: disabled ? opacity.disabled : state.pressed ? opacity.pressed : 1 })}
    >
      {(state) => body(Platform.OS === 'web' && Boolean((state as WebState).hovered))}
    </Pressable>
  );
}
