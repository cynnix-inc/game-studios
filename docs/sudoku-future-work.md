# Sudoku — Future Work (Post-v1.1 MVP)

Last updated: 2026-08-06

This doc tracks **intentionally deferred** items (ideas, UX polish, and post-MVP requirements) so they don’t get lost during execution of current epics.

## Identity & profiles

### Editable display names

**Goal**: Let signed-in players change the name shown on Daily leaderboards.

**UX requirements**:
- **Dice button** to generate a pseudonymous name (always available).
- **Manual input** to set a custom name.

**Uniqueness policy**:
- **No availability check required** for MVP/post-MVP if we allow duplicates.
- The unique identifier remains the player id; leaderboards can show name + rank.

**Moderation / validation (TBD — decision required before shipping)**:
- Define validation rules (length, allowed characters, whitespace trimming).
- Decide how to handle reserved words (e.g., Admin/Moderator/Support/System).
- Decide whether to add a profanity filter (and where it runs: client, server, or both).



---

## Removed-on-purpose, must be restored before the gap is closed

Added 2026-08-05. These are things the app **advertised but did not do**. They were
taken out rather than left as fake controls, which closes the honesty problem but
NOT the feature gap. Each entry says exactly what restoring it needs.

### Sound effects, music and haptics

**What happened**: Sound, Music and Haptics toggles (plus volume sliders) were
persisted and cloud-synced but controlled nothing — no audio or haptics code
existed anywhere in the app. Removed from the Settings screen and the in-game
drawer on 2026-08-05.

**Deliberately preserved so restoring is UI-only**: the persisted fields
`soundEnabled`, `musicEnabled`, `hapticsEnabled` and the volume values remain in
`apps/sudoku/src/services/settingsModel.ts` with their defaults. Nothing migrates
when the controls come back. There is a comment at the removal site in
`SettingsScreen.tsx` pointing at this.

**Status: DONE for sound effects and haptics** (2026-08-05). Web Audio API for
tones, `navigator.vibrate` for haptics — no runtime dependency, no audio assets.
Controls restored in Settings for exactly what works; the haptics row hides
itself where the browser has no vibration API rather than showing a dead switch.

**Music: decided NO** (2026-08-05, owner decision). Not deferred — dropped.

Sudoku is a concentration game, usually played alongside something the player
already chose to listen to: a podcast, the TV, a commute. Background music
competes with that rather than adding to it. NYT ships none; Sudoku.com has it
and it is the first thing players turn off. Sound EFFECTS earn their place
because they are feedback — you register a mistake without looking at the
counter — but a loop is not feedback, it is just something to mute.

The realistic best case is "nobody minded it", in exchange for a licence, an
asset, bundle weight and ongoing taste decisions. The persisted `musicEnabled`
field stays in the settings model (harmless, and removing it would be a
migration for nothing), but there is no music toggle and no plan for one.
Revisit only if player feedback actually asks for it.

**Still open**: native (non-web) audio and haptics still need `expo-audio` /
`expo-haptics`; the service API is shaped so those drop in without call-site
changes.

### Push notifications

**What happened**: the toggle was persisted and synced and did nothing. Removed
2026-08-05. Service-worker `push` and `notificationclick` handlers were shipped as
inert groundwork, so a rollout is purely additive.

**Blocked on server work** (deliberately not done — it needs database changes):
VAPID keypair, a `push_subscriptions` table with row-level security, an opt-in
permission flow that never prompts on load, and a scheduled sender that prunes
dead endpoints. iOS additionally requires the app be installed to the home screen
first. Full plan in `five-star-gap-analysis.md` §4.

**Do not restore the toggle until the sender exists** — a notifications switch
with no notifications behind it is the exact problem this section documents.

### Journey card ("Journey — COMING SOON")

**What happened**: the home-menu Journey card advertised a progression
feature with two disabled buttons ("Journey map", "Journey locked") and a
"COMING SOON" badge — no screen, no data, no plan behind it. Removed
2026-08-06 (owner-approved UX batch) as a no-vaporware violation.
`apps/sudoku/src/components/homeHub/JourneyCard.tsx` was deleted outright and
its one call site in `MenuScreen.tsx` removed.

**Unlike the other entries in this section, this is not a "restore the exact
control" item.** The concept moved to `docs/next-steps-plan.md` (item 8,
"Journey = technique campaign") as a real, scoped project: a progression map
organized by solving technique — the sudoku.coach "Campaign" pattern, ~47
technique-gated chapters — powered by the existing 20-technique teaching
solver. Estimated ~2–3 weeks, needs design first. When it ships it replaces
this card with a real one; there is no shortcut that restores the old card
as-is, because the old card was never backed by anything.

## Variants

### Sudoku X (diagonals)

**Already half-present**: full UI metadata exists in
`apps/sudoku/src/ultimate/variants.ts` (name, icon, descriptions, and three
diagonal sub-types), and `VariantSelectScreen.tsx` filters out anything flagged
`comingSoon`, so the card is **hidden rather than missing**. It appears the moment
the flag flips.

