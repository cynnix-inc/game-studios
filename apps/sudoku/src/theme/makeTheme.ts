/**
 * Colour per theme. These are the design system's colour tokens (design/system/src/tokens.mjs,
 * approved 15 Dec 2026); the comment on each key names its token. Sizes, spacing, corners and type
 * live in `tokens.ts`.
 */
export type MakeTheme = {
  /** `bg`: the flat ground behind every screen. (The three-stop gradient and particles are retired.) */
  bg: string;
  /** `bg-scene`: ground under the home scene art, so the painting melts into the page. */
  bgScene: string;
  card: {
    /** `surface`: cards, grouped lists, choice tiles. Opaque in every theme (no frosted glass). */
    background: string;
    /** `border`: hairlines on containers. Decorative only: never the only sign something can be pressed. */
    border: string;
    /** `surface-hover`: hover and pressed fill for anything drawn on a card. */
    hoverBackground: string;
  };
  input: {
    /** `field` */
    background: string;
    /** `border-control` */
    border: string;
    /** `text` */
    text: string;
    /** `text-muted` */
    placeholder: string;
  };
  text: {
    /** `text` */
    primary: string;
    /** `text-secondary` */
    secondary: string;
    /** `text-muted`: still at least 4.5:1 on bg and surface; never go lighter. */
    muted: string;
  };
  button: {
    /** `primary`: the ONE primary button on a screen. Solid in every theme. */
    primary: string;
    /** `primary-hover` */
    primaryHover: string;
    /** `secondary`: secondary buttons, the pause button, digit keys. */
    secondaryBackground: string;
    /** `secondary-hover` */
    secondaryBackgroundHover: string;
    /** `border-control`: the outline of anything you press (rule X3). */
    border: string;
    /** `on-primary`: label and icon on primary, and on a locked digit key. */
    textOnPrimary: string;
  };
  /** `accent`: the one interactive colour. Not for decoration. */
  accent: string;
  /** `focus-ring`: keyboard focus, a solid 2px ring 2px outside the element. */
  focusRing: string;
  /** `warm`: celebration only (streak, trophy, rank 1, unlocked achievements). Icons and large numerals. */
  accentWarm: string;
  /** `warm-text`: small text in the warm family (coach prompts, the hint card). */
  warmText: string;
  /** `warm-surface`: soft panel behind coach prompts and the hint card. */
  warmSurface: string;
  /** Destructive actions and error messages: ONE red per theme. */
  danger: {
    /** `danger-surface` */
    surface: string;
    /** `danger-border` */
    border: string;
    /** `danger` */
    text: string;
  };
  control: {
    /** `border-control`: outline of buttons, fields, keys and the off switch. At least 3:1 (X3). */
    border: string;
    /** `control-track`: the empty part of sliders and progress bars, the inside of an off switch. */
    track: string;
    /** `control-knob`: switch knob and slider thumb. */
    knob: string;
  };
  /** `scrim`: dims the page behind sheets and dialogs. */
  scrim: string;
  /** Toast pill: the same dark slate in every theme, so a toast always reads as "on top". */
  inverse: {
    /** `surface-inverse` */
    surface: string;
    /** `border-inverse` */
    border: string;
    /** `text-inverse` */
    text: string;
  };
  /** Drawn on top of the home scene art. */
  scene: {
    /** `scene-ink`: title, header icons and labels over the art. */
    ink: string;
    /** `scene-scrim`: top-down fade that keeps scene-ink legible. */
    scrim: string;
    /** `scene-chip`: badge disc on scene thumbnails. */
    chip: string;
    /** `scene-done`: check mark on an unlocked scene thumbnail. */
    done: string;
  };
  /** Game board (board.md in the design system). Cell and highlight grounds must stay six-digit hex: the Highlight setting scales them. */
  board: {
    /** `board-frame`: the box-line colour, so the edge of the grid reads as one more box line (D1). */
    frame: string;
    /** `board-line` */
    minorLine: string;
    /** `board-line-box` */
    boxSeparator: string;
    /** `board-cell` */
    cell: string;
    /** `board-digit-given` */
    digitGiven: string;
    /** `board-digit-entered`: the player's own digits. 4.5:1 on every ground at every Highlight setting. */
    digitUser: string;
    /** `board-digit-hint` */
    digitHint: string;
    /** `board-digit-note` */
    note: string;
    /** `board-cell-selected` */
    selectedCell: string;
    /** `board-ring` */
    selectionRing: string;
    /** `board-cell-peer` */
    peerCell: string;
    /**
     * `board-cell-same`: squares holding the digit in focus (Lock mode's, or the selected square's),
     * and the ninth of a square where that digit is pencilled in (decision D12, 31 Dec 2026). At least
     * 3:1 against `cell` (tester feedback 15 Dec 2026: the old grounds, 1.2 to 1.5:1, went unnoticed).
     */
    sameDigitCell: string;
    /** `board-digit-same`: the digit, big or pencilled, on that ground. 4.5:1 on it. */
    digitSame: string;
    /** `board-cell-error` */
    errorCell: string;
    /** `board-digit-error` */
    errorDigit: string;
    /** `board-cell-conflict` */
    conflictPeerCell: string;
  };
};

