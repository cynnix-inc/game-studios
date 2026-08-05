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
 * The techniques this engine actually implements today, in the contract's fixed
 * priority order (section 7: singles, then pairs and box-line, then triples).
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
 * `IMPLEMENTED_TECHNIQUE_IDS`. Expert and above require fish/wings/chains that
 * are not implemented, so their signatures cannot be certified.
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
