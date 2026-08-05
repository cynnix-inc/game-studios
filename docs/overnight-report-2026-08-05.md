# Overnight report — 2026-08-05

**Branch:** `wip/overnight` · working tree clean
**Live on staging:** https://stage.sudoku.cynnix.com
**Build:** `entry-8b2fa647aa9e5c43a7e23528b5244df4` · deployment `https://f47a11ae.ultimate-sudoku-stage.pages.dev`
**Production:** untouched, still serving `entry-444ff460e60ab12c80163e715e2cb3e4`

> **Sections 1–10 describe the overnight pass.** A follow-up day of work closed
> the gaps that pass had only documented — all six difficulty tiers, Sudoku X,
> and sound. See **§11 Day two** at the end, which supersedes the earlier
> difficulty and skipped-work sections.

---

## 1. What to click first

Open https://stage.sudoku.cynnix.com. These are the visible changes, biggest first:

1. **Free Play → Expert.** Difficulty is real now. Every shipped Free Play puzzle is certified to require the techniques its label claims — an Expert board genuinely contains an X-Wing or Swordfish. Before this work, all 120 shipped puzzles were solvable by simple scanning, including every one in the Ultimate pack.
2. **Free Play → Sudoku X.** A second variant, fully playable: both diagonals must hold 1–9, they are tinted on the board, and a diagonal clash is flagged like any other.
3. **Press Hint** (with hint mode on Logic). It names the actual technique and explains what it means in plain English — twenty of them now — without telling you the answer.
4. **Turn your sound on.** Placement, mistake and win each have a sound, and the Settings screen has a working volume slider with a Test button.
5. **Finish a puzzle.** Winning looks like winning: amber trophy, your time, mistakes and hints. On a daily, **"Share result"** copies a spoiler-free block, Wordle-style.
6. **Install it.** On a phone browser you should get an "Install this game" hint; the app then runs fullscreen and still opens with no network.

The home screen also shows your daily streak now, once you have one.

---

## 2. Verification evidence

Final state, covering the overnight pass and the day-two work in §11:

| Check | Result |
|---|---|
| `turbo test typecheck lint` | **17/17 tasks pass** |
| App test suite | 59 suites, **595 tests** pass (was 30 suites / 111 at branch point) |
| Engine test suite | 28 suites, **263 tests** pass |
| MVP gate suite | 20 suites, 61 tests pass |
| Daily puzzle integrity | **All 401 shipped dailies byte-identical**, verified by SHA-256 against a pre-work snapshot and by a pinning test |
| Visual baselines | 41/41 regenerated for this machine, stable on a re-run |
| Playwright e2e | 78 passed, 1 known flake (times out only under 16-way parallel load; 3/3 in isolation) |
| PWA e2e | 5/5 (manifest, service worker activation, offline shell, install hint) |
| Staging entry hash | matches local build exactly |
| Live smoke test | menu loads, service worker registers, daily starts, digits enter, timer ticks, **zero console errors, page errors or failed requests** |

---

## 3. The review: 57 confirmed bugs, 56 fixed

An adversarial pass (independent finders per subsystem, then skeptical verifiers who tried to refute each claim) confirmed 57 real bugs: **7 critical, 28 major, 22 minor**.

### The seven critical ones — all fixed

These were quietly losing player data:

1. **Offline-queued daily scores could be erased.** The pending-score queue was synced to the cloud as one blob with last-writer-wins, so a newer empty cloud copy wiped scores waiting to be submitted. The queue is now merged by union on submission id and can never be blanket-replaced.
2. **Closing the app within ~10 seconds of winning lost the ranked score permanently.** Completion was recorded before the score was queued. The submission is now enqueued first and survives a tab close at any moment.
3. **Signing out left your data for the next account.** The next person to sign in on that device absorbed the previous user's saves, stats and queued scores. Account-scoped data is now cleared on sign-out, and sign-out works offline instead of silently failing.
4. **A flush race erased scores enqueued mid-flush.** The queue write-back is now re-read under a lock and deletes only what it actually sent.
5. **Guest and archive scores were rejected forever and poisoned the retry queue** — the client disagreed with the server about which dates are rankable. The client now matches the server, and permanently-rejected entries leave the queue.
6. **Corrupt or blocked storage stranded the app on the splash screen forever.** Every boot step now degrades to safe defaults; nothing can prevent reaching a playable menu.
7. **A closed pause menu stayed keyboard-reachable**, so tabbing could hit an invisible "Restart" and wipe your progress.