export type MakeThemeType = 'default' | 'light' | 'dark' | 'grayscale' | 'device';

const SHARED = {
  scrim: 'rgba(0, 10, 16, 0.64)',
  inverse: { surface: 'rgba(15, 23, 42, 0.92)', border: 'rgba(255, 255, 255, 0.15)', text: '#ffffff' },
  scene: { ink: '#f6faf9', scrim: 'rgba(3, 23, 29, 0.67)', chip: 'rgba(2, 24, 32, 0.8)', done: '#87fbe6' },
} as const;

/**
 * Decision D1 (approved 15 Dec 2026, "Raise contrast") is what the board values below implement in
 * every theme: notes and every digit at least 4.5:1, cell and box lines at least 3:1, on every cell
 * ground (resting, selected, row and column, same digit) at every Highlight level. It replaces the
 * deliberately faint lines of 10 Aug 2026 (2.0–2.5:1) and, in Light, deepens typed digits and hints
 * one step. The minimum ratios per theme are tabulated in design/system/project/board.md.
 */

/**
 * "Midnight Focus": dark blue-black ground with a single teal interactive accent.
 */
const makeThemeDefault: MakeTheme = {
  bg: '#10161a',
  bgScene: '#081b21',
  card: { background: '#1a2328', border: '#26333a', hoverBackground: '#1f2a30' },
  input: { background: '#141b20', border: '#7c8b90', text: '#f2f5f5', placeholder: '#7c8b90' },
  text: { primary: '#f2f5f5', secondary: '#b9c7cb', muted: '#7c8b90' },
  button: {
    primary: '#2fc4d6',
    primaryHover: '#4ad1e1',
    secondaryBackground: '#1a2328',
    secondaryBackgroundHover: '#1f2a30',
    border: '#7c8b90',
    textOnPrimary: '#0c1417',
  },
  accent: '#2fc4d6',
  focusRing: '#2fc4d6',
  accentWarm: '#ffb347',
  warmText: '#ffb347',
  warmSurface: 'rgba(255, 181, 67, 0.08)',
  danger: { surface: '#3a1e1d', border: '#5c2e2b', text: '#ff8b80' },
  control: { border: '#7c8b90', track: '#26333a', knob: '#ffffff' },
  ...SHARED,
  board: {
    frame: '#8fa0a6',
    minorLine: '#7c8b90',
    boxSeparator: '#8fa0a6',
    cell: '#172025',
    digitGiven: '#f2f5f5',
    digitUser: '#2fc4d6',
    digitHint: '#9ae1ea',
    note: '#b9c7cb',
    selectedCell: '#0e3a42',
    selectionRing: '#2fc4d6',
    peerCell: '#1d2b32',
    sameDigitCell: '#247884',
    digitSame: '#ffffff',
    errorCell: '#3a1e1d',
    errorDigit: '#ff8b80',
    conflictPeerCell: '#33262a',
  },
};

