import { DIFFICULTIES, type Difficulty } from '../difficulty';

/**
 * Canonical technique IDs from `docs/ultimate_sudoku_difficulty_contract_v1_0.md`
 * section 3, ordered from cheapest to most expensive so that array index is a
 * usable "how hard is this" rank and is monotonic in tier.
 *
 * That doc now carries a v1.1 amendment (at the top of the file; the filename is
 * unchanged so existing references keep resolving). The December 2026 addition
 * to the amendment defines the Classic ALS-XZ signature.
 *
 * This is a SEPARATE type from the legacy `TechniqueId` in `subset.ts` on
 * purpose: `subset.ts` is on the frozen daily-generation path and widening its
 * union would ripple into every consumer that switches on it.
 */
export const RATING_TECHNIQUE_IDS = [
  // Novice
  'FULL_HOUSE',
  'NAKED_SINGLE',
  'HIDDEN_SINGLE',
  // Skilled
  'NAKED_PAIR',
  'HIDDEN_PAIR',
  'POINTING_PAIR_TRIPLE',
  'CLAIMING_BOX_LINE',
  // Advanced
  'NAKED_TRIPLE',
  'HIDDEN_TRIPLE',
  'SIMPLE_COLORING',
  // Expert
  'NAKED_QUAD',
  'HIDDEN_QUAD',
  'X_WING',
  'SWORDFISH',
  'MULTI_COLORING',
  // Fiendish
  'XY_WING',
  'XYZ_WING',
  'W_WING',
  'FORCING_CHAIN',
  // Ultimate
  'ALS_XZ',
  'AIC',
  'JELLYFISH',
  'UNIQUE_RECTANGLE',
  'BUG_PLUS_ONE',
  'NISHIO',
] as const;

export type RatingTechniqueId = (typeof RATING_TECHNIQUE_IDS)[number];

/**
 * The techniques this engine actually implements today.
 *
 * Listed here in `RATING_TECHNIQUE_IDS` (cost-rank) order, which is monotonic in
 * tier. Under contract v1.1 that is ALSO the order the solver attempts them in:
 * `rate.ts`'s PIPELINE is this list, and the ladder-ordering test asserts the two
 * agree. Under v1.0 they diverged, because section 7 put quads (Expert) ahead of
 * simple colouring (Advanced) and AIC (Ultimate) ahead of forcing chains
 * (Fiendish) — see the v1.1 amendment in the contract doc.
 *
 * Everything else in `RATING_TECHNIQUE_IDS` is defined for honest reporting and
 * tier mapping only — it is NOT implemented, and nothing in this package claims
 * otherwise. That is currently `MULTI_COLORING`, `JELLYFISH`, `BUG_PLUS_ONE`
 * and `NISHIO`.
 *
 * `NISHIO` is the deliberate omission worth naming. Contract 6.6 permits it at
 * Ultimate as a constrained, logged single-candidate assumption, and the caps
 * for it are defined below — but Ultimate's signature is already carried by
 * `ALS_XZ`, `AIC` and `UNIQUE_RECTANGLE`, all pure logic with no assumption
 * step at all. Adding an assumption technique that would only ever run after
 * all three had failed buys almost no extra certification and costs a large
 * amount of generation time, so it is not built. `backtracking_used` therefore
 * stays structurally false, not merely reported false.
 */
export const IMPLEMENTED_TECHNIQUE_IDS = [
  'FULL_HOUSE',
  'NAKED_SINGLE',
  'HIDDEN_SINGLE',
  'NAKED_PAIR',
  'HIDDEN_PAIR',
  'POINTING_PAIR_TRIPLE',
  'CLAIMING_BOX_LINE',
  'NAKED_TRIPLE',
  'HIDDEN_TRIPLE',
  'SIMPLE_COLORING',
  'NAKED_QUAD',
  'HIDDEN_QUAD',
  'X_WING',
  'SWORDFISH',
  'XY_WING',
  'XYZ_WING',
  'W_WING',
  'FORCING_CHAIN',
  'ALS_XZ',
  'AIC',
  'UNIQUE_RECTANGLE',
] as const satisfies readonly RatingTechniqueId[];

export type ImplementedTechniqueId = (typeof IMPLEMENTED_TECHNIQUE_IDS)[number];

/** Rank of a technique in the fixed priority order (lower = cheaper). */
export function techniqueRank(id: RatingTechniqueId): number {
  return RATING_TECHNIQUE_IDS.indexOf(id);
}