### The one not fixed

**A wrong-but-plausible entry costs a life with no indication which cell was wrong.** Every honest fix changes visible game behaviour — either mark mismatched entries red (which reveals wrongness permanently and changes difficulty) or leave it. That is a design decision, not a bug fix, so it is yours to make.

---

## 4. Difficulty is now partly honest — and here is the part that isn't

**Before tonight, difficulty selection was cosmetic.** Every puzzle at every tier — Novice through Ultimate, dailies and Free Play alike — was solvable using nothing but naked and hidden singles, because the generator only kept removing clues while a *singles-only* solver could still finish. "Fiendish (Logic Warrior)" and "Novice (Warm-Up)" differed only in how many digits were withheld.

**What now exists:** a technique-rating solver implementing naked pairs, hidden pairs, naked triples, hidden triples, pointing pairs and box-line reduction on top of singles, in the contract's fixed priority order with deterministic tie-breaks, plus a `generateRatedFreePlay` entry point that produces unique-solution puzzles with an honest rating attached.

**What it honestly guarantees:**

- **Novice, Skilled, Advanced** — the puzzle is solvable using only that tier's allowed techniques *and* genuinely requires at least one signature technique of that tier. These labels now mean something verifiable.
- **Expert, Fiendish, Ultimate** — **no signature is claimed.** X-Wing, Swordfish, wings and chains are not implemented, and I did not pretend otherwise. These report an honest floor ("harder than Advanced") and remain separated only by clue count. That is a real improvement over singles-with-fewer-clues, but it is **not** full compliance with the difficulty contract.

**Important scope limit:** this is the engine capability. **The puzzles currently shipping are unchanged** — the dailies and bundled Free Play packs on disk are still the old singles-solvable ones. Wiring the new generator into the content pipeline is the next step and is deliberately not done, because of the rule below.

### Daily integrity held

Daily puzzles for existing dates are byte-identical — verified two ways: SHA-256 of all 401 files before and after, and a new pinning test that replays the exact daily pipeline (date → seed → generator) and asserts it still reproduces the shipped puzzles. `generateContractGated`, the function dailies depend on, was not modified and now carries a do-not-modify comment naming the dependency.

**Consequence you should know:** making dailies honestly-rated *cannot* be done in place. Published dates must stay identical or production leaderboards break. It needs a `policyVersion v2` cutoff that applies only to future dates. That is your call, not something to do unattended.

---

## 5. Also fixed

- **Streaks were wrong in both directions** — completing today's daily never incremented your streak, while playing archive days *did* inflate it, contradicting the on-screen promise that archive play doesn't count. Both fixed, with the streak now computed from one shared model so the home and daily screens can never disagree.
- **Leaderboard** showed raw seconds ("Score 312s") instead of m:ss, and players ranked 26–100 could never see their own row or rank.
- **Accessibility** — grid cells never announced their contents, making the board unreadable to a screen reader; overlays had no focus management. Cells now announce row, column, value, notes and given state.
- **Robustness** — stale daily responses could overwrite an in-progress board mid-game; opening the daily screen caused a network stampede; a hung magic-link request locked the sign-in dialog with every dismiss control disabled.
- **Hints** bypassed undo/redo bookkeeping, so redo could overwrite a hint you paid for. The Logic hint also used to state the exact answer while charging a quarter of what the reveal costs.

## 6. Vaporware removed

Sound, Music, Haptics and Push Notification toggles were fully persisted and cloud-synced, and **controlled nothing** — no audio library is even installed. They are removed from both Settings and the in-game drawer. The stored fields are left untouched so the controls can return unchanged the day there is real behaviour behind them. Wiring real audio needs a runtime dependency and sound assets — a decision for you.