const makeThemeLight: MakeTheme = {
  bg: '#f8fafc',
  bgScene: '#f8fafc',
  // Hover was white 90% on white 80%: invisible. Slate-100 shows.
  card: { background: '#ffffff', border: '#e2e8f0', hoverBackground: '#f1f5f9' },
  input: { background: '#ffffff', border: '#64748b', text: '#0f172a', placeholder: '#64748b' },
  text: { primary: '#0f172a', secondary: '#334155', muted: '#64748b' },
  button: {
    // Solid purple-600: the purple-to-pink gradient is retired.
    primary: '#9333ea',
    primaryHover: '#7e22ce',
    secondaryBackground: '#e2e8f0',
    secondaryBackgroundHover: '#cbd5e1',
    border: '#64748b',
    textOnPrimary: '#ffffff',
  },
  accent: '#9333ea',
  focusRing: '#9333ea',
  accentWarm: '#d97706',
  // Amber is too pale for small text on white: the warm family's text is a deep brown.
  warmText: '#854000',
  warmSurface: '#fff5de',
  // One red: red-700 (messages used red-600, buttons red-700).
  danger: { surface: '#fee2e2', border: '#fca5a5', text: '#b91c1c' },
  control: { border: '#64748b', track: '#cbd5e1', knob: '#ffffff' },
  ...SHARED,
  board: {
    frame: '#334155',
    minorLine: '#64748b',
    boxSeparator: '#334155',
    cell: '#ffffff',
    digitGiven: '#0f172a',
    /**
     * purple-700, one step deeper than the accent (D1). On 10 Aug 2026 the vivid purple-600 was
     * kept on purpose, to keep typed digits far from the near-black givens, at the cost of three
     * known gaps under 4.5:1 (row and column, same digit, clashing squares). D1 chose legibility on
     * every highlight: purple-700 clears 4.5:1 everywhere and stays clearly purple. It is NOT
     * purple-800, the deeper step rejected in August.
     */
    digitUser: '#7e22ce',
    // cyan-800 (D1; was cyan-700).
    digitHint: '#155e75',
    note: '#475569',
    selectedCell: '#f3e8ff',
    selectionRing: '#9333ea',
    /**
     * Slate, deliberately not the accent's purple: this is the ground a typed digit most often sits
     * on. One step quieter than slate-200 (D1), so small digits keep 4.5:1 on it at Max; it still
     * clears the 15% visible step at Normal that highlightStrength.test.ts guards.
     */
    peerCell: '#e8edf3',
    /**
     * Blue (decision D13, Neil, 31 Dec 2026). It was orange, which read as a warning next to the red
     * of a wrong entry. Three cool states, told apart by more than hue: pale slate for "shares a
     * house", solid blue for "same digit", pale purple with a ring for "you are here".
     */
    sameDigitCell: '#5f8df0',
    digitSame: '#0f172a',
    errorCell: '#fecaca',
    errorDigit: '#991b1b',
    conflictPeerCell: '#fee2e2',
  },
};