/** `tier_from_highest_technique` — the lowest tier that permits a technique (contract section 8). */
export const TIER_OF_TECHNIQUE: Readonly<Record<RatingTechniqueId, Difficulty>> = {
  FULL_HOUSE: 'novice',
  NAKED_SINGLE: 'novice',
  HIDDEN_SINGLE: 'novice',

  NAKED_PAIR: 'skilled',
  HIDDEN_PAIR: 'skilled',
  POINTING_PAIR_TRIPLE: 'skilled',
  CLAIMING_BOX_LINE: 'skilled',

  NAKED_TRIPLE: 'advanced',
  HIDDEN_TRIPLE: 'advanced',
  SIMPLE_COLORING: 'advanced',

  NAKED_QUAD: 'expert',
  HIDDEN_QUAD: 'expert',
  X_WING: 'expert',
  SWORDFISH: 'expert',
  MULTI_COLORING: 'expert',

  XY_WING: 'fiendish',
  XYZ_WING: 'fiendish',
  W_WING: 'fiendish',
  FORCING_CHAIN: 'fiendish',

  ALS_XZ: 'ultimate',
  AIC: 'ultimate',
  JELLYFISH: 'ultimate',
  UNIQUE_RECTANGLE: 'ultimate',
  BUG_PLUS_ONE: 'ultimate',
  NISHIO: 'ultimate',
};

/** Tier ordering, easiest first. */
export const TIER_ORDER: readonly Difficulty[] = DIFFICULTIES;

export function tierRank(tier: Difficulty): number {
  return TIER_ORDER.indexOf(tier);
}

/**
 * The hardest tier any implemented technique belongs to. Everything at or below
 * it can, in principle, be measured exactly; everything above it can only be
 * reported as a floor.
 */
export const HIGHEST_IMPLEMENTED_TIER: Difficulty = (IMPLEMENTED_TECHNIQUE_IDS as readonly RatingTechniqueId[])
  .map((id) => TIER_OF_TECHNIQUE[id])
  .reduce((a, b) => (tierRank(b) > tierRank(a) ? b : a), TIER_ORDER[0]!);

/**
 * The lowest tier a puzzle can be when the rating solver runs out of moves: it
 * needs something strictly harder than every implemented technique, so the tier
 * above `HIGHEST_IMPLEMENTED_TIER` is the honest floor. Derived, not hardcoded,
 * so that implementing another technique moves the floor automatically.
 */
export const STALL_TIER_FLOOR: Difficulty =
  TIER_ORDER[tierRank(HIGHEST_IMPLEMENTED_TIER) + 1] ?? TIER_ORDER[TIER_ORDER.length - 1]!;

/**
 * Contract 6.3: a `SIMPLE_COLORING` step may use at most 8 inference links.
 * Enforced in `rate.ts` — a colour chain longer than this is not used at all,
 * so no rated puzzle can ever violate acceptance check B3.
 */
export const SIMPLE_COLORING_MAX_CHAIN_LENGTH = 8;

/**
 * Contract 6.5: a `FORCING_CHAIN` step may use at most 16 inference links, at
 * most 2 nested binary branches, and (recommended) at most 40 explored nodes.
 *
 * `rate.ts` splits on ONE binary source only (a two-candidate cell, or a digit
 * with exactly two homes in a unit), so a forcing step always reports
 * `branch_depth: 1` and can never approach the depth cap. The link budget is
 * split evenly between the two arms, so the step total can never exceed 16.
 */
export const FORCING_CHAIN_MAX_CHAIN_LENGTH = 16;
export const FORCING_CHAIN_MAX_BRANCH_DEPTH = 2;
export const FORCING_CHAIN_MAX_BRANCH_NODES = 40;

/**
 * Contract 6.6: an `AIC` step may use at most 28 inference links. A longer
 * alternating chain is never built, so no rated puzzle can violate check B3.
 */
export const AIC_MAX_CHAIN_LENGTH = 28;

/**
 * Contract 6.6 caps for `NISHIO`. Defined so the numbers live in one place, but
 * NISHIO is deliberately NOT implemented — see the note on
 * `IMPLEMENTED_TECHNIQUE_IDS`.
 */
export const NISHIO_MAX_BRANCH_DEPTH = 3;
export const NISHIO_MAX_BRANCH_NODES = 120;

/**
 * Per-step caps for every implemented technique that reports chain or branch
 * metrics, so acceptance checks B3 and B4 can be asserted from one table rather
 * than from scattered literals. A technique missing from this table is a plain
 * pattern step: it must report `inference_links: 0` and `branch_depth: 0`.
 */