---

## 7. Attempted and deliberately skipped

**Sudoku X — skipped, no card added.** It needs generation with uniqueness, rule enforcement, conflict highlighting and its own difficulty handling, all landing in `GameScreen.tsx` and the engine — the exact files the completion-UX work was rewriting. Merging two rewrites of a 1,900-line screen unattended was the most likely way to turn a green build red. Per the working agreement, no second "Coming Soon" card exists.

**Push notifications — groundwork only, as instructed.** The service worker carries inert `push` and `notificationclick` handlers so a future rollout is purely additive. Everything still required server-side is written up in [five-star-gap-analysis.md](five-star-gap-analysis.md) §4: VAPID keys, a subscription table with row-level security, an opt-in permission flow (never prompt on load), a scheduled sender that prunes dead endpoints, and the iOS constraint that web push requires home-screen installation first.

---

## 8. Test-suite housekeeping

The Playwright specs had drifted badly **before** this branch — verified against git history, not assumed:

- Free Play has routed through a variant-selection screen since 2025-12-29, but specs still clicked straight through to difficulty.
- The ladder became Novice…Ultimate yesterday; specs still clicked "Easy".
- Zen Mode moved from a Settings switch to a Free Play mode yesterday; a spec still asserted the old switch.
- Midnight Focus replaced glassmorphism with opaque cards yesterday; a spec still asserted translucency.

Two harness bugs also made e2e impossible to run on this machine at all: the server spawned corepack in a way Node has refused since the CVE-2024-27980 fix, and Playwright 1.57 wants a Chromium build this machine doesn't have (added an opt-in `PLAYWRIGHT_CHROMIUM_EXECUTABLE` override; unset, including in CI, nothing changes).

**Visual baselines:** the committed set was macOS-only (`-darwin`), so Windows could never compare against it. A full 41-snapshot `-win32` set is now committed and verified stable. The stale `-darwin` files are left in place since they can't be regenerated here — drop or refresh them on a Mac.

**One unresolved failure, now diagnosed and fixed — see §11.7.** The menu
theme-matrix asserted the "Game in Progress" hover tooltip renders above its
button and it measured below. This was flagged here as unproven rather than
guessed at; the follow-up traced it, and the ScrollView was **not** the cause.

---

## 9. One commit on this branch is not mine

`132b88c fix(edge): add Deno.serve entrypoint to all three functions` is authored by you (neil@cynnix.com, 01:22 tonight) and sits between my first and second commits. It edits `supabase/functions/{submit-score,track-event,upsert-save}/index.ts` plus a test type declaration.

I left it exactly as-is. Two things worth knowing:

- **Nothing was deployed to Supabase.** I only ran `wrangler pages deploy` for the web build; edge functions deploy separately through the Supabase CLI. So those source changes are committed but not live — deploying them is your call.
- The full suite is green **with** that commit included, so it isn't breaking anything here.

## 10. Ranked gap list for your morning decision

Full reasoning in [five-star-gap-analysis.md](five-star-gap-analysis.md). Tier 1 items 1–4 were all **implemented tonight**. What remains, ranked:

| Gap | Impact | Effort | Note |
|---|---|---|---|
| Sound & haptics, actually wired | Med-High | ~2-3d | Needs a runtime dependency + assets |
| Onboarding / first-run | Med-High | ~2d | We have none; this is where first-session players are lost |
| Real achievements | Medium | ~2-3d | Real ones only — first win, 7-day streak, no-hint solve |
| Expert-tier techniques (X-Wing, chains) | Medium | ~3-5d | Closes the honesty gap in §4 |
| Technique curriculum / practice mode | High ceiling | ~5d+ | The Good Sudoku moat, unowned on the web |
| Lift the 30-day archive cap | Medium | ~0.5d | 13 months of puzzles already ship; it's one constant |
| Second/third themes | Medium | ~1d each | Token system genuinely supports it |
| Push notifications | Medium | ~2d + backend | Blocked on database work |

**The strategic note:** Good-Sudoku-quality teaching does not exist on web or Android, and nobody in this category does a Wordle-style share. Tonight put the first real piece of both on staging.

