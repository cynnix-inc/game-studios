import {
  MISTAKE_DISPLAY_DEFAULT,
  MISTAKE_DISPLAY_VALUES,
  type HintMode,
  type MistakeDisplay,
} from '../../services/settingsModel';

/**
 * Settings screen (Gameplay section) — pure option models for the inline
 * choice controls. Kept out of JSX so the labels/order/default flags are
 * testable without rendering.
 */

export type HintModeOption = { value: HintMode; label: string };

/** Ordered as rendered, left to right. */
export const HINT_MODE_OPTIONS: readonly HintModeOption[] = [
  { value: 'direct', label: 'Direct' },
  { value: 'logic', label: 'Logic' },
  { value: 'assist', label: 'Assist' },
  { value: 'escalate', label: 'Escalate' },
];

/** One line per hint mode, shown under each choice (Settings and the pause menu). */
export const HINT_MODE_HELP: Record<HintMode, string> = {
  logic: 'Get a question about the next move. Tap Show why for the reasoning.',
  assist: 'See the possible digits for the selected square.',
  escalate: 'Start with a question, then see candidates, then reveal the answer.',
  direct: 'Fill the selected square with the answer.',
};

export type MistakeDisplayOption = {
  value: MistakeDisplay;
  label: string;
  /** One line of honest copy: describes exactly the shipped display behaviour. */
  description: string;
  isDefault: boolean;
};

/**
 * Owner-approved copy (sudoku.coach-style three-way control). Display-only:
 * mistake counting, lives, scoring and telemetry are identical in every mode,
 * so the descriptions deliberately talk about marking, not consequences.
 */
const MISTAKE_DISPLAY_COPY: Record<MistakeDisplay, { label: string; description: string }> = {
  finished: {
    label: 'Only when finished',
    description: 'No checking while you play.',
  },
  collision: {
    label: 'Show conflicts',
    description: 'Duplicates you could spot yourself are marked.',
  },
  full: {
    label: 'Show wrong entries',
    description: "Anything that doesn't match the solution stays marked.",
  },
};

/**
 * Built from MISTAKE_DISPLAY_VALUES so the rendered order and exhaustiveness
 * always match the settings model; the Record above makes a missing copy entry
 * a compile error.
 */
export const MISTAKE_DISPLAY_OPTIONS: readonly MistakeDisplayOption[] = MISTAKE_DISPLAY_VALUES.map((value) => ({
  value,
  label: MISTAKE_DISPLAY_COPY[value].label,
  description: MISTAKE_DISPLAY_COPY[value].description,
  isDefault: value === MISTAKE_DISPLAY_DEFAULT,
}));
