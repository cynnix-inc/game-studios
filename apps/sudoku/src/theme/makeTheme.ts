export type MakeTheme = {
  backgroundGradient: [string, string, string];
  particles: {
    primary: string;
    secondary: string;
    tertiary: string;
  };
  card: {
    background: string;
    border: string;
    hoverBackground: string;
  };
  input: {
    background: string;
    border: string;
    text: string;
    placeholder: string;
  };
  text: {
    primary: string;
    secondary: string;
    muted: string;
  };
  button: {
    primaryGradient: [string, string];
    primaryGradientHover: [string, string];
    secondaryBackground: string;
    secondaryBackgroundHover: string;
    border: string;
    textOnPrimary: string;
    textOnSecondary: string;
  };
  accent: string;
  /** Warm accent reserved for hearts/streak/celebration affordances only. */
  accentWarm: string;
  /** Destructive action styling (e.g. Exit / delete affordances). */
  destructive: {
    background: string;
    border: string;
    text: string;
  };
  /** Inline error feedback outside the board (banners, form validation). */
  feedback: {
    errorText: string;
    errorBackground: string;
    errorBorder: string;
  };
  /** Game board tokens (grid frame, cells, digits, selection/error states, keypad digits). */
  board: {
    frame: string;
    minorLine: string;
    boxSeparator: string;
    cell: string;
    digitGiven: string;
    digitUser: string;
    digitHint: string;
    note: string;
    selectedCell: string;
    selectionRing: string;
    peerCell: string;
    sameDigitCell: string;
    errorCell: string;
    errorDigit: string;
    conflictPeerCell: string;
    keypadDigit: string;
  };
};

export type MakeThemeType = 'default' | 'light' | 'dark' | 'grayscale' | 'device';

/**
 * "Midnight Focus" theme: dark blue-black ground with a single teal interactive accent.
 *
 * Replaces the original Figma Make purple glassmorphism port for the default theme.
 * The page must read as a solid, calm ground (near-identical gradient stops; particles off).
 */
const makeThemeDefault: MakeTheme = {
  // Solid, calm ground (stops are near-identical on purpose — reads as solid #10161A).
  backgroundGradient: ['#10161A', '#0E1B20', '#10161A'],

  // Particles visually off (fully transparent).
  particles: {
    primary: 'rgba(0, 0, 0, 0)',
    secondary: 'rgba(0, 0, 0, 0)',
    tertiary: 'rgba(0, 0, 0, 0)',
  },

  card: {
    background: '#1A2328',
    border: '#26333A',
    hoverBackground: '#1F2A30',
  },

  input: {
    background: '#141B20',
    border: '#26333A',
    text: '#F2F5F5',
    placeholder: '#7C8B90',
  },

  text: {
    primary: '#F2F5F5',
    secondary: '#B9C7CB',
    muted: '#7C8B90',
  },

  button: {
    // Primary button is SOLID teal (both stops identical).
    primaryGradient: ['#2FC4D6', '#2FC4D6'],
    primaryGradientHover: ['#4AD1E1', '#4AD1E1'],
    secondaryBackground: '#1A2328',
    secondaryBackgroundHover: '#1F2A30',
    border: '#26333A',
    textOnPrimary: '#0C1417',
    textOnSecondary: '#CFE7EA',
  },

  // The ONE interactive color.
  accent: '#2FC4D6',
  // Reserved for hearts/streak/celebration accents only.
  accentWarm: '#FFB347',
  // Flat red destructive surface (same family as board.errorCell/errorDigit).
  destructive: {
    background: '#3A1E1D',
    border: '#5C2E2B',
    text: '#FF8B80',
  },
  feedback: {
    errorText: '#FF8B80',
    errorBackground: 'rgba(255, 139, 128, 0.10)',
    errorBorder: 'rgba(255, 139, 128, 0.28)',
  },
  board: {
    frame: '#0A0E11',
    // Owner call 2026-08-10: cell lines were 1.30:1 — not drawn, in practice. This is the "subtle"
    // weight (2.0:1): visible, still clearly subordinate to the box separators.
    minorLine: '#425157',
    // 3.06:1. An earlier pass took these to 4.6:1 and the owner judged them too heavy against the
    // digits, so they sit just over the 3:1 floor for graphics — still ~1.5x the cell lines, which
    // is what keeps the nine boxes reading as groups.
    boxSeparator: '#566E76',
    cell: '#172025',
    digitGiven: '#F2F5F5',
    digitUser: '#2FC4D6',
    digitHint: '#9AE1EA',
    note: '#8FA0A6',
    selectedCell: '#0E3A42',
    selectionRing: '#2FC4D6',
    peerCell: '#1D2B32',
    sameDigitCell: '#143036',
    errorCell: '#3A1E1D',
    errorDigit: '#FF8B80',
    conflictPeerCell: '#33262A',
    keypadDigit: '#E8F5F7',
  },
};