---

# 11. Day two — the gaps are closed, not just documented

The overnight pass removed dead controls and documented what they needed. The correct objection was that documenting a gap is not closing it. This section covers the follow-up work, which closed all four.

**Staging build:** `entry-ffdd21499381e7dffe6cf8b6b4996d6b`
**Verified:** 589 app tests (58 suites) + 263 engine tests, typecheck and lint clean, all 401 dailies still byte-identical, live smoke test with zero console errors, page errors or failed requests.

## 11.1 Difficulty — all six tiers now mean something

Every tier certifies a real technique signature. None is left on an "honest floor". What each label now promises:

| Tier | Guarantee |
|---|---|
| Novice | Singles only, and at least one step is a full house or hidden single, so it is never a monotonous run of naked singles |
| Skilled | Nothing harder than pairs and box/line, and at least one step genuinely is one |
| Advanced | Nothing harder than triples and simple colouring, with a real triple or colour chain |
| Expert | Contains an actual X-Wing or Swordfish |
| Fiendish | Contains a real XY-Wing, XYZ-Wing, W-Wing or forcing chain |
| Ultimate | Contains a real alternating inference chain or unique rectangle |

Every tier, every time: exactly one solution, every clue matches it, no guessing anywhere in the solve, and the rating reproduces from the puzzle alone.

**Techniques deliberately NOT built, and never claimed:** Nishio (it would only run after alternating chains and unique rectangles both failed, buying almost no certification for real generation cost — chains certify Ultimate 24/24 alone), multi-colouring, jellyfish, BUG+1. `backtracking_used` is structurally false, not merely reported false.

### The measurement that mattered

Certifying the engine was not the same as shipping honest puzzles. When the regenerated packs were measured against the solver, **all 120 shipped Free Play puzzles rated Novice — including all 20 in the Ultimate pack**, which averaged 24.6 clues but were solvable by simple scanning. The engine had been able to certify difficulty for two commits while every puzzle a player actually received was still the old one.

All 120 are now certified at the tier they claim. A puzzle is written only when the engine reports the tier gate satisfied, re-rating it **alone with no tier cap** reproduces exactly that tier plus one of its signature techniques, the solution contract passes, and proving uniqueness stays inside a search budget. Anything else is dropped, and a tier that cannot fill its quota **fails the build** rather than shipping a short or mislabelled pack.

Certification rates: Novice/Skilled/Advanced 20/20, Expert 20/25, Ultimate 20/26, Fiendish 20/82. Packs are 46,689 bytes — 5 bytes smaller than before.

Puzzle selection was reordered so the tier word on screen is always true: a certified puzzle the player has already seen now outranks a fresh puzzle of unknown difficulty.

### Two contract contradictions found — both need YOUR decision

Both were followed literally rather than quietly "fixed", because the fixed technique order is the entire mechanism that stops ratings drifting.

1. **Section 7 orders quads (Expert) before simple colouring (Advanced)**, while section 6 rates colouring as easier. A puzzle offering both is rated by the quad and lands in Expert.
2. **Section 7 orders alternating chains (Ultimate) ahead of forcing chains (Fiendish).** So any puzzle a chain can crack rates Ultimate, and Fiendish in practice means "needs a wing or forcing chain, and never needs a chain" — a narrower band than the spec's prose implies.

Changing either is a contract revision (bump to v1.1), not a code fix.

### Dailies remain frozen — still your call

Published dates must stay byte-identical or production leaderboards break, and a pinning test enforces it. Honest dailies need a `policyVersion v2` applying only from a chosen cutoff date forward. **The cutoff date is the decision needed.**

## 11.2 Sudoku X — playable, card unhidden

Live on staging: the board generates in 177ms, diagonals are tinted, conflicts on a diagonal are flagged like any other, and a diagonal cell announces itself to screen readers ("…on the top-left to bottom-right diagonal").

The test that proved win detection is genuinely right uses a valid **classic** solution grid whose diagonal repeats a digit: classic declares a win, Sudoku X correctly refuses. The old check would have falsely won.

