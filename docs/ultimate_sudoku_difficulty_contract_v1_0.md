# Ultimate Sudoku Difficulty Contract v1.0

This document defines the technical meaning of each difficulty level, how puzzles are rated, and the acceptance tests a puzzle must pass to ship.

---

## v1.1 AMENDMENT (2026-08-05) — solver priority order

**The contract is now at v1.1.** Everything below this section is the original v1.0 text and is unchanged EXCEPT for section 7, whose numbered list is **superseded** by this amendment. The filename still says `v1_0` on purpose: several files outside this document cite it by name, and a dangling reference would be worse than a filename that lags. Treat the version stated here, not the filename, as authoritative.

### What changed

Section 7's literal order attempted two techniques ahead of the tier that owns them. The solver now attempts techniques in **cheapest-tier-first** order, which is what the section 6 tier definitions imply. Within a tier the relative order is unchanged from v1.0.

The new order, which is what the engine implements:

| # | Tier | Techniques, in attempt order |
|---|------|------------------------------|
| 1 | Novice | `FULL_HOUSE`, `NAKED_SINGLE`, `HIDDEN_SINGLE` |
| 2 | Skilled | `NAKED_PAIR`, `HIDDEN_PAIR`, `POINTING_PAIR_TRIPLE`, `CLAIMING_BOX_LINE` |
| 3 | Advanced | `NAKED_TRIPLE`, `HIDDEN_TRIPLE`, `SIMPLE_COLORING` |
| 4 | Expert | `NAKED_QUAD`, `HIDDEN_QUAD`, `X_WING`, `SWORDFISH`, (`MULTI_COLORING`) |
| 5 | Fiendish | `XY_WING`, `XYZ_WING`, `W_WING`, `FORCING_CHAIN` |
| 6 | Ultimate | `ALS_XZ` (Classic only), `AIC`, (`JELLYFISH`), `UNIQUE_RECTANGLE`, (`BUG_PLUS_ONE`), (`NISHIO`) |

Techniques in brackets are defined by this contract but are **not implemented** by the engine, and no signature is claimed for them.

**December 2026 addition to section 6.6.** Classic may earn an Ultimate rating with almost locked sets (`ALS_XZ`). After all lower tiers fail, the solver checks two disjoint groups before trying an alternating chain. Each group contains one to three squares in one row, column or box and has exactly one more candidate digit than squares. If the groups share digits X and Z, and every possible X in one group conflicts with every possible X in the other, at least one group must omit X. That group must use every other digit, including Z. Remove Z from outside squares that conflict with every possible Z in both groups. This deduction requires no branching or uniqueness assumption.

Exactly two entries moved relative to the v1.0 list:

- **`SIMPLE_COLORING` now precedes `NAKED_QUAD` / `HIDDEN_QUAD`.** v1.0 ran quads (step 4) before simple colouring (step 5).
- **`FORCING_CHAIN` now precedes `AIC`.** v1.0 ran AIC (step 9) before forcing chains (step 10).

The determinism rule in section 7 is unchanged and still binding: within a technique, pick the move deterministically (lowest cell, then lowest digit). The order remains **fixed** — a fixed order is the mechanism that stops ratings drifting. v1.1 does not make the order dynamic or cost-model-driven; it corrects two entries that sat in the wrong place.

### Why it changed

Read literally, v1.0's section 7 contradicted v1.0's section 6 — section 6 is what assigns each technique to a tier, and section 7 attempted two of them ahead of cheaper-tier techniques. Two symptoms were measured on the engine:

- **Advanced was being drained into Expert.** `NAKED_QUAD` and `HIDDEN_QUAD` are Expert techniques, but were attempted before `SIMPLE_COLORING`, an Advanced one. A position that both a quad and a colour chain could crack was rated by the quad, so a genuinely Advanced puzzle was labelled Expert.
- **Fiendish had collapsed.** `AIC` is an Ultimate technique but was attempted before `FORCING_CHAIN`, a Fiendish one. Any puzzle an AIC could crack rated Ultimate, so Fiendish shrank to "needs a wing or a forcing chain and never needs an AIC" — a far narrower band than section 6.5 describes.

