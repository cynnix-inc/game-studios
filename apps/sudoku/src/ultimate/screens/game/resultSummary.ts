type ResultFacts = {
  isComplete: boolean;
  mistakes: number;
  hintsUsedCount: number;
  zenModeEnabled: boolean;
  timeLabel: string;
};

function countLabel(count: number, noun: string) {
  return `${count === 0 ? 'No' : count} ${noun}${count === 1 ? '' : 's'}.`;
}

/** Use the same criteria as the Flawless and No Help Needed achievements, even on repeat solves. */
export function resultSummary({ isComplete, mistakes, hintsUsedCount, zenModeEnabled, timeLabel }: ResultFacts) {
  let headline = 'Game Over';
  if (isComplete) {
    if (mistakes === 0) headline = 'Flawless!';
    else if (hintsUsedCount === 0) headline = 'No Help Needed!';
    else headline = 'Puzzle Complete!';
  }
  return {
    headline,
    mistakes: countLabel(mistakes, 'mistake'),
    hints: countLabel(hintsUsedCount, 'hint'),
    time: zenModeEnabled ? null : timeLabel.replace(/^0(?=\d:)/, ''),
  };
}