**Status: DONE and live** (2026-08-05). Diagonal-aware generation with
uniqueness re-checked after every clue removal, rule enforcement, conflict
highlighting that distinguishes a diagonal clash, diagonal-aware win detection,
save round-trip, and its own clue ladder (34/30/27/24/22/20). The card is
unhidden. Sudoku X scores are deliberately excluded from the leaderboard.

**Update 2026-08-06 — the technique rater shipped (plan item #4).** rateX rates
X boards over 29 houses, and the Logic hint now teaches on X boards with
diagonal-aware wording (charging identical to classic, proven by test). Still
open: X FREE PLAY GENERATION remains clue-count based — generateRatedX exists
but has a multi-second tail at hard tiers, so wiring certified X difficulty
into live starts should go through pre-generated packs (the classic pattern),
not on-device generation. X tier names are also uncalibrated against classic
tiers of the same name. The sub-variant chooser stays removed.

**Also still `comingSoon`**: Killer Sudoku and the other variant entries in the
same file. Same rule applies — no card until the engine genuinely supports it.

## Difficulty honesty

**Status: DONE for Free Play** (2026-08-05). All six tiers certify a real
technique signature, and all 120 bundled Free Play puzzles are certified at the
tier they claim. Twenty techniques are implemented, through wings, alternating
chains, forcing chains and unique rectangles.

Deliberately not implemented and never claimed: Nishio, multi-colouring,
jellyfish, BUG+1.

**Two contract contradictions surfaced and need an owner decision** (both were
followed literally, because the fixed technique order is what stops ratings
drifting):
1. Section 7 orders quads (Expert) before simple colouring (Advanced), while
   section 6 rates colouring easier — so a puzzle offering both rates Expert.
2. Section 7 orders alternating chains (Ultimate) ahead of forcing chains
   (Fiendish), so any puzzle a chain can crack rates Ultimate. Fiendish is
   therefore a narrower band than the spec's prose implies.
Resolving either means bumping the contract to v1.1.

**RESOLVED (2026-08-05):** both contradictions were fixed by the contract's
v1.1 amendment (cheapest-tier-first solver order) and packs were re-certified.
See the amendment at the top of `ultimate_sudoku_difficulty_contract_v1_0.md`.

**Dailies are the constrained one.** Published dates must stay byte-identical
forever or production leaderboards break (there is a pinning test enforcing this).
Honest dailies therefore require a `policyVersion v2` that applies only from a
chosen cutoff date forward, leaving every existing date on v1. **The cutoff date
is an owner decision.**

**DECIDED (2026-08-05):** the owner approved regenerating **all** dailies —
past dates included — under `policyVersion v2`, rather than a forward-only
cutoff. The pinning test now guards the v2 bytes
(`packages/sudoku-core/tests/dailyPipelinePinning.test.ts`).

---

## Deferred by owner ruling (2026-08-06)

From a direct owner interview. Each item is deferred — not struck — with what
restoring it needs.

### Leaderboard "Around You" slice — SHELVED
The PRD 8.4 slice (your neighbors around your rank when signed in). The shipped
screen pins only your own row. **Needs**: a real window fetch (the neighbor-
slice capability already exists in `apps/sudoku/src/services/leaderboard.ts`
but is called with `window: 0`) plus a UI design for the slice below the top
rows.

### Daily replay personal best — DEFERRED
PRD 8.1 promised replays could improve a personal best shown separately from
the ranked result. Today the completion pipeline returns early on replay and
records nothing. **Needs**: local-only storage of best replay time per date
(the completion index stores only first completions) and a display slot next
to the ranked result on the Daily screen.

### Difficulty contract §5 — clarity metric enforcement — DEFERRED
The contract's clarity thresholds (D1–D3) are enforced nowhere, and
`forced_step_ratio` is not computed. **Needs**: compute `forced_step_ratio` in
the rating solver's metrics, then wire the per-tier clarity thresholds into
the pack/daily certification gates (or formally amend the contract to mark
section 5 informative-only). Until then nothing prevents a "rated correct,
feels awful" puzzle.

### Difficulty contract §10 — No-Hint leaderboard segmentation — DEFERRED
Hints are recorded and displayed per row but affect only the score penalty; a
hint-heavy run sits on the same board as a purist run. **Needs**: a filtered
view over `daily_runs` (`hints_used_count = 0` — the data is already in the
ranked views) and a board filter in the leaderboard UI.

### Difficulty contract §10 — Proof mode — DEFERRED
Per-placement technique justification with a compact proof trace. Nothing
player-facing exists; the rating solver's log is generation-time only.
**Needs**: a play mode that checks each placement against the allowed
techniques at the selected tier and stores a `TechniqueId` trace. Biggest
single item in this list; only worth it as a credibility feature.
