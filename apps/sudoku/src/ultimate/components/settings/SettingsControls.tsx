import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Check, ChevronDown, ChevronUp } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeSwitch } from '../../../components/make/MakeSwitch';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { Slider } from '../../../components/Slider';
import { opacity, size, space, type as typeScale } from '../../../theme/tokens';

type WebState = { pressed: boolean; hovered?: boolean };

/** Extra web-only props (ARIA, key handling) that React Native's types do not list. */
function web(props: Record<string, unknown>): object | null {
  return Platform.OS === 'web' ? props : null;
}

/**
 * The controls inside a Settings section that has opened in place (Gameplay, Theme and keypad,
 * Sound and haptics). Every control is one row in the same metrics as a list row (56px tall,
 * `space-3` × `space-4` padding), divided by a hairline, so an opened section reads as a longer
 * version of the same list rather than a different kind of screen.
 */
export function SettingsSection({ children }: { children: React.ReactNode }) {
  const { theme } = useMakeTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View>
      {rows.map((row, i) => (
        <View key={i} style={{ borderTopWidth: 1, borderTopColor: theme.card.border }}>
          {row}
        </View>
      ))}
    </View>
  );
}

function RowText({ title, detail }: { title: string; detail?: string }) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{title}</MakeText>
      {detail ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{detail}</MakeText> : null}
    </View>
  );
}

type PressRowProps = Omit<React.ComponentProps<typeof Pressable>, 'children' | 'style'> & {
  children: React.ReactNode;
  highlighted?: boolean;
};

/** One tappable row inside an opened section. Holds a ref so focus can return to it. */
const PressRow = React.forwardRef<View, PressRowProps>(function PressRow({ children, highlighted, ...rest }, ref) {
  const { theme } = useMakeTheme();
  return (
    <Pressable
      ref={ref}
      {...rest}
      style={(state) => {
        const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
        return {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
          minHeight: size.row,
          paddingVertical: space[3],
          paddingHorizontal: space[4],
          backgroundColor: highlighted || hovered ? theme.card.hoverBackground : 'transparent',
          opacity: state.pressed ? opacity.pressed : 1,
        };
      }}
    >
      {children}
    </Pressable>
  );
});

/** An on/off setting. The whole row is the switch; Space toggles it as well as Enter. */
export function ToggleRow({
  title,
  detail,
  value,
  onChange,
}: {
  title: string;
  detail?: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <PressRow
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={{ checked: value }}
      {...web({
        'aria-checked': value,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key !== ' ') return;
          e.preventDefault();
          if (!e.repeat) onChange(!value);
        },
      })}
      onPress={() => onChange(!value)}
    >
      <RowText title={title} detail={detail} />
      <MakeSwitch decorative value={value} />
    </PressRow>
  );
}

/**
 * One choice from a short list. Closed, it shows the current choice with a down chevron; open, the
 * choices are a radio group with a check on the chosen one (so the choice never relies on colour).
 * Picking one closes the list and puts focus back on the row that opened it.
 */
export function ChoiceRow<T extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: readonly { value: T; label: string; description?: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const { theme } = useMakeTheme();
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);
  const trigger = React.useRef<View>(null);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View>
      <PressRow
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={'Select ' + title.toLowerCase()}
        accessibilityValue={{ text: selected?.label }}
        accessibilityState={{ expanded: open }}
        {...web({ 'aria-expanded': open })}
        onPress={() => setOpen(!open)}
      >
        <RowText title={title} />
        <MakeText style={[typeScale.callout, { color: theme.text.secondary, flexShrink: 1, textAlign: 'right' }]}>
          {selected?.label}
        </MakeText>
        <Chevron aria-hidden size={size.icon} color={theme.text.muted} />
      </PressRow>
      {open ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={title}>
          {options.map((o) => {
            const chosen = value === o.value;
            return (
              <View key={o.value} style={{ borderTopWidth: 1, borderTopColor: theme.card.border }}>
                <PressRow
                  highlighted={chosen}
                  accessibilityRole="radio"
                  accessibilityLabel={title + ': ' + o.label}
                  accessibilityHint={o.description}
                  accessibilityState={{ checked: chosen }}
                  {...web({ 'aria-checked': chosen })}
                  onPress={() => {
                    onChange(o.value);
                    setOpen(false);
                    if (Platform.OS === 'web') trigger.current?.focus();
                  }}
                >
                  <RowText title={o.label} detail={o.description} />
                  {chosen ? <Check aria-hidden size={size.icon} color={theme.accent} /> : null}
                </PressRow>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** A number setting: the name and its value on one line, the slider underneath. */
export function SliderRow({
  title,
  detail,
  valueText,
  sliderLabel,
  action,
  disabled,
  min,
  max,
  step,
  value,
  onChange,
}: {
  title: string;
  detail?: string;
  valueText: string;
  /** Spoken name of the slider itself ("Lives limit"). */
  sliderLabel: string;
  /** One quiet button beside the value ("Test"). */
  action?: { title: string; accessibilityLabel: string; onPress: () => void };
  disabled?: boolean;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (next: number) => void;
}) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ paddingVertical: space[3], paddingHorizontal: space[4], gap: space[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.touch - space[3] }}>
        <RowText title={title} detail={detail} />
        <MakeText style={[typeScale.callout, { color: theme.text.secondary, fontVariant: ['tabular-nums'] }]}>{valueText}</MakeText>
        {action ? (
          <MakeButton
            title={action.title}
            variant="text"
            accessibilityLabel={action.accessibilityLabel}
            contentStyle={{ minHeight: size.touch }}
            onPress={action.onPress}
          />
        ) : null}
      </View>
      <Slider
        accessibilityLabel={sliderLabel}
        disabled={disabled}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
      />
    </View>
  );
}