const makeThemeLight: MakeTheme = {
  // bg-gradient-to-br from-slate-50 via-blue-50 to-purple-50
  backgroundGradient: ['#f8fafc', '#eff6ff', '#faf5ff'],
  particles: {
    primary: 'rgba(196, 181, 253, 0.30)', // purple-300/30
    secondary: 'rgba(147, 197, 253, 0.30)', // blue-300/30
    tertiary: 'rgba(249, 168, 212, 0.30)', // pink-300/30
  },
  card: {
    background: 'rgba(255, 255, 255, 0.80)',
    border: '#e2e8f0',
    // hover:bg-white/90
    hoverBackground: 'rgba(255, 255, 255, 0.90)',
  },
  input: {
    background: 'rgba(255, 255, 255, 0.60)',
    border: '#e2e8f0',
    text: '#0f172a',
    placeholder: '#64748b',
  },
  text: {
    primary: '#0f172a',
    secondary: '#334155',
    muted: '#64748b',
  },
  button: {
    primaryGradient: ['#9333ea', '#db2777'], // purple-600 -> pink-600
    // hover:from-purple-700 hover:to-pink-700
    primaryGradientHover: ['#7e22ce', '#be185d'],
    secondaryBackground: '#e2e8f0',
    // hover:bg-slate-300
    secondaryBackgroundHover: '#cbd5e1',
    border: '#cbd5e1',
    textOnPrimary: '#ffffff',
    textOnSecondary: '#0f172a',
  },
  accent: '#9333ea',
  accentWarm: '#d97706',
  destructive: {
    background: '#fee2e2',
    border: '#fca5a5',
    text: '#b91c1c',
  },
  feedback: {
    errorText: '#dc2626',
    errorBackground: 'rgba(220, 38, 38, 0.08)',
    errorBorder: 'rgba(220, 38, 38, 0.25)',
  },
  // Board tokens derived from this variant's existing palette (not part of Midnight Focus).
  board: {
    frame: '#cbd5e1',
    // Owner call 2026-08-10: the "moderate" weight (2.5:1), up from 1.42:1. Light mode carries a
    // step more than the dark themes because a pale line on white disappears faster than a pale
    // line on near-black does.
    minorLine: '#8CA2BD',
    // Unchanged: already 4.55:1, and the owner's "too heavy" note was about the dark themes.
    boxSeparator: '#64748b',
    cell: '#ffffff',
    digitGiven: '#0f172a',
    /**
     * purple-600, the accent. A pass on 2026-08-10 deepened this to purple-800 to buy contrast
     * headroom on the strengthened highlights; the owner reverted it the same day, and was right —
     * a typed digit's FIRST job is to say "you put me here, the puzzle didn't". Measured against
     * the near-black `digitGiven` it sits 3.32:1 away at purple-600 but only 2.05:1 at purple-800,
     * so deepening it bought contrast against the board by spending the distinction from the
     * givens, which is the more valuable of the two.
     *
     * The cost is real and it lives below, not here: on `sameDigitCell` this reads 3.95:1, short of
     * the 4.5:1 a ~15px digit wants (it clears the 3:1 that applies once Digit Size is turned up).
     * That is a HUE collision, not a lightness problem — the same-digit highlight is the one purple
     * ground under a purple digit, while the slate row/column highlight leaves it clear. The fix is
     * to move that ground off the accent's hue, not to darken the digit again.
     */
    digitUser: '#9333ea',
    digitHint: '#0e7490',
    note: '#64748b',
    selectedCell: '#f3e8ff',
    selectionRing: '#9333ea',
    // slate-200, up from slate-100, which was a 9.2% brightness step against the cell — 7x weaker
    // than the dark theme's row/column highlight, i.e. barely there. slate-200 is 19.8%, and the
    // Highlight setting now scales it to 37% at Max (see highlightStrength.ts).
    //
    // Deliberately SLATE, not the accent's purple: this is the ground a typed digit most often sits
    // on, and a purple ground under a purple digit is what makes `sameDigitCell` the weak spot
    // documented on `digitUser` above.
    peerCell: '#e2e8f0',
    /**
     * Warm and pale, where this used to be a saturated lavender (`#e9d5ff`).
     *
     * TWO separate reasons, and it is worth keeping them apart because an earlier note in this file
     * conflated them. The measured failure was pure LUMINANCE: `digitUser` is a mid-luminance
     * accent (5.38:1 on white), so it needs a ground at luminance >= 0.828 to clear 4.5:1, and the
     * old lavender sat at 0.721 — a typed digit read 3.95:1 on it, and 2.83:1 once the Highlight
     * setting was turned up. Contrast is luminance-only, so re-hueing at the same lightness would
     * have changed exactly nothing; lightening is what fixes it.
     *
     * The HUE change is a separate, perceptual point: `selectedCell` is the light-purple ground, so
     * a paler purple here would have collided with it. Warm keeps the three board states legible as
     * a set — cool slate for "shares a house", warm for "same digit", purple for "you are here" —
     * and pairs the strongest cue (hue) with the weakest step.
     *
     * The cost is honest: this tint drops from a 27.9% brightness step to 15.2%, so the same-digit
     * hint is quieter than it was. That is the right way round — being able to READ the digit beats
     * a louder tint behind it — but it is a real trade, not a free win.
     */
    sameDigitCell: '#FDEADA',
    errorCell: '#fecaca',
    errorDigit: '#991b1b',
    conflictPeerCell: '#fee2e2',
    keypadDigit: '#0f172a',
  },
};