Measured over a fixed 144-puzzle corpus, built by digging to a target clue count using uniqueness only so that the corpus is byte-identical before and after (fingerprint 3295124776):

| Rating | Before (v1.0) | After (v1.1) |
|--------|---------------|--------------|
| Novice | 90 | 90 |
| Skilled | 15 | 15 |
| Advanced | 2 | 2 |
| Expert | 0 | 0 |
| Fiendish | 13 | **29** |
| Ultimate | 19 | **3** |
| Stalled (needs more than this engine implements) | 5 | 5 |

**Fiendish more than doubled and Ultimate shrank to the puzzles that genuinely need an alternating chain** — 16 puzzles moved, and all 16 moved Ultimate → Fiendish.

Reported honestly: the quad/colouring half of the fix moved **nothing** in this corpus. No puzzle in it rated Expert either before or after, so there was no Advanced-to-Expert drain left to observe at these clue counts. That half of the change is made on correctness grounds — a technique must not be attempted ahead of a cheaper tier's — and the invariant is now asserted by a test, but no tier movement is claimed for it on this evidence.

A third, quieter consequence of the v1.0 order: because the pipeline was not ordered by tier, truncating it to a tier (the `maxTier` cost control used during generation) was not a prefix operation, and a capped rating could disagree with an uncapped one. **Sixteen such disagreements** were measured on the corpus — all of the form "capped at Fiendish finishes by forcing chain and says Fiendish; uncapped finishes by AIC and says Ultimate". This mattered in production, not just in theory: Free Play generation rates candidates capped and ships the label. Under v1.1 the truncation is a true prefix and the disagreement count is **zero**.

### Effect on existing puzzles

**Puzzles rated under v1.0 may rate differently under v1.1.** Ratings move in one direction only — down, never up — because a technique can now only be reached after every cheaper-tier technique has failed. In practice: some puzzles previously labelled Expert are Advanced, and some previously labelled Ultimate are Fiendish.

Per section 10's versioning rule, a change to the solver priority order bumps the version, and puzzles should be tagged with the version they were rated under. Consequences for this repo:

- **Free Play packs must be regenerated.** Their labels were produced under v1.0.
- **Daily puzzles are unaffected.** The daily pipeline uses `generator.ts` / `techniqueSolver/subset.ts` and never calls the rating solver, so no published daily changes. `generatorRated.ts` is the only file in the engine that imports the rating solver, and nothing on the daily path imports it.

> **Correction (2026-08-06):** the "dailies unaffected" paragraph above
> described the pre-v2 state and was **superseded later the same day it was
> written**. Dailies moved to `policyVersion v2`, whose pipeline is built ON
> the rating solver (`generateRatedFreePlay` plus an independent uncapped
> `rate()` re-certification per date — `scripts/generate-daily-static.ts`),
> and ALL dailies, past dates included, were regenerated under v2 by owner
> decision (`packages/sudoku-core/tests/dailyPipelinePinning.test.ts` records
> it).

### Generation cost after the change

Measured over 24 fixed seeds per tier. Generation time is median / p90 / max; "certified" means the tier gate was met.

| Tier | Before | After | Certified before → after |
|------|--------|-------|--------------------------|
| Novice | 1 / 1 / 1 ms | 1 / 1 / 1 ms | 24/24 → 24/24 |
| Skilled | 24 / 53 / 76 ms | 20 / 48 / 63 ms | 22/24 → 22/24 |
| Advanced | 72 / 307 / 970 ms | 73 / 219 / 997 ms | 24/24 → 24/24 |
| Expert | 1288 / 5696 / 5801 ms | 856 / 3427 / 5734 ms | 19/24 → 19/24 |
| Fiendish | 54 / 107 / 156 ms | 32 / 60 / 95 ms | 24/24 → 24/24 |
| Ultimate | 461 / 1083 / 1267 ms | 820 / 3648 / 5313 ms | 24/24 → 23/24 |

**Ultimate is the one tier the change made harder to generate**, and for the expected reason: an Ultimate puzzle must now be one that no wing and no forcing chain can finish. Its attempt budget was raised from 256 to 512 to compensate — at 256 it certified only 20/24 after the reorder. The remaining miss fails honestly, with the gate flag off and the puzzle's real rating attached.

