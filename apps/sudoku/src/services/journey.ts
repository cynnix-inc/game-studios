/** Focused deductions. Each check uses fresh digits, independent of the player's live board. */
export const CHAPTERS = [
  { badge: 'journey_singles', title: 'Only Choice', skills: ['missing', 'naked', 'hidden'] },
  { badge: 'journey_locked', title: 'Locked In', skills: ['pointing', 'claiming'] },
  { badge: 'journey_pairs', title: 'Pair Finder', skills: ['pair'] },
  { badge: 'journey_regions', title: 'Beyond the Box', skills: ['diagonal', 'window'] },
  { badge: 'journey_parity', title: 'Odd or Even', skills: ['parity'] },
  { badge: 'journey_cages', title: 'Cage Solver', skills: ['cage'] },
] as const;
export type Skill = typeof CHAPTERS[number]['skills'][number];
export const SKILLS: Record<Skill, { name: string; lesson: string }> = {
  missing: { name: 'The last digit', lesson: 'Every box, row and column needs each digit from 1 to 9 once. Count through them to spot the gap.' },
  naked: { name: 'Naked single', lesson: 'A small digit is a possible choice, called a candidate. If a cell has only one candidate left, it must go there.' },
  hidden: { name: 'Hidden single', lesson: 'Look for a digit that appears in the notes of just one cell in the box. It belongs there, even if the cell has other notes.' },
  pointing: { name: 'Pointing', lesson: 'If a digit can only go in one row of a box, that row must get the digit inside the box. Remove it from the rest of the row.' },
  claiming: { name: 'Claiming', lesson: 'If a row can only fit a digit inside one box, that box gets the digit in this row. Remove it from the rest of the box.' },
  pair: { name: 'Naked pair', lesson: 'Two cells in a box with exactly the same two candidates need both digits between them. Neither digit can go elsewhere in that box.' },
  diagonal: { name: 'Sudoku X', lesson: 'In Sudoku X both long diagonals also need each digit from 1 to 9 exactly once.' },
  window: { name: 'Windoku', lesson: 'Each shaded window is an extra group of nine squares. Like a regular box, it needs each digit exactly once.' },
  parity: { name: 'Even/Odd', lesson: 'Circles take even digits. Every uncircled cell takes an odd digit. Check the missing digits against the marking.' },
  cage: { name: 'Killer cages', lesson: 'The digits in a cage add up to its total, with no repeated digits. Subtract the digits you know to find the last one.' },
};

export type Passes = Partial<Record<Skill, number>>;
export function chapterPassed(skills: readonly Skill[], passes: Passes) {
  return skills.every(skill => passes[skill] != null);
}

export type Example = {
  skill: Skill;
  question: string;
  hint: string;
  why: string;
  answer: number;
  options: number[];
  cells: (number | number[] | null)[];
  columns: number;
  target: number;
  total?: number;
};

function shuffle(values: number[], random: () => number) {
  const copy = values.slice();
  for (let i = copy.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export function freshExample(skill: Skill, lastAnswer?: number, random = Math.random): Example {
  const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], random);
  // Avoid giving the same answer twice in succession, even after using a hint.
  if (digits[0] === lastAnswer) digits.push(digits.shift()!);
  const a = digits[0]!;
  const b = digits[1]!;
  const c = digits[2]!;
  const d = digits[3]!;
  const e = digits[4]!;
  const notes = (...values: number[]) => values.sort((l, r) => l - r);
  const base = { skill, answer: a, options: notes(a, b, c), columns: 3, target: 4 };
  const missing = digits.slice(1) as Example['cells'];
  missing.splice(4, 0, null);
  switch (skill) {
    case 'missing':
      return { ...base, cells: missing, question: 'Which digit is missing from this box?',
        hint: 'Start at 1. Which number is missing as you count to 9?', why: `Only ${a} is missing from the box.` };
    case 'naked':
      return { ...base, cells: [d, e, digits[5]!, digits[6]!, [a], notes(b, c), digits[7]!, notes(b, c), digits[8]!],
        question: 'Small digits show all candidates. What belongs in the marked cell?',
        hint: 'Count the small digits left in the marked cell.', why: `Only ${a} is still possible there.` };
    case 'hidden':
      return { ...base, cells: [d, e, digits[5]!, digits[6]!, notes(a, b, c), notes(b, c), digits[7]!, notes(b, c), digits[8]!],
        question: 'Which digit can only go in the marked cell of this box?',
        hint: 'Compare the three sets of small digits. Look for the one that appears only once.',
        why: `Only the marked cell offers ${a}. The other two cells have just ${b} and ${c}.` };
    case 'pointing':
      return { ...base, columns: 4, target: 3,
        cells: [notes(a, d), notes(a, e), digits[5]!, notes(a, b, c),
          notes(d, b), digits[6]!, notes(b, e), null, digits[7]!, notes(b, c), digits[8]!, null],
        question: 'The left box shows all its notes. Which candidate can you remove from the marked cell on its right?',
        hint: 'Which digit is confined to the top row inside the box?',
        why: `The box needs ${a} in its top row. Remove ${a} from that row outside the box.` };
    case 'claiming':
      return { ...base, cells: [notes(a, d), notes(a, e), digits[5]!, notes(b, e), notes(a, b, c),
        digits[6]!, notes(b, c, d), digits[7]!, digits[8]!],
        question: `The rest of the top row holds ${[b, c, digits[6], digits[7], digits[8]].join(', ')} and a cell with notes ${d} and ${e}. Which centre note can you remove?`,
        hint: 'Which centre candidate must occur inside this box in the top row?',
        why: `The top row still needs ${a}, and can only fit it in this box. Remove ${a} from the centre.` };
    case 'pair':
      return { ...base, cells: [notes(a, d), digits[5]!, notes(a, d), notes(b, e), notes(a, b, c), digits[6]!, notes(b, c), digits[7]!, digits[8]!],
        question: 'Which centre note can you remove using the pair?',
        hint: 'Look for two cells with exactly the same two notes.',
        why: `The top corners need ${a} and ${d} between them. Remove ${a} from the centre.` };
    case 'diagonal':
    case 'window': {
      const diagonal = skill === 'diagonal';
      const group = diagonal ? 'diagonal' : 'shaded window';
      const cells: Example['cells'] = Array(81).fill(null);
      const indices = diagonal ? [0, 10, 20, 30, 40, 50, 60, 70, 80] : [10, 11, 12, 19, 20, 21, 28, 29, 30];
      indices.forEach((idx, i) => { cells[idx] = missing[i]!; });
      return { ...base, columns: 9, target: indices[4]!, cells,
        question: `What completes this ${group}?`, hint: 'Check only the highlighted group of nine cells.',
        why: `Only ${a} is missing from the ${group}.` };
    }
    case 'parity': {
      const other = digits.find(digit => digit % 2 !== a % 2)!;
      missing[missing.indexOf(other)] = null;
      const parity = a % 2 === 0 ? 'even' : 'odd';
      return { ...base, options: notes(a, other, digits.find(digit => digit !== a && digit !== other)!), cells: missing,
        question: 'Circles are even. Which missing digit belongs in the centre?',
        hint: `The centre needs an ${parity} digit. Compare the two missing digits.`,
        why: `The box needs ${a} and ${other}. Only ${a} is ${parity}.` };
    }
    case 'cage':
      return { ...base, cells: [null, b], columns: 2, target: 0, total: a + b,
        question: `These two cells total ${a + b}. What goes beside ${b}?`,
        hint: 'Subtract the given digit from the cage total.', why: `${a + b} minus ${b} leaves ${a}. The two digits are different.` };
  }
}
