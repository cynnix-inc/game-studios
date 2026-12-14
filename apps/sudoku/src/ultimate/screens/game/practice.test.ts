import { exercises, practiceFeedback, practiceOrder } from './practice';

describe('untimed practice', () => {
  it.each(['classic', 'sudoku-x', 'windoku', 'killer', 'even-odd'] as const)('offers every lesson once from %s', (variant) => {
    const order = practiceOrder(variant);
    expect(order[0]?.variant).toBe(variant === 'killer' || variant === 'even-odd' ? variant : 'classic');
    expect(order).toHaveLength(exercises.length);
    expect(new Set(order)).toEqual(new Set(exercises));
  });

  it.each(exercises)('$title has exactly one possible answer from the constraints shown', (step) => {
    expect(step.box).toHaveLength(9);
    expect(step.box[4]).toBe(0);
    const given = step.box.filter(Boolean);
    expect(new Set(given).size).toBe(given.length);
    const possible = [1,2,3,4,5,6,7,8,9].filter((digit) => {
      if (given.includes(digit)) return false;
      if (step.variant === 'killer') return digit + step.box[3]! === 10;
      if (step.variant === 'even-odd') return digit % 2 === 0;
      return true;
    });
    expect(possible).toEqual([step.answer]);
    expect(step.choices).toContain(step.answer);
    for (const choice of step.choices) {
      expect(practiceFeedback(step, choice) === step.why).toBe(choice === step.answer);
    }
  });
});
