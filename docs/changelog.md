# Ultimate Sudoku changes

## December 14, 2026 · v2 local review

- Each difficulty starts with 40 Classic and 40 Killer boards. Downloads add 80 Classic and 20 Killer per level. Killer Specialist is reachable at any one level. Existing puzzles keep their IDs.
- When fewer than 15 unseen boards remain, the web game starts preparing more while you play. It aims for 40 ready to play and pauses when hidden. Once the generator and puzzle list are saved, this also works offline.
- Ultimate Classic adds almost locked sets to solving and hints. On the same 120 boards the solver now uses alternating chains on 66, down from 119.
- The web build checks every Daily against the full archive and current and past Classic packs. It rejects repeats even if the digits or grid have been rearranged.
- First Light opens directly on Home. New Game and Daily Challenge sit above Continue. Settings → Home scenes lets you pin a favourite or rotate a selection each day.
- Free Play remembers the puzzle type and level. Each board keeps its Zen setting. Small screens get a keypad that fits the available space. Open Why and Next on a logic hint without spending another hint.
- Progress adds a six-chapter Journey, weekly medals, comparable solve trends, 45 achievements and two lifetime honours. All 14 earnable scenes are included, with weekly exclusives at 12, 26 and 52 wins.
- Account saves cover all five Free Play types, today's Daily and progress. Conflicting versions are recoverable. Unidentified records stay on the device. Sign in before playing a Daily to post a score. The new account features require [database setup and staging checks](deploy-cloudflare.md#v2-review-and-account-saves).

## December 12, 2026 · Phase 3 local build

- Settings opens one group at a time. Progress shows saved puzzles separately from games that ended unsolved. Older records combine lost and abandoned games, so both stay in that total.
- Find Practice techniques in Progress or the pause menu. Three untimed lessons teach missing digits, Even/Odd circles and Killer cages. The live coach can also explain parity and cage deductions. Unsupported steps cost nothing.
- The calendar and rankings follow the selected date. Shared results link to that date without starting a puzzle. Today's UTC puzzle counts toward the streak. Today and yesterday can still rank.
- Daily results explain time penalties and distinguish a confirmed score from a pending upload, replay or practice solve. Signed-in players can see their public name during the opening moves when available. A proposed first name is an estimate.
- Signed-in retries stay on the original device and require the same account. Signing out or switching accounts clears local retries. Guest and older scores keep the existing sign-in behavior.
- Timed personal bests start with new solves and stay on the device for each player, mode, puzzle type and difficulty. Zen, replays and archive practice are excluded. Reduced motion keeps the win badge still.

## December 12, 2026 · Phase 2 local build

- Home puts the latest Free Play puzzle and its progress above one Continue button. Other unfinished variants are under Saved games. New players start with New game.
- All five variants have a short rule. Selecting a difficulty shows a tip. Start puzzle confirms the choice. Zen remains optional.
- The board has larger numbers, with Undo, Erase, Notes and Hint grouped above the keypad. Erase clears a number or all manual notes in an empty square. Undo restores those notes together.
- Tall phones get a three-row keypad. Short phones switch to a single row when needed. Wide screens put the keys beside the board. Pause and open Gameplay Assists to use Lock, a single row or remaining counts.
- Teaching hints point to a square and ask a question. Why? gives the reasoning without spending another hint. First-game tips use the same space. Completed rows, columns and boxes get brief feedback.
- Results highlight one accomplishment. Achievement details expand on request. Zen hides time and score.
- Web exports separate cached code by public configuration and check the finished files before upload. The earlier local Phase 1 ZIP contains test settings and should not be deployed.

## December 12, 2026 · Phase 1 release candidate

- Continue now restores Classic, Sudoku X, Windoku, Even/Odd and Killer under their own rules. Older Killer saves can recover their cages when a single known board matches. An unrecognized save is kept.
- Each Free Play variant and each Daily date can have one unfinished puzzle on this device. Signed-in sync still carries the most recent board. Switching games no longer counts as abandoning one. Starting another puzzle of the same variant asks before replacing the save.
- Restart and Try Again retain the original Free Play puzzle. Progress counts filled squares out of those originally empty.
- The Daily archive starts July 6, 2026. New exports keep the original dates and include at least 370 future days. Previously published boards are unchanged.
- Each difficulty has 24 bundled Killer puzzles and 20 bundled Classic puzzles with 40 more Classic puzzles available online. Recent choices are remembered locally. A repeat is marked Replay.
- Logic is the initial hint mode. Existing choices are kept. Explanations leave the board visible. Daily actions show their time cost. Assist respects parity marks and does not charge for candidates already visible. Killer and Even/Odd still lack technique explanations.
- Daily rankings emphasize the selected metric. The difficulty screen describes Classic techniques and the Killer rules reflect actual starting digits. Mobile pause buttons have labels. The unused language picker is hidden.

[Roadmap](roadmap.md)
