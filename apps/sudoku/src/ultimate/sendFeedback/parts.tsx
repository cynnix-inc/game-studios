import React from 'react';
import { Platform, ScrollView, TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';
import { ChevronLeft, X } from 'lucide-react-native';

import { MakeIconButton } from '../../components/make/MakeIconButton';
import { screenGutter } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import type { Trouble } from './api';
import { goBack, useFeedback } from './useFeedback';

export const TROUBLE: Record<Trouble, string> = {
  noAccess: 'Your private link doesn’t work any more. Ask for a new one.',
  changed: 'This changed since you opened it. Go back and have another look.',
  tooMany: 'That’s a lot for one day. Try again tomorrow.',
  offline: 'No connection. Check it, then try again.',
  failed: 'That didn’t work. Try again.',
};

/** Close (the X) leaves all of it. The host asks first when something would be lost. */
export const CloseContext = React.createContext<() => void>(() => undefined);

/** One page of Send feedback: Back when another page opened it, its name, and Close (rule X1). */
export function Page({ title, wide = false, scroll = true, children }: {
  title: string;
  /** Room for the picture beside the words, on a screen that has it. */
  wide?: boolean;
  scroll?: boolean;
  children: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
  const { width } = useWindowDimensions();
  const close = React.useContext(CloseContext);
  const inside = useFeedback((s) => s.trail.length > 1);
  const gutter = screenGutter(width);
  const column = { width: '100%' as const, maxWidth: (wide ? 1200 : size.column) + 2 * gutter, alignSelf: 'center' as const, paddingHorizontal: gutter };
  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={[column, { flexDirection: 'row', alignItems: 'center', gap: space[1], minHeight: 56, marginTop: space[1] }]}>
        {inside ? (
          <MakeIconButton testID="feedback-back" accessibilityLabel="Back" onPress={goBack} style={{ marginLeft: -space[3] }}
            icon={<ChevronLeft size={size.iconLg} color={theme.text.primary} />} />
        ) : null}
        <MakeText accessibilityRole="header" numberOfLines={1} style={[typeScale.title2, { flex: 1, minWidth: 0, color: theme.text.primary }]}>{title}</MakeText>
        <MakeIconButton testID="feedback-close" accessibilityLabel="Close feedback" onPress={close} style={{ marginRight: -space[3] }}
          icon={<X size={size.iconLg} color={theme.text.secondary} />} />
      </View>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <View style={[column, { paddingTop: space[2], paddingBottom: space[8] }]}>{children}</View>
        </ScrollView>
      ) : <View style={[column, { flex: 1, minHeight: 0, paddingBottom: space[4] }]}>{children}</View>}
    </View>
  );
}

/** A text field under its label, in the same look as the one on Sign in. */
export function Field({ label, tall = false, style, ...rest }: TextInputProps & { label: string; /** Several lines. */ tall?: boolean }) {
  const { theme } = useMakeTheme();
  const { height } = useWindowDimensions();
  const [focused, setFocused] = React.useState(false);
  const box = React.useRef<View | null>(null);
  // To the middle of what the keyboard leaves of the page, so the button under it shows too.
  React.useEffect(() => {
    if (focused) (box.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'center' });
  }, [focused, height]);
  return (
    <View ref={box} style={{ gap: space[2] }}>
      <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{label}</MakeText>
      <TextInput
        {...rest}
        accessibilityLabel={label}
        multiline={tall}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={theme.input.placeholder}
        style={[
          typeScale.body,
          {
            height: tall ? 84 : size.control, borderWidth: 1, borderRadius: radius.md, borderColor: theme.input.border,
            backgroundColor: theme.input.background, color: theme.input.text,
            paddingHorizontal: space[4], paddingVertical: tall ? space[3] : 0,
          },
          Platform.OS === 'web' ? ({
            resize: 'none', outlineStyle: 'solid', outlineWidth: focused ? 2 : 0, outlineOffset: 2, outlineColor: theme.focusRing,
          } as unknown as object) : null,
          style,
        ]}
      />
    </View>
  );
}