const makeThemeDark: MakeTheme = {
  bg: '#09090b',
  bgScene: '#09090b',
  // White 5% / 10% over the ground, flattened: same colour as the old frosted glass, now opaque.
  card: { background: '#151517', border: 'rgba(255, 255, 255, 0.1)', hoverBackground: '#222223' },
  input: { background: '#151517', border: '#94a3b8', text: '#ffffff', placeholder: '#94a3b8' },
  text: { primary: '#ffffff', secondary: '#cbd5e1', muted: '#94a3b8' },
  button: {
    primary: '#ffffff',
    primaryHover: '#f1f5f9',
    secondaryBackground: 'rgba(255, 255, 255, 0.1)',
    secondaryBackgroundHover: 'rgba(255, 255, 255, 0.2)',
    border: '#94a3b8',
    textOnPrimary: '#020617',
  },
  accent: '#cbd5e1',
  focusRing: '#cbd5e1',
  accentWarm: '#ffb347',
  warmText: '#ffb347',
  warmSurface: 'rgba(255, 181, 67, 0.08)',
  danger: { surface: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.45)', text: '#f87171' },
  control: { border: '#94a3b8', track: 'rgba(255, 255, 255, 0.1)', knob: '#ffffff' },
  ...SHARED,
  board: {
    frame: '#cbd5e1',
    minorLine: '#94a3b8',
    boxSeparator: '#cbd5e1',
    cell: '#18181b',
    /**
     * The two kinds of digit are told apart by DIMMING THE GIVENS, not by weakening what the player
     * typed (owner call 2026-08-10): the player's digits are the brightest thing on the board.
     * `#ABABB4` is as dim as this can go: a given can be SELECTED, and `selectedCell` is the
     * lightest ground on the board, so anything dimmer drops under 4.5:1 there.
     */
    digitGiven: '#ababb4',
    digitUser: '#ffffff',
    digitHint: '#a5f3fc',
    // Notes match the givens (D1; was #71717a, under 4.5:1).
    note: '#ababb4',
    selectedCell: '#334155',
    selectionRing: '#cbd5e1',
    peerCell: '#1e1e21',
    sameDigitCell: '#69696b',
    digitSame: '#ffffff',
    errorCell: '#3f1d1d',
    errorDigit: '#f87171',
    conflictPeerCell: '#2c2022',
  },
};

const makeThemeGrayscale: MakeTheme = {
  bg: '#111827',
  bgScene: '#111827',
  card: { background: '#292f3d', border: 'rgba(255, 255, 255, 0.2)', hoverBackground: '#353b47' },
  input: { background: '#292f3d', border: '#9ca3af', text: '#ffffff', placeholder: '#9ca3af' },
  text: { primary: '#ffffff', secondary: '#d1d5db', muted: '#9ca3af' },
  button: {
    primary: '#ffffff',
    primaryHover: '#e5e7eb',
    secondaryBackground: 'rgba(255, 255, 255, 0.1)',
    secondaryBackgroundHover: 'rgba(255, 255, 255, 0.2)',
    border: '#9ca3af',
    textOnPrimary: '#111827',
  },
  accent: '#d1d5db',
  focusRing: '#d1d5db',
  // Grayscale stays colourless: the warm family maps to neutral gray (the coach panel showed amber).
  accentWarm: '#d1d5db',
  warmText: '#d1d5db',
  warmSurface: 'rgba(209, 213, 219, 0.08)',
  // Destructive keeps a muted red even in grayscale.
  danger: { surface: '#3b2626', border: '#5d3a3a', text: '#fca5a5' },
  control: { border: '#9ca3af', track: 'rgba(255, 255, 255, 0.2)', knob: '#ffffff' },
  ...SHARED,
  board: {
    frame: '#d1d5db',
    minorLine: '#b0b6bf',
    boxSeparator: '#d1d5db',
    cell: '#1f2937',
    /**
     * Same intent as Dark (the player's digits are the brightest thing on the board), but grayscale
     * cannot buy much separation this way: its grounds run light, so every digit has to stay above
     * ~0.68 luminance to clear 4.5:1. Widening the gap needs weight, not colour.
     */
    digitGiven: '#d9d9de',
    digitUser: '#ffffff',
    digitHint: '#e5e7eb',
    // Notes match the givens (D1; was #9ca3af).
    note: '#d9d9de',
    selectedCell: '#4b5563',
    selectionRing: '#d1d5db',
    peerCell: '#2a3442',
    sameDigitCell: '#70767f',
    digitSame: '#ffffff',
    errorCell: '#3b2626',
    errorDigit: '#fca5a5',
    conflictPeerCell: '#2e2626',
  },
};

export const makeThemes: Record<Exclude<MakeThemeType, 'device'>, MakeTheme> = {
  default: makeThemeDefault,
  light: makeThemeLight,
  dark: makeThemeDark,
  grayscale: makeThemeGrayscale,
};

// Back-compat alias (existing imports). Prefer `useMakeTheme()` moving forward.
export const makeThemeCurrent: MakeTheme = makeThemes.default;
