# Ultimate Sudoku — five-star gap analysis

> **Status note (updated after day two).** Tier 1 items 1–4 shipped, and so did
> three Tier 2/3 items: sound & haptics (#5, music excepted), Sudoku X, and the
> full six-tier difficulty ladder (#12). §5 below described difficulty as
> half-finished; that is now superseded — every tier certifies a real technique
> signature. See §11 of `overnight-report-2026-08-05.md` for what shipped and
> what still needs a decision from Neil.

**Date:** 2026-08-05 · **Branch:** `wip/overnight` · **Compared against:** Sudoku.com (Easybrain), NYT Sudoku, Good Sudoku (Zach Gage)

The question this document answers: *what is missing before this is a game people come back to every day?*

Every claim about our own app is traced to code. Every claim about a competitor is from a public source; anything that could not be confirmed is marked UNVERIFIED rather than guessed. Nothing here is aspirational marketing — where we currently promise something we do not deliver, it is called out as a defect, not a feature.

---

## 1. Where we actually stand

| Feature | Status today | Evidence |
|---|---|---|
| Themes (token-based) | **Solid** — 4 complete themes, ~45 tokens, adding a 5th is one object | `apps/sudoku/src/theme/makeTheme.ts` |
| Daily archive | **Works**, capped to 30 days by product choice (13 months of puzzles already ship) | `dailyCalendarModel.ts:92`, `public/puzzles/daily/daily/` |
| Streaks | **Computed but hidden** — only on the Daily screen; home card hard-codes 0 | `DailyChallengesScreen.tsx:131`, `MenuScreen.tsx:187` |
| Hints | **One technique deep** — naked singles only, two canned explanation strings | `usePlayerStore.ts:853-935` |
| Win moment | **No celebration at all** — shared static modal for win and loss | `GameScreen.tsx:726-820` |
| PWA / offline | **Manifest claims "works offline"; there was no service worker** | `manifest.webmanifest`, addressed tonight |
| Sharing | **Absent** — zero share/clipboard code in the app | grep: no matches |
| Onboarding | **Absent** — boots straight to the menu | `UltimateNavState.ts:37` |
| Achievements | **Absent** | — |
| Sound & haptics | **Placebo toggles** — persisted, synced, control nothing | `settingsModel.ts:60-68`; no audio/haptics library in the app |
| Difficulty ladder | **Labels were cosmetic** — every tier was singles-solvable | `techniqueSolver/subset.ts`, addressed tonight |

Two of those rows were outright broken promises to the player: the manifest advertised offline play that could not work, and four settings toggles pretended to control sound, music, haptics, and notifications. Both are fixed tonight — offline by building it, the toggles by removing what we do not deliver.

## 2. What the competition actually does

**Sudoku.com** is the mass-market leader (4.8★, ~1.8M ratings) and wins on *content volume*: daily challenge trophies, seasonal events with exclusive medals, a trophy cabinet, tournaments, Killer Sudoku. Its teaching is shallow (hints reveal digits) and its difficulty ladder is inflated — an independent technique analysis found Easy/Medium/Hard are all solvable by scanning alone, and even "Extreme" tops out at intermediate techniques. Its dominant complaint, by a wide margin, is ad disruption.

**NYT Sudoku** wins on *ritual and trust*. Three puzzles a day, streaks, no ads, prestige brand. But Sudoku is a supporting act inside the NYT Games bundle — no teaching, no events, no sharing, three fixed difficulties. Its ladder is more honest per step than Sudoku.com's but stops at intermediate. Its real retention engine is that people open the app for Wordle and play Sudoku while they are there.

**Good Sudoku** is the teaching benchmark and the most instructive comparison for us. Its hint system reads your board *and your notes*, infers what you already know, then shows the next logical step **and names the technique behind it**. It has a practice section that teaches techniques individually and tracks which ones you have learned. Each difficulty tier lists the techniques it requires before you start — the most honest ladder of the three. It is also Apple-only, has 4.2★ largely because of crashes and lost saves, and has not been updated much since Gage moved to Puzzmo.

**The strategic reading:** Good-Sudoku-quality teaching does not exist on web or Android. Nobody does a Wordle-style sudoku result share. Reliability plus no ad abuse is, by itself, a differentiator against the market leader. Our live web URL is a real wedge against the best-designed competitor, which cannot be played in a browser at all.

## 3. Gap ranking — impact vs effort

Ordered by what earns the next return visit per unit of work. "Effort" is engineering days at this codebase's current state.

### Tier 1 — do these next (high impact, low effort)

| # | Gap | Impact | Effort | Recommendation |
|---|---|---|---|---|
| 1 | **Streak surfaced where players see it** (home card, win screen) | High | ~0.5d | The model already exists and is already correct after tonight's fixes — it is simply not displayed on the two screens that matter. Cheapest retention win available. |
| 2 | **Wordle-style shareable daily result** | High | ~1d | Nobody in this category has it. Emoji grid + time + streak, copy button on the completion screen. Pure organic acquisition, no backend. |
| 3 | **Real win celebration** | Medium-High | ~0.5d | Currently a static modal identical to the loss state. Amber celebration honoring `prefers-reduced-motion`, plus score/best-time/streak context. |
| 4 | **Hint explanations that name the technique** | High | ~1-2d | Now unblocked: tonight's technique solver can identify pairs, triples, and box-line reduction. Naming the technique the player just used is the first real step toward Good Sudoku's teaching, at a fraction of the cost. |

### Tier 2 — high impact, real effort (Neil's call)

| # | Gap | Impact | Effort | Recommendation |
|---|---|---|---|---|
| 5 | ~~**Sound & haptics, actually wired**~~ | — | **DONE** | Shipped 2026-08-05 with no runtime dependency and no audio assets (Web Audio synthesis + `navigator.vibrate`). **Music was decided against**, not deferred — see `sudoku-future-work.md`. Native audio/haptics remain open. |
| 6 | **Onboarding / first-run** | Medium-High | ~2d | We have none. A short how-to-play for genuine beginners plus a "what makes this different" pass. Highest impact on first-session retention, which is where most players are lost. |
| 7 | **Real achievements** | Medium | ~2-3d | Must be *real* ones (first win, 7-day streak, no-hint solve, each difficulty beaten) with local tracking — not a badge wall of nothing. Sudoku.com's trophy cabinet is a genuine retention driver. |
| 8 | **Technique curriculum / practice mode** | High ceiling | ~5d+ | The Good Sudoku moat, and unowned on web. Only worth starting once hint explanations (#4) prove the solver's teaching output is good. |

### Tier 3 — worth doing, not urgent

| # | Gap | Impact | Effort | Recommendation |
|---|---|---|---|---|
| 9 | **Lift the 30-day archive cap** | Medium | ~0.5d | 13 months of puzzles already ship with the site. This is a product choice, not a technical limit — one constant. |
| 10 | **Second and third themes** (Paper & Study, Neon Depth) | Medium | ~1d each | The token system genuinely supports this. Caveat: a few screens bypass tokens with hardcoded difficulty-badge colors and need cleaning first. |
| 11 | **Push notifications (daily reminder)** | Medium | ~2d + backend | Blocked on database work — see the concrete plan in §4. The service-worker groundwork landed tonight. |
| 12 | **Expert-tier techniques in the solver** (X-Wing, Swordfish, wings, chains) | Medium | ~3-5d | Tonight's solver honestly covers through triples and box-line. Expert/Fiendish/Ultimate remain labels the solver cannot yet fully justify — §5 is explicit about this. |

## 4. Push notifications — what a rollout actually needs

Tonight's service worker includes inert `push` and `notificationclick` handlers, so the client side is ready. The rest requires database changes that were out of scope overnight:

1. **VAPID key pair** — generated once, public key shipped to the client, private key held server-side as a secret.
2. **Subscription table** — a Supabase table storing `(user_id or device_id, endpoint, p256dh, auth, created_at, revoked_at)`, with row-level security so a device can only write its own row. Endpoints expire and must be pruned on 404/410 responses from the push service.
3. **Permission UX** — never prompt on first load. Ask only after a player has completed at least one daily, and only once; a declined prompt must never be re-asked by us.
4. **Daily reminder sender** — a scheduled function that, per user timezone offset, sends "today's puzzle is live" to subscribers who have not yet completed that day's puzzle. This needs the completion state server-side, which today is local-only.
5. **iOS caveat** — web push on iOS requires the app to be installed to the home screen first. The install hint shipped tonight is a prerequisite, not a nice-to-have.

**Honest assessment:** the sequencing is #11 after #6 (onboarding). Notifications to players who have not yet formed a habit mostly generate uninstalls.

## 5. The honesty problem we fixed, and the one that remains

Before tonight, difficulty selection was cosmetic. Every puzzle at every tier — Novice through Ultimate, dailies and Free Play alike — was solvable using only naked and hidden singles, because the generator gated puzzle construction on a solver that knew nothing else. "Fiendish (Logic Warrior)" and "Novice (Warm-Up)" differed only in how many digits were withheld.

Tonight's technique solver implements naked pairs, hidden pairs, naked triples, hidden triples, pointing pairs, and box-line reduction on top of singles, with the contract's fixed priority order — so Skilled and Advanced now mean something specific and verifiable.

**What remains dishonest:** Expert, Fiendish, and Ultimate are defined by the difficulty contract in terms of X-Wing, Swordfish, XY-Wing, and chain techniques that the solver still does not implement. Those puzzles are now rated by the hardest technique we *can* detect, which is a real improvement over "singles with fewer clues," but the top three labels still promise more than the solver can prove. Gap #12 closes this. Until then the tier names are locked design decisions and the report to Neil states this limitation plainly rather than papering over it.

## 6. The one-sentence version

We are further ahead on reliability and design tokens than the feature list suggests, and further behind on *reasons to come back tomorrow* — the four Tier 1 items are roughly three days of work and would close most of that gap, while the genuine long-term moat is teaching, which no competitor offers on the web.
