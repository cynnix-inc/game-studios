# Sudoku — Future Work (Post-v1.1 MVP)

Last updated: 2025-12-22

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

**Status**: sound effects and haptics are being built (web-native: Web Audio API
for tones, `navigator.vibrate` for haptics — no runtime dependency, no audio
assets). **Music is NOT covered** — a synthesized loop would be unpleasant, so
real background music still needs a licensed audio asset and an owner decision.
Native (non-web) audio and haptics also still need `expo-audio` / `expo-haptics`.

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

## Variants

### Sudoku X (diagonals)

**Already half-present**: full UI metadata exists in
`apps/sudoku/src/ultimate/variants.ts` (name, icon, descriptions, and three
diagonal sub-types), and `VariantSelectScreen.tsx` filters out anything flagged
`comingSoon`, so the card is **hidden rather than missing**. It appears the moment
the flag flips.

**Needs**: diagonal-aware generation with unique-solution enforcement, diagonal
rule enforcement and conflict highlighting in the grid, its own difficulty
handling (diagonals add constraints, so clue counts differ from classic), and
tests. Status: in progress 2026-08-05.

**Also still `comingSoon`**: Killer Sudoku and the other variant entries in the
same file. Same rule applies — no card until the engine genuinely supports it.

## Difficulty honesty

The technique-rating solver currently implements through triples and box-line
reduction, so **Novice, Skilled and Advanced are certifiable** while **Expert,
Fiendish and Ultimate are not** — they report an honest "harder than Advanced"
floor and are otherwise separated only by clue count.

**To finish**, in dependency order:
1. Expert: X-Wing, Swordfish, naked/hidden quads, simple colouring.
2. Fiendish: XY-Wing, XYZ-Wing, forcing chains.
3. Ultimate: AIC, unique rectangle, Nishio.
Each id gets added to `IMPLEMENTED_TECHNIQUE_IDS` in
`packages/sudoku-core/src/engine/techniqueSolver/contract.ts`, which unlocks that
tier's certification automatically.

**Then the content has to actually use it**: Free Play packs regenerate through
`generateRatedFreePlay` (safe — no leaderboard impact).

**Dailies are the constrained one.** Published dates must stay byte-identical
forever or production leaderboards break (there is a pinning test enforcing this).
Honest dailies therefore require a `policyVersion v2` that applies only from a
chosen cutoff date forward, leaving every existing date on v1. **The cutoff date
is an owner decision.**
