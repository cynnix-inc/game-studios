# Next steps — proposed plan

**Date:** 2026-08-05 · **State when written:** staging serving `entry-4541963b` with the full harden/expand work; production deploy pending one command.

Everything below is sequenced by (retention impact ÷ effort), using the measured state of the codebase — not the aspirational one. Items needing a Neil decision are marked ⚖.

---

## 1. Onboarding / first-run (recommended next build, ~2 days)

**Why first:** the app opens straight to the menu. Every improvement shipped this week helps players who already know sudoku; nothing yet helps the person who doesn't. First-session drop-off is where casual games lose the most people, and we have literally zero words of introduction.

**Proposed scope (vertical, no vaporware):**

1. **First-launch detection** — a persisted `hasSeenIntro` flag via the existing save service; no new storage mechanism.
2. **A three-panel intro** (skippable at every step, never shown again once dismissed):
   - *Panel 1 — the promise:* free daily puzzle, no ads, works offline, installable.
   - *Panel 2 — how to play:* the rules in two sentences, plus "the hints teach real techniques" — our actual differentiator.
   - *Panel 3 — pick your start:* three buttons — "I'm new" (starts a Novice Free Play game), "I play sometimes" (Skilled), "Bring it on" (today's daily).
3. **A one-time coach layer on the first game** — three anchored tips (digit pad, notes toggle, hint button), each dismissed on first interaction with its target. Uses the existing theme tokens and reduced-motion rules. No overlay walls, no forced tour.
4. **Tests:** intro model logic (shown once, skip persists, variant routing), coach dismissal state machine.

**Explicitly out of scope:** account prompts (sign-in stays where it is), notification permission asks, anything animated beyond the existing motion tokens.

**Files:** new `ultimate/screens/onboarding/` + a gate in `UltimateRoot`/`MenuScreen`; no engine changes; no GameScreen surgery beyond mounting the coach layer.

## 2. Real achievements (~2–3 days)

Local-only, computed from data we already record (stats + completion index + per-run flags):

- First win · first daily · 7-day streak · 30-day streak
- No-hint solve · zero-mistake solve · each difficulty beaten · Sudoku X win
- Displayed on the Profile screen (which currently has empty sections by design); a small toast on unlock, reduced-motion respected.

Rule from the working agreement: only achievements whose trigger data **already exists**. No "coming soon" badges. Cloud sync of achievements can ride the existing stats sync slot later — not required for v1.

⚖ **Needs Neil:** none, unless badge artwork is wanted (text + existing icon set works).

## 3. Lift the 30-day archive cap (~0.5 day)

Thirteen months of dailies already ship with the site; the cap is one constant in `dailyCalendarModel`. With v2's honest difficulty now live across all dates, the archive is genuinely more valuable. Keep the existing rules: archive plays are unranked and never touch streaks — both already enforced and tested.

⚖ **Needs Neil:** how far back to open — everything we ship (back to 2026-07-06), or a rolling window (e.g. 90 days)?

## 4. ~~Technique rating for Sudoku X~~ — DONE 2026-08-06

Both halves shipped: rateX rates X boards over 29 houses (classic rating proven
byte-stable), and the Logic hint teaches on X boards with diagonal-aware
wording at identical charging. Remaining follow-up recorded in future-work:
certified X difficulty for live Free Play starts needs pre-generated X packs
(generateRatedX's hard-tier tail is too slow for on-device), and X tier names
are uncalibrated against classic.

## 5. Native audio + haptics (~1 day, unblocks app-store thinking)

Web ships synthesized sound + vibration; native gets silence by design. `expo-audio`/`expo-haptics` drop into the existing service API without call-site changes. Only worth doing when a native build becomes a goal — pointless while web is the only shipped platform.

⚖ **Needs Neil:** is a store build (iOS/Android) on the 2026 roadmap at all?

## 6. Push notifications (server work — the plan is written)

Fully specced in `five-star-gap-analysis.md` §4 (VAPID keys, subscription table with RLS, opt-in flow, scheduled sender). Requires Supabase changes, so it's a deliberate project, not a side quest. Sequencing advice stands: **after** onboarding — reminders to players without a habit mostly produce uninstalls.

## Housekeeping (fits in gaps)

- Drop the stale `-darwin` visual baselines (unregenerable on this machine) or refresh them on a Mac.
- The one undiagnosed e2e flake ("game menu opens and closes" times out only under 16-way parallel load).
- The one unfixed review finding (wrong-but-plausible entry costs a life with no indication) — ⚖ a design decision, still parked.
- Dependabot triage on the upstream repo (from CLAUDE.md's standing list).

## 7. The variant roster (the modes previously planned)

`variants.ts` planned eleven modes. Two ship today (Classic, Sudoku X); nine sit
hidden behind `comingSoon` — correctly, per the no-vaporware rule. They are NOT
equal-sized jobs. Grouped by what the engine work actually is:

**Group A — extra-units variants.** ~~Windoku~~ DONE, ~~Even/Odd~~ DONE
2026-08-07. Both reused the pattern Sudoku X proved: constrain the solver +
counter, dig with per-removal uniqueness, render the marking, keep scores off
the classic leaderboard.

Two things this group taught, both the opposite of what was written here:

1. **Even/Odd is NOT an extra-units variant.** It adds no unit and no peer — it
   restricts which digits a cell may hold. That made the mark set per-puzzle
   DATA rather than fixed geometry (the uniqueness oracle takes it as a second
   argument), and it means the technique rater cannot read these boards at all:
   `rate.ts` is unit-and-peer shaped. The Logic hint is therefore refused on
   Even/Odd, honestly and free of charge — rating with classic geometry would
   let unique-rectangle logic fire on a board with many classic solutions and
   teach a wrong move. A parity-aware rater is real future work.
2. **Cell-tinting was the wrong call for it.** The note above said region
   shading was the correct convention; shipping Windoku that way proved
   backgrounds belong to game state, and parity is worse still — it is
   per-cell, so a marking hidden under the selection highlight takes away the
   one fact the player needs on the square they are working. Even/Odd draws an
   inset circle instead, always visible, same structural token as the diagonals.

Also worth recording: **the Even/Odd clue ladder separates less than the
others.** Measured at 150 puzzles per tier, singles alone solve 99% of Novice
boards and still 36% of Ultimate ones, where Windoku reaches 1% and Sudoku X
0%. Parity makes naked singles abundant however few clues remain. The tiers are
honest clue counts and the setup-screen copy says so plainly rather than
implying a spread the boards do not have.

**Group B — Killer Sudoku (the big prize, ~2–3 weeks). ENGINE DONE 2026-08-07;
app half still to do.** Cage partitioning with unique-sum solvability,
cage-sum rendering, its own notes UX, difficulty handling. Also the variant with
the most market pull by far — it is Sudoku.com's second pillar. Worth doing as
its own dedicated release with the same certification rigor classic got.

What the engine work settled, and what it changed about the plan:

- **Uniqueness works and is guaranteed.** Cages alone pin down one solution with
  no given digits, checked by a cage-aware counter. Generation throws rather
  than returning a maybe-unique board, and a truncated search is discarded
  exactly like an ambiguous one.
- ~~**⚖ Killer needs pre-generated PACKS**~~ APPROVED and DONE 2026-08-07:
  schema + quality contract in the engine, a build script mirroring the classic
  pack builder (fails the build rather than shipping a short pack), 12 puzzles
  per tier at 104KB total, and a gate test that re-proves every claim from the
  shipped bytes. The ultimate tier took 154s to build — which is the whole
  argument for packs. Measured:
  ~90ms per puzzle at cage sizes 2–4, ~3.5s at 3–4, ~6.7s at 3–5, and 4–5 was
  not generatable at all in the budget. Every other variant generates
  synchronously while the player waits; Killer cannot at the harder tiers. The
  classic Free Play pack pipeline is the existing pattern to copy, and building
  packs at build time makes the 6.7s irrelevant.
- **Killer tiers cannot be characterised the way the others were.** The singles
  probe solves 100% of the easiest shape and 0% of everything from cage-size 2–3
  upward — no gradient at all. So the tiers are described by cage STRUCTURE
  (how large the cages get, how many one-cell giveaways remain), which is
  objective, rather than by a difficulty percentage the boards cannot support.
- **Still to build (all app-side):** cage rendering (dashed cage borders and
  corner sums — the largest single piece of UI work in any variant so far), a
  pack-reading service, the cage-aware notes UX, and the usual
  setup-screen/rule-card wiring. There is no technique rater for Killer either,
  so the Logic hint will be refused as it is for Even/Odd.
- **Shipping:** Even/Odd is built and waiting; the owner's call is that it goes
  live TOGETHER with Killer, so neither deploys until the Killer app half lands.

**Group C — line/dot constraint variants (Thermo, Arrow, Kropki, Renban,
Palindrome; ~1.5–2.5 weeks each).** These need constraint-aware GENERATION
(dig-and-check-uniqueness alone does not produce good boards — the constraints
must shape puzzle construction) plus overlay geometry rendering (the diagonal-
line work is the seed of that layer). Recommend building at most one as a
pattern-prover, then batching the rest.

**Group D — Jigsaw (~2 weeks).** Irregular regions replace the 3×3 boxes: the
region model generalizes, box-line/fish techniques break, and the rating solver
needs auditing per technique. Deceptively deep.

**Grid sizes (4×4/6×6/12×12/16×16):** the engine is 81-cell to its bones
(bitboards, indices, the digit pad). 4×4/6×6 are feasible as a beginner/kids
mode via a small standalone engine (~1 week, pairs naturally with onboarding's
"I'm new" path). 12×16 sizes mean >9 symbols and a full input redesign — leave
out of the roadmap until something demands them.

**Recommended variant order:** ~~X technique rater~~ → ~~Windoku~~ →
~~Even/Odd~~ → **Killer** → one of Group C → reassess. Each must hit the Sudoku X bar: real generation
with uniqueness, rule enforcement, conflict highlighting, honest difficulty
copy, tests, no chooser options that do not exist.

## 8. Journey = technique campaign (marquee, post-retention-release, ~2–3 weeks)

The Journey card on the home menu was a "COMING SOON" promise with nothing
behind it — disabled buttons, no content, no plan. It's been removed (see
Owner rulings below and `docs/sudoku-future-work.md`). This is what Journey
should actually become, once it's built for real.

**Concept:** a progression map organized by solving technique, not by
difficulty tier — the pattern sudoku.coach calls "Campaign": roughly 47
technique-gated chapters, each unlocked by demonstrating (or being taught) the
technique it covers. Our 20-technique teaching solver already certifies which
technique a puzzle requires and can explain a hint in those terms — nothing
else in the market is positioned to power this as directly as we are.

The cheap version of this idea — a monthly trophy/badge for logging in or
finishing puzzles — isn't Journey's job. That folds into item 2 (Real
achievements) instead, which is scoped to trigger data that already exists.

**Honest scope:** ~2–3 weeks, and it needs design before any code — chapter
structure, unlock rules, how a chapter maps to puzzle selection, and how it
reads visually all need to be worked out first. Sequence after the retention
release (onboarding → achievements → archive cap) and technique rating for X,
since X's technique set should be complete before a technique-organized map
ships.

⚖ **Needs Neil:** whether this is the next big engine-adjacent push after X
rating, and any early opinion on chapter structure before design starts.

## 9. Generator hardening — status: done

Asked and answered with evidence (all shipped over the last two days):
- Unique solution enforced on EVERY generation path; the last legacy entry
  point that skipped uniqueness had zero callers and is now deleted, so a
  multi-solution puzzle is unconstructible.
- Uniqueness re-checked after every clue removal (classic and X), with the fast
  bitmask counter property-tested against the original exact counter.
- String-seeded deterministic RNG; same seed → same puzzle, pinned by tests.
- Dailies: deterministic per-date, certified at their label, double-run
  byte-identical, pinning test guards against accidental rewrites.
- Packs: build fails rather than shipping a short or mislabelled pack;
  determinism verified by byte-comparing double builds.
- fast-check property tests over seeds: uniqueness, givens⊂solution, rating
  determinism, no technique may eliminate a true candidate.

Remaining nits, deliberately parked: symmetric clue patterns (aesthetics, not
correctness) and the unreachable in-app generator fallback staying non-certified
(documented; it cannot freeze the UI, which was the constraint that mattered).

## 10. Teaching hints for every variant (engine project, owner-requested 2026-08-07)

**The gap, stated plainly:** the Logic hint — the one that names a real technique
and walks you through the next move, and our actual differentiator — works on
Classic, Sudoku X and Windoku. It is REFUSED on Even/Odd and Killer, honestly and
free of charge, because the trainer cannot read those boards. Every variant we
add from here lands in the same state unless this is fixed.

**Why it is refused rather than approximated.** The rating engine
(`techniqueSolver/rate.ts`) is *unit-and-peer shaped*: a variant is described to
it as EXTRA HOUSES (`RateGeometry` = units, peers, `sees`, cellUnits, diagonals,
`urBarredCorner`, `countSolutionsUpTo2`). That is why X and Windoku slotted in —
diagonals and windows are just more groups of nine. The two new variants are not:

- **Even/Odd** adds no group at all; it restricts WHICH DIGITS a cell may hold.
  Needs a per-cell allowed-digit mask threaded through candidate initialisation.
  Note the trap: rating these boards with classic geometry is not merely weak, it
  is UNSOUND — an Even/Odd puzzle has many *classic* solutions, so the
  unique-rectangle family (which reasons from "this puzzle has one solution")
  could eliminate a correct candidate and teach a wrong move in a paid hint.
- **Killer** adds cage groups with SUM ARITHMETIC. The engine has no notion of a
  cage, so on a Killer board it cannot see the constraint that makes the puzzle
  solvable at all. It also needs cage-aware techniques to be worth anything
  (innies/outies, the 45 rule, cage/house intersections) — those are the moves a
  Killer player actually learns, and none of them exist in our technique set.

**What the future variants need** (so this is designed once, not five times):
Thermo/Renban/Palindrome/Arrow/Kropki each add yet another constraint KIND —
ordering along a line, consecutive sets, mirrored equality, a sum in a circle,
neighbour relations. The lesson from these two is that `RateGeometry` should stop
being "units and peers" and become a constraint LIST the propagator consumes, so
a new variant supplies its constraints rather than pretending to be extra houses.
Jigsaw is the one easy case — irregular regions are still units — but its
box/line and fish techniques need auditing per technique.

**Scope, honestly:** this is a real engine project, comparable to the original
20-technique rating solver, not a variant-sized job. Suggest sequencing it as:
(1) generalise the geometry/constraint abstraction with Classic + X + Windoku
still byte-identical, (2) Even/Odd (mask only, cheapest proof the abstraction
works, and it kills the UR soundness trap), (3) Killer with its own technique
family, (4) each new variant supplies constraints from then on.

**Do not weaken the refusals to close this.** They cost the player nothing and
say why; a hint that guesses is worse than no hint, and that is exactly what the
UR trap above would produce.

⚖ **Needs Neil:** whether this outranks Journey (item 8) as the next big
engine push, since both are multi-week and both are marquee.

## Suggested order

**Onboarding → achievements → archive cap** back-to-back (~5 days of work) forms a coherent "new players stay" release. Then technique rating for X as the next engine push. Native audio and push notifications stay parked until their prerequisites (store ambition / backend appetite) are real.

---

## Owner rulings (2026-08-06)

From a direct interview with Neil, settling the open decisions surfaced by the
docs-vs-code audit:

- **Raw Time leaderboard tab: BUILD.** The brief's non-negotiable stands; the
  Score-only screen was never an approved demotion. (The server view already
  exists — this is UI work.)
- **Past-day leaderboard viewing: BUILD.** Date navigation on the leaderboard
  screen; the service already takes any UTC date.
- **Archive opens back to 2026-07-06.** This answers §3's open question — a
  fixed opening date, not a rolling window.
- **"Around You" slice: SHELVED.** Deferred, not struck — recorded with what
  it needs in `docs/sudoku-future-work.md`.
- **Daily replay personal best: DEFERRED** — recorded in
  `docs/sudoku-future-work.md`.
- **Hints grow to the full six-type set.** The three missing (highlight next
  move, check selected cell, check whole board) get built today; penalties as
  per the PRD table.
- **Wrong-entry feedback: BUILD (today).** A wrong-but-plausible entry gets a
  brief flash when it costs a life — this settles the parked review finding in
  Housekeeping above.
- **Difficulty contract §5 (clarity metrics) and §10 (No-Hint segmentation,
  proof mode): DEFERRED** — each recorded in `docs/sudoku-future-work.md`
  with what building it needs.
- **App store / native: UNDECIDED.** Native items (audio/haptics via Expo
  modules, Apple sign-in, store packaging) stay parked; this answers §5's
  open question with "not yet decided", not "no".

## Owner rulings — batch 2 (2026-08-06)

From the same day, covering the UX batch reviewed via screenshots plus a
competitive-research briefing (Sudoku.com / sudoku.coach):

- **Daily screen restructure: APPROVED.**
- **Hint UI restructure: APPROVED.**
- **Three-way mistake display: APPROVED**, with `collision` as the default.
- **Journey card: REMOVED.** The home-menu "Journey — COMING SOON" card was
  disabled buttons and a promise with nothing behind it — a no-vaporware
  violation. Deleted outright; the concept moves to the plan as item 8,
  "Journey = technique campaign," to be built for real post-retention-release.
  Detail in `docs/sudoku-future-work.md`.
