/**
 * Sizes, spacing, corners, type and opacity: the design system's non-colour tokens
 * (design/system/src/tokens.mjs, approved 15 Dec 2026). Colour lives in `makeTheme.ts`.
 *
 * Use these names instead of raw numbers, so a screen stays on the scale.
 */

/** 4-point spacing scale. */
export const space = {
  /** Icon-to-label inside a control; stacked caption gaps. */
  1: 4,
  /** Default gap between related items. */
  2: 8,
  /** Gap between tiles; list-row icon to text. */
  3: 12,
  /** Card padding, list-row side padding, phone screen gutter. */
  4: 16,
  /** Gap between groups inside a sheet. */
  5: 20,
  /** Sheet padding, tablet/desktop screen gutter, button side padding. */
  6: 24,
  /** Space between sections of a screen. */
  8: 32,
  /** Top of a screen to its title on desktop. */
  10: 40,
  /** Large section breaks. */
  12: 48,
  /** Hero spacing on desktop only. */
  16: 64,
} as const;

export const radius = {
  /** Hint cue inside a cell, tiny markers. */
  xs: 4,
  /** Board frame, digit keys in the one-row layout, calendar days. */
  sm: 8,
  /** Choice tiles, digit keys, text fields, notices, coach prompts, toasts. */
  md: 12,
  /** Cards and grouped lists. */
  lg: 16,
  /** Sheets and dialogs. */
  xl: 24,
  /** Everything you tap that is a button. */
  full: 999,
} as const;

export const size = {
  /** Smallest tap target in any direction. */
  touch: 44,
  /** Standard buttons, segmented controls, text fields. */
  control: 48,
  /** Hero buttons: home New Game / Daily / Continue, Start puzzle, win-card primary. */
  controlLg: 56,
  /** Minimum height of a one-line list row (two lines grow to about 72). */
  row: 56,
  iconSm: 16,
  icon: 20,
  iconLg: 24,
  /** Max width of a floating sheet. */
  sheet: 480,
  /** Max width of a dialog. */
  dialog: 420,
  /** Max width of a single reading column on wide screens. */
  column: 512,
  /** Largest the board ever gets (desktop). */
  boardMax: 624,
} as const;

export const opacity = {
  disabled: 0.5,
  /** Momentary press feedback where there is no hover colour. */
  pressed: 0.8,
  /** A digit key whose number is fully placed. */
  spent: 0.3,
  /** Keys and cells pushed back while a hint is shown. */
  dimmed: 0.4,
} as const;

export const breakpoint = {
  /** From this width (and at least 540 tall) sheets float centred instead of rising from the bottom. */
  sheetFloat: 620,
  /** From this width the game puts the keypad beside the board. */
  sideBySide: 900,
  /** From this width (or wider than 1.25x the height) home splits into art and menu columns. */
  wideHome: 900,
  /** Below this height: compact home and tighter sheets. */
  compactHeight: 740,
} as const;

type TextStyle = {
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '600' | '700';
  letterSpacing?: number;
};

/** The twelve text styles. Nothing else should set a font size. */
export const type = {
  /** Home title, the one-word result on the win card. Under 740 tall use title1. */
  display: { fontSize: 40, lineHeight: 44, fontWeight: '700', letterSpacing: -1.5 },
  /** Hero heading inside a screen (the month on Daily, the date on Rankings). */
  title1: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.8 },
  /** Screen header titles, sheet and dialog titles. */
  title2: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.6 },
  /** Section headings, card titles. */
  title3: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  /** Button labels, list-row titles, tile labels, the timer. */
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  /** Paragraphs. */
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  /** Row subtitles, helper text, coach prompts. */
  callout: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  /** Metadata: legends, timestamps, keyboard hints, sync status. */
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  /** Toolbar labels, badges, calendar weekday letters. */
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.2 },
  /** Digit-pad remaining counts only. */
  micro: { fontSize: 11, lineHeight: 13, fontWeight: '600' },
  /** One hero number per screen. Tabular figures. */
  numeralXl: { fontSize: 44, lineHeight: 48, fontWeight: '700', letterSpacing: -1 },
  /** Digit-pad keys (scaled by Digit Size). Tabular figures. */
  numeralLg: { fontSize: 25, lineHeight: 27, fontWeight: '600' },
} as const satisfies Record<string, TextStyle>;

export type TypeStyle = keyof typeof type;
