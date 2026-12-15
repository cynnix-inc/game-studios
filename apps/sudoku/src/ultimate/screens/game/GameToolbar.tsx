import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Keyboard, type LucideIcon } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { opacity, radius, size, space, type as typeScale } from '../../../theme/tokens';

export type PlayTool = {
  id: 'undo' | 'redo' | 'erase' | 'notes' | 'lock' | 'hint';
  /** Visible word under the icon. */
  text: string;
  /** Spoken name when it differs from the word ("Notes on"). */
  label?: string;
  icon: LucideIcon;
  disabled?: boolean;
  /** Notes or Lock switched on; for Hint, a hint is open. */
  active?: boolean;
  /** Toggles report aria-pressed. */
  toggle?: boolean;
  /**
   * Hint only, while it offers a logic hint: whether that hint is open (aria-expanded). Hint opens
   * guidance rather than switching a mode, so it never reports pressed.
   */
  expanded?: boolean;
  onPress: () => void;
};

type WebState = { pressed: boolean; hovered?: boolean };

const HINT_WEIGHT = 1.25;

/**
 * The six play tools (design system GameToolbar), always in the same places: Undo, Redo, Erase,
 * Notes, Lock, Hint. A tool that can't be used now stays where it is, drawn inactive, so nothing
 * shifts under a finger (D3, X7). Notes and Lock look on when on (accent, outlined); an open hint
 * turns the Hint place into a warm, outlined "Hide hint".
 */
export function GameToolbar({ tools, width, height, frozen, narrow = false }: {
  tools: readonly PlayTool[];
  width: number;
  height: number;
  /** The run is over: every tool is inactive. */
  frozen: boolean;
  /** Under 360 wide the places touch (no gap). */
  narrow?: boolean;
}) {
  const { theme } = useMakeTheme();
  // The places also touch whenever a gap would push one below 44px (a short landscape phone's side
  // column is about 270 wide), so the row never runs past the edge of the screen.
  const roomy = width >= Math.ceil(size.touch * (tools.length - 1 + HINT_WEIGHT)) + space[1] * (tools.length - 1);
  const gap = narrow || !roomy ? 0 : space[1];
  const unit = (width - gap * (tools.length - 1)) / (tools.length - 1 + HINT_WEIGHT);
  return (
    <View testID="play-tools" style={{ flexDirection: 'row', gap }}>
      {tools.map(({ id, text, label, icon: Icon, active = false, disabled = false, toggle, expanded, onPress }) => {
        const inactive = disabled || frozen;
        const hint = id === 'hint';
        const place = hint ? unit * HINT_WEIGHT : unit;
        // A long Daily hint label ("Reveal +60s") wraps onto two lines in a narrow place; on a short
        // toolbar the icon then gives way so both lines fit.
        const stack = text.length * 6.7 > place - 6;
        const showIcon = !stack || height >= 60;
        const on = active && !inactive;
        const ink = inactive ? theme.text.muted : on ? (hint ? theme.warmText : theme.accent) : theme.text.secondary;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={label ?? text}
            accessibilityState={{ disabled: inactive, selected: toggle ? on : undefined }}
            {...(Platform.OS === 'web' && toggle ? { 'aria-pressed': on } : {})}
            aria-expanded={expanded}
            disabled={inactive}
            onPress={onPress}
            style={(state) => {
              const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered) && !inactive;
              return {
                flex: hint ? HINT_WEIGHT : 1,
                minWidth: size.touch,
                height,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: on ? ink : 'transparent',
                gap: space[1],
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on
                  ? (hint ? theme.warmSurface : theme.card.background)
                  : hovered ? theme.card.hoverBackground : 'transparent',
                opacity: state.pressed ? opacity.pressed : 1,
              };
            }}
          >
            {/* The button owns the spoken name. TalkBack otherwise reads the drawing and the word again. */}
            {showIcon ? (
              <Icon aria-hidden size={height < 50 ? size.icon : size.iconLg} color={ink} strokeWidth={inactive ? 1.5 : 2} />
            ) : null}
            <MakeText aria-hidden style={[typeScale.caption, { color: ink, textAlign: 'center' }]}>
              {stack ? text.replace(' ', '\n') : text}
            </MakeText>
          </Pressable>
        );
      })}
    </View>
  );
}

const SHORTCUTS = [['N', 'Notes'], ['U', 'Undo'], ['R', 'Redo'], ['Del', 'Erase']] as const;

/** The keyboard line under the keys on wide screens. Esc reads "Close" while a hint is open. */
export function ShortcutLine({ hintOpen }: { hintOpen: boolean }) {
  const { theme } = useMakeTheme();
  const items = [...SHORTCUTS, ['Esc', hintOpen ? 'Close' : 'Pause'] as const];
  return (
    <View
      testID="play-shortcuts"
      accessible
      accessibilityLabel={'Keyboard shortcuts: ' + items.map(([key, what]) => (key === 'Del' ? 'Delete' : key === 'Esc' ? 'Escape' : key) + ' ' + what).join(', ')}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[1] }}
    >
      <Keyboard aria-hidden size={size.iconSm} color={theme.text.secondary} />
      {items.map(([key, what]) => (
        <MakeText key={key} style={[typeScale.footnote, { color: theme.text.secondary }]}>
          <MakeText style={[typeScale.footnote, { color: theme.text.primary, fontWeight: '700' }]}>{key}</MakeText>
          {' ' + what}
        </MakeText>
      ))}
    </View>
  );
}