Expert's timings are noisy on the measuring machine (its median ranged 856-1290 ms across repeat runs of the same seeds); read Expert as unchanged. No tier other than Ultimate lost certification.

---

## 1) Scope and non-negotiables

### Puzzle type
- Grid: 9x9 classic Sudoku (rows, columns, 3x3 boxes).
- Solution: exactly one (unique solution required).
- Player-facing expectation: solvable with logic, not trial-and-error guessing.

### Rating philosophy
- Difficulty is determined by the highest technique required by a deterministic solver that uses a fixed technique priority order.
- Clue ranges are targets, not the sole determinant of difficulty.

---

## 2) Data model

### Puzzle
- `givens[81]`: 0 for empty, 1..9 for a given.
- `solution[81]`: solved grid (used for generation and validation).
- `metadata`:
  - `clue_count`
  - `symmetry` (optional)
  - `variant_flags` (must be empty for Classic, variants handled separately)

### Solver log
Every move must produce a log entry:
- `step_index: int`
- `technique: TechniqueId`
- `placements: int` (0+)
- `eliminations: int` (0+)
- `inference_links: int` (0 if not a chain-based step)
- `branch_depth: int` (0 unless forcing or assumption logic)
- `notes`: optional detail for debugging

---

## 3) Technique enums (canonical IDs)

Use these IDs in code, telemetry, and any internal tooling.

```text
enum TechniqueId {
  // Singles
  FULL_HOUSE,
  NAKED_SINGLE,
  HIDDEN_SINGLE,

  // Basic patterns
  NAKED_PAIR,
  HIDDEN_PAIR,
  POINTING_PAIR_TRIPLE,
  CLAIMING_BOX_LINE,

  NAKED_TRIPLE,
  HIDDEN_TRIPLE,

  NAKED_QUAD,
  HIDDEN_QUAD,

  // Coloring
  SIMPLE_COLORING,        // single-digit coloring
  MULTI_COLORING,         // multi-digit or multi-constraint coloring (3D Medusa style)

  // Fish
  X_WING,
  SWORDFISH,
  JELLYFISH,              // optional, Ultimate only if enabled

  // Wings and related
  XY_WING,
  XYZ_WING,
  W_WING,                 // optional, Fiendish+

  // Chains
  AIC,                    // Alternating Inference Chain / nice loop
  FORCING_CHAIN,          // branch-based, but still logic-driven

  // Uniqueness and assumption logic
  UNIQUE_RECTANGLE,
  BUG_PLUS_ONE,           // optional if supported
  NISHIO                  // single-candidate assumption leading to contradiction
}
```

Notes:
- If you do not implement an optional technique, do not include it in shipping configs.
- Uniqueness tests are only allowed where explicitly permitted.

---

## 4) Chain and complexity metrics

These metrics are used as hard caps per difficulty.

### Definitions
- Inference link: one logical implication edge inside a chain (candidate implies candidate or eliminates candidate).
- Chain length: total inference links for that step.
- Branch depth: number of nested binary branches used to reach a contradiction or confirmation.

### Global caps defaults
These are defaults that each difficulty tightens or loosens.

- `max_chain_length`: max inference links in a single step.
- `max_branch_depth`: max nesting depth of assumptions.
- `max_branch_nodes`: max explored nodes in a forcing step (optional but recommended to prevent solver from "searching").

---

## 5) Clarity and fairness metrics

> **Status (owner ruling 2026-08-06): enforcement deferred.** The engine
> computes `avg_candidates_per_empty_cell`, `stall_runs` and
> `backtracking_used`, but `forced_step_ratio` is not computed and no gate
> enforces the per-tier clarity thresholds (checks D1–D3). This section stays
> as the design; what building it needs is recorded in
> `docs/sudoku-future-work.md`.

These do not define difficulty, but they prevent "rated correct, feels awful" puzzles.