const makeThemeDark: MakeTheme = {
  // bg-gradient-to-br from-zinc-950 via-slate-950 to-zinc-950
  backgroundGradient: ['#09090b', '#020617', '#09090b'],
  particles: {
    primary: 'rgba(51, 65, 85, 0.20)', // slate-700/20
    secondary: 'rgba(63, 63, 70, 0.20)', // zinc-700/20
    tertiary: 'rgba(55, 65, 81, 0.20)', // gray-700/20
  },
  card: {
    background: 'rgba(255, 255, 255, 0.05)',
    border: 'rgba(255, 255, 255, 0.10)',
    // hover:bg-white/10
    hoverBackground: 'rgba(255, 255, 255, 0.10)',
  },
  input: {
    background: 'rgba(255, 255, 255, 0.05)',
    border: 'rgba(255, 255, 255, 0.10)',
    text: '#ffffff',
    placeholder: '#94a3b8',
  },
  text: {
    primary: '#ffffff',
    secondary: '#cbd5e1',
    muted: '#94a3b8',
  },
  button: {
    primaryGradient: ['#ffffff', '#ffffff'],
    // hover:bg-slate-100 (solid)
    primaryGradientHover: ['#f1f5f9', '#f1f5f9'],
    secondaryBackground: 'rgba(255, 255, 255, 0.10)',
    // hover:bg-white/20
    secondaryBackgroundHover: 'rgba(255, 255, 255, 0.20)',
    border: 'rgba(255, 255, 255, 0.10)',
    textOnPrimary: '#020617',
    textOnSecondary: '#ffffff',
  },
  accent: '#cbd5e1',
  accentWarm: '#FFB347',
  destructive: {
    background: 'rgba(239, 68, 68, 0.15)',
    border: 'rgba(239, 68, 68, 0.45)',
    text: '#f87171',
  },
  feedback: {
    errorText: '#f87171',
    errorBackground: 'rgba(248, 113, 113, 0.10)',
    errorBorder: 'rgba(248, 113, 113, 0.25)',
  },
  // Board tokens derived from this variant's existing palette (not part of Midnight Focus).
  board: {
    frame: '#09090b',
    // Was 1.19:1 — the worst of the four themes, and the likeliest source of "I can't see the
    // board in dark mode". Subtle weight, 2.0:1.
    minorLine: '#4A4A4F',
    // 3.08:1, down from a 4.6:1 first pass the owner judged too heavy.
    boxSeparator: '#656570',
    cell: '#18181b',
    /**
     * The two kinds of digit are told apart by DIMMING THE GIVENS, not by weakening what the player
     * typed (owner call 2026-08-10, after two rejected attempts that did the opposite — a darker
     * accent, then a lighter font weight; both bought separation by spending legibility on exactly
     * the digits a struggling player most needs to read).
     *
     * Both were near-white and only 1.48:1 apart, which is why "which ones did I enter?" was hard.
     * Now the puzzle's own numbers sit back at 2.28:1 below the player's, and the player's are the
     * brightest thing on the board.
     *
     * `#ABABB4` is as dim as this can go: a given can be SELECTED, and `selectedCell` is the
     * lightest ground on the board, so anything dimmer drops under 4.5:1 there (the mockup's
     * `#a1a1aa` measured 4.04:1 on it). Grayscale cannot use this trick at all — see its board.
     */
    digitGiven: '#ABABB4',
    digitUser: '#ffffff',
    digitHint: '#a5f3fc',
    note: '#71717a',
    selectedCell: '#334155',
    selectionRing: '#cbd5e1',
    peerCell: '#1e1e21',
    sameDigitCell: '#2a2a2e',
    errorCell: '#3f1d1d',
    errorDigit: '#f87171',
    conflictPeerCell: '#2c2022',
    keypadDigit: '#e4e4e7',
  },
};

