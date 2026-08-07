export type UltimateVariant =
  | 'classic'
  | 'sudoku-x'
  | 'killer'
  | 'thermo'
  | 'arrow'
  | 'even-odd'
  | 'kropki'
  | 'renban'
  | 'palindrome'
  | 'windoku'
  | 'jigsaw';

export type VariantDefinition = {
  id: UltimateVariant;
  name: string;
  icon: string;
  description: string;
  shortDescription: string;
  popularityRank: number; // Lower = more popular (1 = most popular)
  comingSoon: boolean;
  /**
   * Sub-types the ENGINE can actually generate and enforce.
   *
   * Only list an option that exists. This field previously advertised five classic grid sizes and
   * three Sudoku X diagonal layouts; the engine implements exactly one of each. A chooser built
   * from that list would have offered options that silently played as something else, which is the
   * one thing a puzzle game must never do.
   */
  subVariants?: {
    type: 'grid-size';
    options: readonly string[];
    default: string;
    label: string;
  };
};

// Ported from Make `types/variant.ts`. UI-only metadata; `comingSoon: false` is a promise that the
// engine can generate the variant, enforce its rules and detect its win state.
export const VARIANT_DEFINITIONS: Record<UltimateVariant, VariantDefinition> = {
  classic: {
    id: 'classic',
    name: 'Classic Sudoku',
    icon: '🔢',
    description: 'Every row, column and 3×3 box holds 1–9 exactly once. The timeless original.',
    shortDescription: 'The timeless original',
    popularityRank: 1,
    comingSoon: false,
    // 9x9 is the only size the engine generates, solves and rates.
    subVariants: {
      type: 'grid-size',
      options: ['9x9'],
      default: '9x9',
      label: 'Grid Size',
    },
  },
  'sudoku-x': {
    id: 'sudoku-x',
    name: 'Sudoku X',
    icon: '⚡',
    description:
      'Normal Sudoku rules, plus both main diagonals must each hold 1–9 exactly once. Two extra units to work with.',
    shortDescription: 'Both diagonals count too',
    popularityRank: 2,
    comingSoon: false,
    // No sub-variants: the engine implements the standard both-diagonals rule and nothing else.
    // (Single-diagonal and diagonal-windoku were advertised here but were never built.)
  },
  killer: {
    id: 'killer',
    name: 'Killer Sudoku',
    icon: '🗡️',
    description:
      'Normal Sudoku rules, plus dotted cages that must add up to their corner number, with no digit repeated inside a cage. No starting numbers at all.',
    shortDescription: 'Cages that add up',
    popularityRank: 2,
    comingSoon: false,
  },
  thermo: {
    id: 'thermo',
    name: 'Thermo Sudoku',
    icon: '🌡️',
    description: 'Thermometer shapes must strictly increase from bulb to tip. Super visual and intuitive.',
    shortDescription: 'Temperatures rise visually',
    popularityRank: 4,
    comingSoon: true,
  },
  arrow: {
    id: 'arrow',
    name: 'Arrow Sudoku',
    icon: '🏹',
    description: 'Digits on the arrow sum to the digit in the circle. Killer-style sums with a twist.',
    shortDescription: 'Arrows point to totals',
    popularityRank: 5,
    comingSoon: true,
  },
  'even-odd': {
    id: 'even-odd',
    name: 'Even/Odd Sudoku',
    icon: '⚖️',
    description:
      'Normal Sudoku rules, plus circled cells hold an even digit and every other cell holds an odd one. Every square is narrowed before you start.',
    shortDescription: 'Circles are even',
    popularityRank: 6,
    comingSoon: false,
  },
  kropki: {
    id: 'kropki',
    name: 'Kropki Sudoku',
    icon: '⚫⚪',
    description: 'Dots show relationships. White = consecutive, black = double/half. Number logic and chaining.',
    shortDescription: 'Dots create constraints',
    popularityRank: 7,
    comingSoon: true,
  },
  renban: {
    id: 'renban',
    name: 'Renban Sudoku',
    icon: '📏',
    description: 'Cells on a line must be consecutive digits in any order. Smooth, set-based reasoning.',
    shortDescription: 'Lines are consecutive',
    popularityRank: 8,
    comingSoon: true,
  },
  palindrome: {
    id: 'palindrome',
    name: 'Palindrome Sudoku',
    icon: '🔄',
    description: 'Digits on a line read the same forward and backward. Satisfying mirrored deductions.',
    shortDescription: 'Symmetry guides solutions',
    popularityRank: 9,
    comingSoon: true,
  },
  windoku: {
    id: 'windoku',
    name: 'Windoku',
    icon: '🪟',
    description: 'Four extra shaded 3x3 regions must contain 1–9. Denser classic Sudoku with more constraints.',
    shortDescription: 'Extra boxes, tighter logic',
    popularityRank: 10,
    comingSoon: false,
    // No sub-variants: the engine implements the standard four-window layout and nothing else.
  },
  jigsaw: {
    id: 'jigsaw',
    name: 'Jigsaw Sudoku',
    icon: '🧩',
    description: 'Boxes replaced by irregular regions, each containing 1–9. Breaks habits, forces flexible thinking.',
    shortDescription: 'Irregular shapes challenge',
    popularityRank: 11,
    comingSoon: true,
  },
};

export const VARIANTS: readonly UltimateVariant[] = Object.keys(VARIANT_DEFINITIONS) as UltimateVariant[];

export function getSortedVariants(usageStats?: Partial<Record<UltimateVariant, number>>): UltimateVariant[] {
  return [...VARIANTS].sort((a, b) => {
    const usageA = usageStats?.[a] ?? 0;
    const usageB = usageStats?.[b] ?? 0;
    if (usageA !== usageB) return usageB - usageA;
    return VARIANT_DEFINITIONS[a].popularityRank - VARIANT_DEFINITIONS[b].popularityRank;
  });
}



