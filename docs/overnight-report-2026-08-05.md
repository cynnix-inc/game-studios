# Overnight report — 2026-08-05

**Branch:** `wip/overnight` (5 commits, working tree clean)
**Live on staging:** https://stage.sudoku.cynnix.com
**Build:** `entry-36fa6c75bfecee2b6791252980ef9f22` · deployment `https://365ccde2.ultimate-sudoku-stage.pages.dev`
**Production:** untouched, still serving `entry-444ff460e60ab12c80163e715e2cb3e4`

---

## 1. What to click first

Open https://stage.sudoku.cynnix.com and try these four things — they are the visible changes:

1. **Start a daily, then press Hint** (with hint mode on Logic). It now names the actual technique — "Naked pair", "Pointing pair", "Box-line reduction" — and explains what it means in a sentence, without telling you the answer.
2. **Finish a puzzle.** Winning now looks like winning: amber trophy, your time, mistakes and hints. Losing still looks clearly different.
3. **On a finished daily, press "Share result"** — copies a spoiler-free block you could paste anywhere, Wordle-style.
4. **Install it.** On a phone browser you should get an "Install this game" hint; the app then runs fullscreen and still opens with no network.

The home screen also shows your daily streak now, once you have one.

---

## 2. Verification evidence

| Check | Result |
|---|---|
| `turbo test typecheck` | 10/10 tasks pass |
| App test suite | 51 suites, **308 tests** pass (was 30 suites / 111 at branch point) |
| MVP gate suite | 20 suites, 61 tests pass |
| Daily puzzle integrity | **All 401 shipped dailies byte-identical**, verified by SHA-256 against a pre-work snapshot |
| Visual baselines | 41/41 regenerated for this machine, stable on a second run |
| PWA e2e | 5/5 (manifest, service worker activation, offline shell, install hint) |
| Staging entry hash | matches local build exactly |
| Live smoke test | menu loads, service worker registers, daily starts, digits enter, timer ticks 00:00→00:12, **zero console errors, page errors or failed requests** |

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

**One unresolved failure, not diagnosed:** the menu theme-matrix asserts the "Game in Progress" hover tooltip renders fully above its button; it now measures below. Whether the new MenuScreen ScrollView (added to fix clipping on short viewports) causes this is **unproven in both directions** — I ran out of confident ways to test it without guessing, so it is flagged rather than explained away. It affects a desktop hover tooltip only.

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
