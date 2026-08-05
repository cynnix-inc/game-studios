import { DIFFICULTIES, type Difficulty } from '../difficulty';

/**
 * Canonical technique IDs from `docs/ultimate_sudoku_difficulty_contract_v1_0.md`
 * section 3, ordered from cheapest to most expensive so that array index is a
 * usable "how hard is this" rank and is monotonic in tier.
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
 * Listed here in `RATING_TECHNIQUE_IDS` (cost-rank) order. That is NOT the same
 * as the order the solver attempts them in: contract section 7 puts quads
 * (Expert) ahead of simple colouring (Advanced), while the rank order has to
 * stay monotonic in tier. The execution order lives in `rate.ts`'s PIPELINE and
 * follows section 7 exactly.
 *
 * Everything else in `RATING_TECHNIQUE_IDS` is defined for honest reporting and
 * tier mapping only — it is NOT implemented, and nothing in this package claims
 * otherwise.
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
  ultimate: new Set<RatingTechniqueId>(['AIC', 'UNIQUE_RECTANGLE', 'NISHIO', 'BUG_PLUS_ONE']),
};

/**
 * Which tiers this engine can certify a signature for, given
 * `IMPLEMENTED_TECHNIQUE_IDS`. Novice through Expert have at least one
 * implemented signature technique; Fiendish (wings, forcing chains) and
 * Ultimate (AIC, uniqueness, Nishio) have none, so their signatures cannot be
 * certified and nothing in this package claims they can.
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
