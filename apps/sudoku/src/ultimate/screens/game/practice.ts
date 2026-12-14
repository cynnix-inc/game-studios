import type { PlayVariant } from './variantRules';

export type Exercise = {
  variant: PlayVariant;
  title: string;
  question: string;
  box: number[];
  choices: number[];
  answer: number;
  why: string;
  clue: string;
};

// The middle square is always the target. The examples are independent of the player's puzzle.
export const exercises: readonly Exercise[] = [
  {
    variant: 'classic', title: 'Find the missing digit',
    question: 'A box needs each digit from 1 to 9 once. What goes in the centre?',
    box: [8, 1, 6, 3, 0, 7, 4, 9, 2], choices: [3, 5, 9], answer: 5,
    clue: 'Count up from 1 and stop at the first digit you can’t find.',
    why: 'Only 5 was missing. Filling the last space in a box, row or column is called a full house.',
  },
  {
    variant: 'even-odd', title: 'Read the circles',
    question: 'Circled squares take even digits. Which missing digit belongs in the centre?',
    box: [5, 7, 3, 9, 0, 2, 8, 6, 0], choices: [1, 4, 6], answer: 4,
    clue: 'Look for an even digit that isn’t already in the box.',
    why: 'The box needs 1 and 4. Only 4 is even, so 1 goes in the other space.',
  },
  {
    variant: 'killer', title: 'Finish a cage',
    question: 'The two outlined squares must add up to 10. What goes beside the 3?',
    box: [9, 0, 2, 3, 0, 8, 0, 6, 1], choices: [4, 5, 7], answer: 7,
    clue: 'Subtract the digit already in the cage from the total in the corner.',
    why: '10 minus 3 leaves 7. You can finish any cage this way when it has one empty square.',
  },
];

export function practiceOrder(variant: PlayVariant): Exercise[] {
  const start = Math.max(0, exercises.findIndex((entry) => entry.variant === variant));
  return [...exercises.slice(start), ...exercises.slice(0, start)];
}

export function practiceFeedback(step: Exercise, choice: number): string {
  if (choice === step.answer) return step.why;
  if (step.box.includes(choice)) return `${choice} is already in the box. Try another digit.`;
  if (step.variant === 'killer') return `3 + ${choice} makes ${3 + choice}. The cage needs 10.`;
  return step.clue;
}
