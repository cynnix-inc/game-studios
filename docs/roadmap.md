# Ultimate Sudoku roadmap

Updated December 14, 2026 · [Changes](changelog.md)

Keep the core game, offline play and teaching free of ads. Start on the web. Serve beginners who want a first success and experienced players who want to master harder techniques. Preserve the five variants, the Novice through Ultimate tiers and the existing visual identity.

## 1. Verify v2 on staging

The [local v2 build](changelog.md) includes Free Play, Daily, Journey, weekly challenges, achievements, artwork and account recovery. Keep production unchanged until Neil has reviewed the same export on staging.

- Follow the [release checks](deploy-cloudflare.md#v2-review-and-account-saves). Verify the database migration, real sign-in, offline conflict recovery, leaderboard submission and account changes using test players.
- On physical iPhone and Android devices, try small screens and landscape, enlarged notes, expanded hints, screen readers and offline reopen. Check keyboard-only play on desktop.

## 2. Observe real play

Check whether players find Journey, resume their other boards, understand Weekly medals and know how to recover a conflicting save. Track independent technique use only when a player demonstrates it. Keep individual game history and new puzzle types out of this release.

## 3. Test the market

Recruit 100 new web players who start a board, split by referral source. Count first finishes, returns on days 7–13 and new starters from shared links. Proposed pilot targets are 50, 20 and 10 respectively. Repeat a promising result with a second group before spending on acquisition.

If players return, test a handcrafted challenge pack with worked solutions at C$6.99. Treat the price as a hypothesis. Consider recurring premium content only after evidence of repeat demand. Android and iOS follow web validation. Leave additional variants, large grids, reminders and extra rankings for later.