### Metrics computed per puzzle (from solver trace)
- `avg_candidates_per_empty_cell` (sampled every N steps, or averaged across solve)
- `stall_runs`: count of times the solver needed to escalate technique because no cheaper technique was available
- `forced_step_ratio`: proportion of steps where exactly one cheapest move existed (too high can feel linear, too low can feel guessy)
- `backtracking_used`: must be false for all difficulties (this is not the same as Nishio, which is a constrained assumption step with logged proof)

### Recommended thresholds (tunable)
- Novice should have the strictest clarity requirements.
- Ultimate can tolerate higher candidate density, but should still avoid long stretches of "nothing to do".

---

## 6) Difficulty configs (the contract)

Each difficulty is defined by:
- Clue target range
- Allowed techniques (cap)
- Required signature (must appear at least once)
- Chain caps
- Clarity thresholds (recommended minimums)

### 6.1 Novice (Warm-Up Mode)
- Clues target: 36-40
- Allowed techniques: `FULL_HOUSE`, `NAKED_SINGLE`, `HIDDEN_SINGLE`
- Signature required: at least 1 `FULL_HOUSE` or `HIDDEN_SINGLE` (prevents "all naked singles" monotony)
- Chain caps: `max_chain_length = 0`, `max_branch_depth = 0`
- Clarity (recommended):
  - `avg_candidates_per_empty_cell <= 4.0`
  - `stall_runs <= 1`

### 6.2 Skilled (Standard Play)
- Clues target: 30-34
- Allowed techniques: all Novice plus
  - `NAKED_PAIR`, `HIDDEN_PAIR`, `POINTING_PAIR_TRIPLE`, `CLAIMING_BOX_LINE`
- Signature required: at least 1 of {pair, pointing, claiming}
- Chain caps: `max_chain_length = 0`, `max_branch_depth = 0`
- Clarity (recommended):
  - `avg_candidates_per_empty_cell <= 5.5`
  - `stall_runs <= 3`

### 6.3 Advanced (Thinker's Level)
- Clues target: 26-30
- Allowed techniques: all Skilled plus
  - `NAKED_TRIPLE`, `HIDDEN_TRIPLE`, `SIMPLE_COLORING`
- Signature required: at least 1 of {triple, simple coloring}
- Chain caps:
  - `SIMPLE_COLORING max_chain_length <= 8`
  - `max_branch_depth = 0`
- Clarity (recommended):
  - `avg_candidates_per_empty_cell <= 6.5`
  - `stall_runs <= 6`

### 6.4 Expert (Puzzle Master)
- Clues target: 22-26
- Allowed techniques: all Advanced plus
  - `NAKED_QUAD`, `HIDDEN_QUAD` (if enabled)
  - `X_WING`, `SWORDFISH`
  - `MULTI_COLORING` (restricted)
- Signature required: at least 1 of {X-Wing, Swordfish, Multi-coloring}
- Chain caps:
  - `MULTI_COLORING max_chain_length <= 12`
  - No `AIC`, no `FORCING_CHAIN`
  - `max_branch_depth = 0`
- Clarity (recommended):
  - `avg_candidates_per_empty_cell <= 7.5`
  - `stall_runs <= 10`

### 6.5 Fiendish (Logic Warrior)
- Clues target: 20-24
- Allowed techniques: all Expert plus
  - `XY_WING`, `XYZ_WING`
  - `FORCING_CHAIN` (restricted)
  - Optional: `W_WING` (if implemented)
- Signature required: at least 1 of {XY-Wing, XYZ-Wing, Forcing chain}
- Chain caps:
  - `FORCING_CHAIN max_chain_length <= 16`
  - `max_branch_depth <= 2`
  - Optional: `max_branch_nodes <= 40`
  - No `NISHIO`
- Clarity (recommended):
  - `avg_candidates_per_empty_cell <= 8.5`
  - `stall_runs <= 16`

### 6.6 Ultimate (Legend Mode)
- Clues target: 17-22
- Allowed techniques: all Fiendish plus
  - `AIC`
  - `UNIQUE_RECTANGLE` (and other uniqueness tools if implemented)
  - `NISHIO`
  - Optional: `JELLYFISH`, `BUG_PLUS_ONE`
