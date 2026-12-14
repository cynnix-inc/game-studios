import {
  assertKillerPuzzleContract,
  DIFFICULTIES,
  generateKillerPuzzle,
  generateRatedFreePlay,
  rate,
  TIER_SIGNATURE_TECHNIQUES,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

type Request = { variant: 'classic' | 'killer'; difficulty: Difficulty; seed: string };

// One bounded job per message. The app owns the queue and can pause or stop
// the worker between jobs. A failed search never falls back to an easier board.
function generate(request: Request) {
  const { variant, difficulty, seed } = request;
  if (!DIFFICULTIES.includes(difficulty) || typeof seed !== 'string' || !seed) return null;

  if (variant === 'killer') {
    const { puzzle, solution, cages } = generateKillerPuzzle(difficulty, { seed, maxAttempts: 8 });
    // Recheck the cage layout and prove uniqueness with all given digits removed.
    assertKillerPuzzleContract(solution, cages, puzzle);
    return { puzzle, solution, cages, group: 'killer' };
  }
  if (variant !== 'classic') return null;

  const generated = generateRatedFreePlay(difficulty, { seedString: seed, maxAttempts: 128 });
  if (!generated.tierGateSatisfied) return null;
  const { puzzle, solution } = generated;
  // Re-rate without a tier cap and independently count solutions.
  const rating = rate(puzzle);
  if (!rating.ok || rating.tier !== difficulty || !rating.highestTechnique) return null;
  if (!rating.techniquesUsed.some((id) => TIER_SIGNATURE_TECHNIQUES[difficulty].has(id)))
    return null;
  if (!rating.grid.every((digit, i) => digit === solution[i])) return null;

  // Count every chain-dependent puzzle, including boards with a later rectangle.
  const group = rating.techniquesUsed.includes('AIC') ? 'AIC' : rating.highestTechnique;
  return { puzzle, solution, group };
}

self.addEventListener('message', (event: MessageEvent<Request>) => {
  let result = null;
  try {
    result = generate(event.data);
  } catch {
    // Killer can exhaust its layout budget. The next request uses a fresh seed.
  }
  self.postMessage(result);
});
