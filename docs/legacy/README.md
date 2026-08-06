# Legacy material from earlier generations

Carried forward during the Aug 2026 consolidation. Reference only — the v1.1
docs in `docs/` are the current source of truth.

- `gen1-adr/` — architecture decision records 0001–0007 from the first build
  (cynnix-inc/sudoku, Aug–Sep 2025). Decision history: why daily puzzles are
  deterministic, how difficulty tiers were conceived, etc.
- `gen1-acceptance-features/` — nine plain-English acceptance checklists
  (Gherkin .feature files) describing how gameplay, dailies, hints, stats, and
  accessibility should behave. Still valid as behavior checklists; not wired
  to any test runner here.

Not carried forward (and why):
- Gen 1 code and its process machinery (15 CI workflows, release automation,
  epic-runner scripts) — the process overhead is what stalled that build.
- Gen 2 (cynnix-inc/us3) code — superseded, except its engine guarantees
  (unconditional uniqueness, string-seeded dailies, property tests), which
  **have been ported and shipped** (Aug 2026): uniqueness is enforced on every
  generation path, dailies are string-seeded and deterministic, and fast-check
  property tests live in `packages/sudoku-core`.
