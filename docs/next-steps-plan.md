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

## 4. Technique rating for Sudoku X (~3–5 days)

Classic difficulty is now certified; X tiers are still clue-count-based, and the X board's Logic hint is disabled (the coach doesn't understand diagonals). One project fixes both: generalize the rating solver's house model (rows/cols/boxes → +2 diagonals). Singles/pairs/triples generalize nearly for free; fish and wings need care.

**Payoff:** X tiers become honest *and* the teaching hints light up on X boards.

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

## Suggested order

**Onboarding → achievements → archive cap** back-to-back (~5 days of work) forms a coherent "new players stay" release. Then technique rating for X as the next engine push. Native audio and push notifications stay parked until their prerequisites (store ambition / backend appetite) are real.
