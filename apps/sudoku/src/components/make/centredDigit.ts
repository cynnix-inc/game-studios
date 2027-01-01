import { Platform } from 'react-native';

/**
 * Text style that centres a digit on the digit itself, not on its line of text. Spread it into the
 * style of any digit that sits alone in a square or on a key.
 *
 * A line keeps room under the baseline for letter tails, which digits never use, so a centred line
 * leaves the digit sitting low: measured at 0.5px for a pencil note on a phone and 2.6px for a big
 * number on a computer (Neil spotted it once the note had a square drawn around it, 31 Dec 2026).
 * `text-box` trims the line to the top of a capital and the baseline, which is exactly where digits
 * start and stop. A browser too old to know it simply ignores it. Web only: native text has no
 * equivalent.
 */
export const centredDigit = (Platform.OS === 'web' ? { textBox: 'trim-both cap alphabetic' } : null) as object | null;