Claims removed rather than added, before shipping:

- **The sub-variant chooser is gone.** Metadata advertised single-diagonal, double-diagonal and diagonal-windoku; the engine implements only the standard both-diagonals rule, so two of three options would have silently played as the third. The type no longer permits that chooser to be rebuilt by accident.
- **Classic's grid-size options trimmed to 9x9** for the same reason — the UI was not lying (static text, not a picker) but the metadata was.
- **The Logic hint is disabled on Sudoku X and charges nothing.** The technique coach reasons only over rows, columns and boxes; on a diagonal board it would confidently explain a step for a different puzzle. Direct and Assist work, and Assist uses diagonal-aware candidates so it cannot walk a player into a mistake.
- **Difficulty copy states plainly** that X tiers are set by clue count, not technique, and that X Expert is not Classic Expert. X uses its own ladder (34/30/27/24/22/20) — classic's counts would make X puzzles near-trivial, because the diagonals buy 5–6 clues of extra constraint.

Sudoku X scores never reach the leaderboard: variant runs were already unreachable from the ranked path via two indirect facts, so a direct `variant !== 'classic'` guard was added that survives a navigation change.

**Honest limit:** X tiers are clue-count based, not technique-certified. The separation is measured (98% of Novice puzzles fall to singles alone versus 0% of Ultimate) but it is a claim about the spread, not a promise about any single puzzle. A technique rater for the variant is its own project.

## 11.3 Sound and haptics — real, with music honestly withheld

Web Audio synthesis and `navigator.vibrate`: **no runtime dependency and no audio assets to license.** A soft tap on placement, a low falling tone on a mistake, a short rising arpeggio on a win. The Settings controls are back for exactly what works, with a volume slider and a Test button.

- **Music is NOT restored.** A synthesized loop would be an unpleasant droning pad — the same vaporware wearing a different hat. It needs a real licensed loop (roughly 30–60 seconds). The persisted field is untouched, so the toggle returns with zero migration once an asset exists. **This is the one item still needing you.**
- **Haptics are Android-Chrome-only on web.** iOS Safari has no vibration API and desktops have no hardware, so the row hides itself there rather than showing a dead switch.
- **Sound defaults to on**, because the persisted default already was. Existing players get sound on their next visit without opting in. Changing that is one line if you would rather it be off until asked.

Feedback is driven by diffing the board state around the input call, not by watching the mistake counter — otherwise restoring a saved game would play a mistake sound on load.

## 11.4 Hints now teach twenty techniques, not nine

The Logic hint explains every technique the solver implements, in plain English that teaches the pattern rather than restating its name. The anti-leak mechanism is preserved and extended: placement explanations contain **no digits at all**, enforced by test, so a hint can never state the answer.

Techniques the engine does not implement are **named explicitly** in the "cannot help" message rather than being silently absent.

Sample of the shipped copy:

> **X-Wing** — 7 has only two possible squares left in each of two rows, and in both rows those squares sit in the same two columns. Between them the two rows must use 7 up inside those columns, so 7 can be crossed off every other square of both columns.

> **Unique rectangle** — four squares at the corners of a rectangle, spanning two rows, two columns and two boxes and all able to take the same two values, would leave the puzzle with two answers: you could swap that pair around the corners either way and both would be legal. This puzzle has exactly one answer, so the corners can never all come down to just that pair.

Hint tests went from about 39 to 189.

**Honest limit:** copy for naked/hidden quads, all three unique-rectangle types, simple colouring's trap form and the forcing chain's placing form was verified against the solver's source rather than against a live board — those steps did not occur on the 27 seeded boards probed. The note grammar matches the confirmed cases, but no real board exercised them.

**Spelling:** the copy uses "colouring", matching the engine's own docs. Change it if the product should read American.

## 11.5 A multi-second startup freeze, found and fixed

Not on any list — found while regenerating packs. `buildBundledPacks()` ran a backtracking uniqueness solve over all 120 bundled puzzles **at module import**: roughly 8.2 seconds of blocking work with the old packs, and 14.9 seconds with certified ones, measured on a laptop. Module init is now shape validation only (~3ms); soundness is a build-time gate plus a fast per-selection check (0.4–17ms). The app test suite dropped from ~100s to ~16s as a side effect.