export const TECHNIQUE_STEP_CAPS: Readonly<
  Partial<Record<RatingTechniqueId, { maxChainLength: number; maxBranchDepth: number; maxBranchNodes: number }>>
> = {
  SIMPLE_COLORING: {
    maxChainLength: SIMPLE_COLORING_MAX_CHAIN_LENGTH,
    maxBranchDepth: 0,
    maxBranchNodes: 0,
  },
  // Wings are three-node patterns, not searches: two inference links, no branch.
  XY_WING: { maxChainLength: 2, maxBranchDepth: 0, maxBranchNodes: 0 },
  XYZ_WING: { maxChainLength: 2, maxBranchDepth: 0, maxBranchNodes: 0 },
  W_WING: { maxChainLength: 3, maxBranchDepth: 0, maxBranchNodes: 0 },
  FORCING_CHAIN: {
    maxChainLength: FORCING_CHAIN_MAX_CHAIN_LENGTH,
    maxBranchDepth: FORCING_CHAIN_MAX_BRANCH_DEPTH,
    maxBranchNodes: FORCING_CHAIN_MAX_BRANCH_NODES,
  },
  ALS_XZ: { maxChainLength: 0, maxBranchDepth: 0, maxBranchNodes: 0 },
  AIC: { maxChainLength: AIC_MAX_CHAIN_LENGTH, maxBranchDepth: 0, maxBranchNodes: 0 },
  UNIQUE_RECTANGLE: { maxChainLength: 0, maxBranchDepth: 0, maxBranchNodes: 0 },
};

/** Allowed technique set per tier (contract sections 6.1-6.6, cumulative). */
export const TIER_ALLOWED_TECHNIQUES: Readonly<Record<Difficulty, ReadonlySet<RatingTechniqueId>>> = (() => {
  const out = {} as Record<Difficulty, Set<RatingTechniqueId>>;
  for (const tier of TIER_ORDER) {
    out[tier] = new Set(
      RATING_TECHNIQUE_IDS.filter((id) => tierRank(TIER_OF_TECHNIQUE[id]) <= tierRank(tier)),
    );
  }
  return out;
})();

/** Required signature set per tier (contract sections 6.1-6.6). */
export const TIER_SIGNATURE_TECHNIQUES: Readonly<Record<Difficulty, ReadonlySet<RatingTechniqueId>>> = {
  novice: new Set<RatingTechniqueId>(['FULL_HOUSE', 'HIDDEN_SINGLE']),
  skilled: new Set<RatingTechniqueId>([
    'NAKED_PAIR',
    'HIDDEN_PAIR',
    'POINTING_PAIR_TRIPLE',
    'CLAIMING_BOX_LINE',
  ]),
  advanced: new Set<RatingTechniqueId>(['NAKED_TRIPLE', 'HIDDEN_TRIPLE', 'SIMPLE_COLORING']),
  expert: new Set<RatingTechniqueId>(['X_WING', 'SWORDFISH', 'MULTI_COLORING']),
  fiendish: new Set<RatingTechniqueId>(['XY_WING', 'XYZ_WING', 'FORCING_CHAIN', 'W_WING']),
  ultimate: new Set<RatingTechniqueId>(['ALS_XZ', 'AIC', 'UNIQUE_RECTANGLE', 'NISHIO', 'BUG_PLUS_ONE']),
};

/**
 * Which tiers this engine can certify a signature for, given
 * `IMPLEMENTED_TECHNIQUE_IDS`. Every tier now has at least one implemented
 * signature technique: Fiendish through XY/XYZ/W wings and forcing chains,
 * Ultimate through almost locked sets, AIC and unique rectangles. Derived, not hardcoded, so
 * removing a technique would withdraw the claim automatically.
 */
export const TIERS_WITH_CERTIFIABLE_SIGNATURE: readonly Difficulty[] = TIER_ORDER.filter((tier) =>
  Array.from(TIER_SIGNATURE_TECHNIQUES[tier]).some((id) =>
    (IMPLEMENTED_TECHNIQUE_IDS as readonly RatingTechniqueId[]).includes(id),
  ),
);

/** Clue target range per tier (contract sections 6.1-6.6). */
export const TIER_CLUE_RANGE: Readonly<Record<Difficulty, { min: number; max: number }>> = {
  novice: { min: 36, max: 40 },
  skilled: { min: 30, max: 34 },
  advanced: { min: 26, max: 30 },
  expert: { min: 22, max: 26 },
  fiendish: { min: 20, max: 24 },
  ultimate: { min: 17, max: 22 },
};