- Signature required: at least 1 of {AIC, Uniqueness, Nishio}
- Chain caps:
  - `AIC max_chain_length <= 28`
  - `NISHIO max_branch_depth <= 3`
  - Optional: `max_branch_nodes <= 120`
  - Hard rule: no unrestricted backtracking search
- Clarity (recommended):
  - `avg_candidates_per_empty_cell <= 10.0`
  - `stall_runs` uncapped, but monitor for outliers

---

## 7) Solver priority order (deterministic rating)

> **SUPERSEDED — see the v1.1 amendment at the top of this document.** The numbered list below is the original v1.0 order. It attempted quads (Expert) before simple colouring (Advanced), and AIC (Ultimate) before forcing chains (Fiendish); v1.1 replaces it with cheapest-tier-first ordering. The determinism rule underneath the list is unchanged and still binding.

The solver must always attempt techniques in this fixed order (or a strictly defined cost model that yields the same outcome):

1) Singles
2) Pairs and box-line
3) Triples
4) Quads
5) Simple coloring
6) Fish
7) Multi-coloring
8) Wings
9) AIC
10) Forcing chain
11) Uniqueness
12) Nishio

Rule:
- If multiple moves exist within a technique bucket, pick deterministically (for example: lowest row, then lowest column, then lowest digit). This prevents rating drift.

---

## 8) Rating algorithm (pseudocode)

```text
solve_and_rate(puzzle):
  assert unique_solution(puzzle) == true

  state = init_state(puzzle)
  log = []

  while not solved(state):
    move = find_cheapest_move(state)   // uses the fixed priority order
    assert move != null

    apply(move, state)
    log.append(move.log_entry)

    assert move.used_backtracking == false

  highest = max(log.technique)
  metrics = compute_metrics(state_history, log)

  tier = tier_from_highest_technique(highest)

  assert puzzle_respects_tier_constraints(tier, log, metrics)
  return tier, log, metrics
```

`tier_from_highest_technique` maps techniques to the lowest tier that permits them.

---

## 9) Acceptance tests (must-pass checks)

### A) Validity
- A1: Puzzle has exactly one solution.
- A2: Given cells match the solution grid.
- A3: No invalid givens (row, col, box duplicates).

### B) Tier compliance
For a candidate tier `T`:
- B1: Solver completes puzzle with no technique outside `T.allowed_techniques`.
- B2: Solver log contains at least one technique in `T.signature_set`.
- B3: All chain steps respect `T.max_chain_length`.
- B4: All assumption steps respect `T.max_branch_depth`.
- B5: `backtracking_used == false`.

### C) Clue targeting
- C1: `clue_count` is within the tier target range OR within an approved tolerance (recommend tolerance: plus or minus 1) and the puzzle still rates correctly by solver.

### D) Clarity and fairness (recommended gates)
- D1: `avg_candidates_per_empty_cell` under tier threshold.
- D2: `stall_runs` under tier threshold.
- D3: No dead start: at least one step available in the first state.

### E) Regression stability
- E1: Running the solver twice yields the same tier and identical highest technique label.
- E2: Changing deterministic tie-breaks must not change tier for any puzzle in the test suite.

---

## 10) Implementation notes (so it stays fair in production)

### Separate leaderboards by ruleset
- If you allow assists, you must record them and segment boards (Standard, No-Hint, Proof).

> **Status (owner ruling 2026-08-06): segmentation deferred.** Assists ARE
> recorded and displayed per row (`hints_used_count` in the ranked views), but
> there is one board only — no No-Hint or Proof segmentation exists. Tracked
> in `docs/sudoku-future-work.md`.

### Proof mode (optional but recommended for credibility)
- Require each placement to be justified by an allowed technique at the selected tier.
- Store a compact proof trace using the same `TechniqueId` enum.

> **Status (owner ruling 2026-08-06): deferred.** No proof-mode or
> player-facing proof-trace code exists (the rating solver's log is
> generation-time only). Tracked in `docs/sudoku-future-work.md`.

### Versioning
- This contract is at v1.1 (see the amendment at the top of this document; the original text below said v1.0). Any change to:
  - technique definitions,
  - solver priority order,
  - chain caps,
  - signature requirements,
should bump the version and tag puzzles with the version they were rated under.