## 11.6 What still needs you

| Item | Why it needs you |
|---|---|
| **Background music** | Needs a licensed 30–60s loop. Everything else is ready. |
| **Daily difficulty cutoff date** | Existing dates can never change; honest dailies need a v2 policy starting from a date you choose. |
| **Two contract contradictions** (§11.1) | Reordering techniques is a spec revision, not a code fix. |
| **Sound defaulting to on** | One line to change if you would rather it be off until asked. |
| **Native audio and haptics** | Needs `expo-audio` / `expo-haptics`; web needed neither. |
| **Push notifications** | Still blocked on server work — plan unchanged in the gap analysis. |


## 11.7 The tooltip failure, diagnosed — and the ScrollView was innocent

§8 left one e2e failure explicitly undiagnosed rather than guessing at it. It is
now traced and fixed.

**Cause.** The home-screen "Game in Progress" hover tooltip used
`position: fixed` with coordinates from `measureInWindow`, on the assumption
that fixed resolves against the viewport. It does not when an ancestor
establishes a containing block — `transform`, `filter`, `backdrop-filter`,
`perspective`, `contain` and some `will-change` values all do. `MakeCard` has
carried `backdrop-filter: blur(24px)` since **2025-12-30**, eight months before
this branch, so the card had been capturing the tooltip all along.

Measured on staging: the anchor sat at y=477.5 and the tooltip was correctly
told `top: 475.5px`, but rendered at **y=929.5, x=1219** — roughly 450px low and
400px right. A long-standing, user-visible bug, not an overnight regression. The
MenuScreen ScrollView added for short viewports also creates a containing block
(an identity `transform`), but it sits *further up* the tree than the card, and
`position: fixed` resolves against the nearest one — so removing it would have
changed nothing.

**Fix.** The fixed-position path was deleted rather than compensated for.
Rebasing coordinates onto the capturing ancestor got within 26px but never
landed exactly, and any such approach stays hostage to which ancestor happens to
capture — one future style change re-breaks it. The card already sets
`overflow: visible` specifically so a tooltip can escape its bounds, so the
in-card absolute path (already shipping as the native fallback) needs no
measurement and cannot drift. Net −25 lines.

**Verification.** The 16 menu theme-matrix tests assert
`tooltip bottom <= button top + 2` across every theme and card state; all pass
against a build from this source, having failed before the change. Full e2e is
78 passed with 1 known flake ("game menu opens and closes" times out under
16-way parallel load; 3/3 in isolation) — left as-is rather than papered over.

Visual baselines were regenerated: the Settings screen gained the Sound &
Haptics card and the Free Play packs were rebuilt, so those snapshots were
legitimately stale.

**Staging build is now `entry-8b2fa647aa9e5c43a7e23528b5244df4`.**


## 11.8 The same bug, found by sweeping instead of waiting

After fixing the home-screen tooltip, a sweep for the same pattern found one
other `position: fixed` element: the in-game menu's help tooltips, the "i" icons
next to Auto-advance, Highlights and the rest. It had the same defect, and the
menu drawer's animated transform was the capturing ancestor this time.

Measured against a real build: the icon's bottom edge sat at y=333, so the
tooltip asked for y=339 and rendered at **y=577, x=519** instead of x=214.
Tapping a help icon put its explanation 238px away, over unrelated controls.

This one could not take the same fix. The comment in place explains that it was
moved to `position: fixed` precisely because `MakeCard`'s `overflow: hidden` was
clipping the start of every sentence, so plain absolute positioning is not an
option.

Instead of guessing which ancestor captured it, it now asks the browser where
the tooltip actually landed and corrects the difference. That converges in one
pass, is a no-op when nothing captures the element, and survives anyone adding a
filter or animation anywhere in the tree later. Verified on the deployed build:
top is exactly 339, left 214.

**No third instance exists** — those were the only two `position: fixed` uses in
the app.