const makeThemeGrayscale: MakeTheme = {
  // bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900
  backgroundGradient: ['#111827', '#1f2937', '#111827'],
  particles: {
    primary: 'rgba(75, 85, 99, 0.20)', // gray-600/20
    secondary: 'rgba(107, 114, 128, 0.20)', // gray-500/20
    tertiary: 'rgba(55, 65, 81, 0.20)', // gray-700/20
  },
  card: {
    background: 'rgba(255, 255, 255, 0.10)',
    border: 'rgba(255, 255, 255, 0.20)',
    // hover:bg-white/15
    hoverBackground: 'rgba(255, 255, 255, 0.15)',
  },
  input: {
    background: 'rgba(255, 255, 255, 0.10)',
    border: 'rgba(255, 255, 255, 0.20)',
    text: '#ffffff',
    placeholder: '#9ca3af',
  },
  text: {
    primary: '#ffffff',
    secondary: '#d1d5db',
    muted: '#9ca3af',
  },
  button: {
    primaryGradient: ['#ffffff', '#ffffff'],
    // hover:bg-gray-200 (solid)
    primaryGradientHover: ['#e5e7eb', '#e5e7eb'],
    secondaryBackground: 'rgba(255, 255, 255, 0.10)',
    // hover:bg-white/20
    secondaryBackgroundHover: 'rgba(255, 255, 255, 0.20)',
    border: 'rgba(255, 255, 255, 0.20)',
    textOnPrimary: '#111827',
    textOnSecondary: '#ffffff',
  },
  accent: '#d1d5db',
  // Grayscale stays colorless: warm accent maps to a neutral gray.
  accentWarm: '#d1d5db',
  // Destructive keeps a muted red even in grayscale (matches this variant's errorDigit).
  destructive: {
    background: '#3b2626',
    border: '#5d3a3a',
    text: '#fca5a5',
  },
  feedback: {
    errorText: '#fca5a5',
    errorBackground: 'rgba(252, 165, 165, 0.10)',
    errorBorder: 'rgba(252, 165, 165, 0.28)',
  },
  // Board tokens derived from this variant's existing palette (not part of Midnight Focus).
  board: {
    frame: '#030712',
    // Subtle weight, 2.0:1, up from 1.42:1.
    minorLine: '#49576C',
    // Unchanged: already 3.04:1, which is exactly where the other themes were brought down to.
    boxSeparator: '#6b7280',
    cell: '#1f2937',
    /**
     * Same intent as the dark theme — the player's digits are the brightest thing on the board, the
     * puzzle's sit back — but grayscale CANNOT buy much separation this way, and the honest number
     * is that it gains none. Its grounds run light (the same-digit highlight reaches `#535F75` at
     * Max), so every digit has to stay above ~0.68 luminance to clear 4.5:1, which pins both kinds
     * into the top third of the range: ~1.43:1 apart is the ceiling, and today already sits at 1.41.
     *
     * What this pair does fix is a real defect and a backwards hierarchy. The old `#d1d5db` typed
     * digit measured 4.37:1 on that Max same-digit ground — under the bar — and it was DIMMER than
     * the givens, so the puzzle's numbers shouted over the player's. Now it is the reverse and both
     * clear 4.5:1 everywhere.
     *
     * Genuinely widening the gap here needs weight, not colour, and weight is not yet a per-theme
     * token — changing it would move light and Midnight Focus too, which the owner ruled out.
     */
    digitGiven: '#D9D9DE',
    digitUser: '#ffffff',
    digitHint: '#e5e7eb',
    note: '#9ca3af',
    selectedCell: '#4b5563',
    selectionRing: '#d1d5db',
    peerCell: '#2a3442',
    sameDigitCell: '#394456',
    errorCell: '#3b2626',
    errorDigit: '#fca5a5',
    conflictPeerCell: '#2e2626',
    keypadDigit: '#e5e7eb',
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


