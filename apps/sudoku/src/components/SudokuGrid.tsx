import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { type Grid, type KillerCages } from '@cynnix-studios/sudoku-core';

import type { UiSizingSettings } from '../services/settingsModel';
import type { MakeTheme } from '../theme/makeTheme';

import { computeGridHighlights } from './gridHighlight';
import { centredDigit } from './make/centredDigit';
import { MakeText } from './make/MakeText';
import { useMakeTheme } from './make/MakeThemeProvider';
import { buildCellAccessibilityLabel, resolveCellNotes } from '../ultimate/screens/game/gridCellDisplay';
import { resolveGridKeyAction, type GridKeyEvent } from '../ultimate/screens/game/gridKeyAction';
import {
  candidatesForVariantCell,
  conflictCellsForVariant,
  diagonalAccessibilityPhrase,
  diagonalForCell,
  cageAccessibilityPhrase,
  cageEdgeFlags,
  cageSumLabelForCell,
  isEvenCell,
  parityAccessibilityPhrase,
  type CageEdgeFlags,
  shouldTintDiagonal,
  shouldTintWindow,
  windowAccessibilityPhrase,
  windowBoxForCell,
  windowEdgeFlags,
  type CellDiagonal,
  type PlayVariant,
  type WindowEdgeFlags,
} from '../ultimate/screens/game/variantRules';
import Svg, { Line } from 'react-native-svg';

import {
  DIAGONAL_LINE_WIDTH,
  diagonalSegments,
  segmentEndpoints,
} from '../ultimate/screens/game/diagonalLine';
import { windowShadeOpacity } from '../ultimate/screens/game/windowTint';
import { highlightFactor, scaledHighlightColors } from '../ultimate/screens/game/highlightStrength';
import type { LogicHintStep } from '../ultimate/screens/game/logicHint';

/**
 * Sudoku X diagonals are drawn as thin corner-to-corner line segments in the
 * `board.boxSeparator` token — see diagonalLine.ts for the design rationale
 * (owner decision 2026-08-05: lines, not shading; backgrounds belong to the player).
 *
 * Windoku's four extra boxes are SHADED (for regions, cell shading is the market convention — a
 * 3x3 area has no single line to draw), but under the same "backgrounds belong to the player"
 * rule (owner decision 2026-08-07): the shade is one flat colour that any state highlight REPLACES
 * rather than blends with, so the board only ever shows one resting shade plus the window shade
 * plus the normal highlight vocabulary. A perimeter outline in the structural token keeps the
 * window's shape readable while highlights sweep across it.
 */

type Digit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** Window perimeter outline width — deliberately the diagonals' width: one structural family. */
const WINDOW_OUTLINE_WIDTH = DIAGONAL_LINE_WIDTH;

/** Even/Odd parity ring width. Same structural family as the diagonals and window outlines. */
const PARITY_RING_WIDTH = DIAGONAL_LINE_WIDTH;

/**
 * Killer cage outline.
 *
 * THE RULE THIS ENCODES (owner-raised 2026-08-07, after the first pass drew cages in the near-white
 * `digitGiven` token and the board stopped reading as a Sudoku at all): the 3x3 box structure is the
 * PRIMARY grid and must win; cages are an overlay on top of it. So the hierarchy is set two ways at
 * once, exactly as the reference implementations do it — the box separators are solid, continuous
 * and thicker, while the cage line is dashed, inset and drawn in a mid tone that is clearly quieter
 * than a digit. Brightness alone was never going to work: cages cover the whole board, so a loud
 * cage line is 81 loud cells.
 */
const CAGE_LINE_WIDTH = 1;
/**
 * How far inside its square a cage line runs. The pencil notes all sit inside the line, so on a phone
 * it keeps close to the edge to leave them room (owner-raised 2027-01-01: it used to run 4px in at every
 * size, which on a phone is straight through two out of three notes). Never under 2px: that is where
 * the selection ring ends.
 */
const cageInsetFor = (cellSize: number) => (cellSize < 48 ? 2 : 4);
/**
 * Killer: the least space between two rows of notes. The top row keeps half of it to the cage total and
 * the bottom row half of it to the cage line. Computer screens draw digits and lines on whole pixels, so
 * there that half has to be over a pixel, or the two can end up touching. A phone's dots are finer, and
 * its squares have less to spare.
 */
const cageNoteGapFor = (cellSize: number) => (cellSize < 48 ? 1.2 : 2.1);
/**
 * How far below the top of its square a cage total's digits start: tucked up into the corner, so they
 * end above the pencil notes and clear of a big digit in the middle of the square (decision D15, Neil,
 * 1 Jan 2027). They used to hang 4px lower, across the small 1 and 2. Any higher and they would sit on
 * the 2px selection ring.
 */
const CAGE_SUM_TOP = 2;

/** How tall a digit is, as a share of its font size: 0.70 to 0.72 in the system fonts the game uses. */
const DIGIT_HEIGHT = 0.72;

function Cell({
  i,
  cellRef,
  value,
  notes,
  notesAreHint,
  noteFocus,
  tabStop,
  logicCue,
  eliminated,
  selected,
  highlightRowCol,
  highlightBox,
  highlightSameValue,
  hasConflict,
  isRightEdge,
  isBottomEdge,
  given,
  diagonal,
  diagonalPhrase,
  windowBox,
  windowPhrase,
  windowEdges,
  windowOpacity,
  isEven,
  parityPhrase,
  cageEdges,
  cageSum,
  cagePhrase,
  cellSize,
  numberFontSize,
  noteFontSize,
  makeTheme,
  highlightContrast,
  highlightAssistance,
  highlightColors,
  onPress,
}: {
  i: number;
  cellRef: React.Ref<View>;
  value: number;
  notes?: ReadonlySet<number>;
  notesAreHint?: boolean;
  /** The digit in focus, or null: its pencil note lights up its own ninth of the square (D12). */
  noteFocus: number | null;
  tabStop: boolean;
  logicCue?: 'focus' | 'evidence' | 'target';
  eliminated?: readonly number[];
  selected: boolean;
  highlightRowCol: boolean;
  highlightBox: boolean;
  highlightSameValue: boolean;
  hasConflict: boolean;
  isRightEdge: boolean;
  isBottomEdge: boolean;
  given: boolean;
  /** Which variant diagonals this cell sits on. `'none'` for every cell in a classic game. */
  diagonal: CellDiagonal;
  /** Pre-built screen-reader phrase for `diagonal` (empty when there is nothing to announce). */
  diagonalPhrase: string;
  /** Which Windoku window this cell sits in (0..3), or -1 — always -1 outside Windoku. */
  windowBox: number;
  /** Pre-built screen-reader phrase for `windowBox` (empty when there is nothing to announce). */
  windowPhrase: string;
  /** Which sides of this cell lie on its window's perimeter; null off-window (see variantRules.ts). */
  windowEdges: WindowEdgeFlags | null;
  /** Theme-calibrated flat shade strength for window cells (see windowTint.ts). */
  windowOpacity: number;
  /** Even/Odd: this cell must hold an even digit, so it gets a circle. Always false elsewhere. */
  isEven: boolean;
  /** Pre-built screen-reader phrase for the cell's parity (empty outside Even/Odd). */
  parityPhrase: string;
  /** Killer: which sides of this cell are its cage's boundary. Null off Killer. */
  cageEdges: CageEdgeFlags | null;
  /** Killer: the cage total, on the cage's top-left cell only. Null everywhere else. */
  cageSum: number | null;
  /** Pre-built screen-reader phrase for the cell's cage (empty outside Killer). */
  cagePhrase: string;
  cellSize: number;
  numberFontSize: number;
  noteFontSize: number;
  makeTheme: MakeTheme;
  highlightContrast: number;
  highlightAssistance: boolean;
  /**
   * Peer and same-digit grounds already scaled by the Highlight setting (see highlightStrength.ts).
   * Computed once per board rather than per cell, like `windowOpacity`.
   */
  highlightColors: { peerCell: string; sameDigitCell: string };
  onPress: () => void;
}) {
  const board = makeTheme.board;

  // ONE resting shade. The board used to tint alternating 3×3 boxes a half-step darker, which is
  // not how sudoku is normally printed and which the owner removed on 2026-08-10. It also cost
  // more than it looked: every state highlight had to stay legible against BOTH grounds, so the
  // weaker of the two comparisons capped how strong any highlight could be — light mode's row
  // highlight measured 9.2% against a plain cell but only 4.7% against a shaded one. With a single
  // ground the box lines carry the 3×3 grouping on their own and highlights are measured once.
  const baseBg = board.cell;
  // The setting is a strength, not a switch: `highlightColors` already carries the scaled grounds,
  // and the factor is re-derived here only to decide whether the assist is on at all.
  const assist = highlightAssistance && highlightFactor(highlightContrast) > 0;

  // Error states are two DISTINCT looks:
  // - the wrong entry (user cell in conflict): error ground + error digit
  // - the cell it collides with (a given): only a subtle ground tint; digit keeps its normal color
  const isWrongEntry = hasConflict && !given;
  const isConflictPeer = hasConflict && given;

  const bg = isWrongEntry
    ? board.errorCell
    : isConflictPeer
      ? board.conflictPeerCell
      : selected
        ? board.selectedCell
        : assist && highlightSameValue
          ? highlightColors.sameDigitCell
          : assist && (highlightRowCol || highlightBox)
            ? highlightColors.peerCell
            : baseBg;

  // A lit same-digit square draws its digit in `digitSame`, the colour made for that ground.
  const litSame = !isWrongEntry && !isConflictPeer && !selected && assist && highlightSameValue;
  const digitColor = isWrongEntry ? board.errorDigit : litSame ? board.digitSame : given ? board.digitGiven : board.digitUser;
  // The hint's amber ring and crossed-off notes use warm text, the hint card's own colour.
  const hintColor = makeTheme.warmText;
  const description = [
    isWrongEntry ? 'Check this entry' : isConflictPeer ? 'Conflicting clue' : '',
    logicCue === 'focus' ? 'Logic hint focus' : logicCue === 'evidence' ? 'Logic hint evidence' : '',
    eliminated?.length ? 'Rule out ' + eliminated.join(', ') : '',
  ].filter(Boolean).join('. ');

  // True when the background above carries a game-state look (error, conflict peer, selection,
  // same-digit or peer highlight). Window shading is only ever painted on state-free cells —
  // state REPLACES structure, never blends with it (see shouldTintWindow).
  const cellShowsState = bg !== baseBg;

  // Cage total metrics. The label straddles the cage's top-left corner, so the two lines meeting
  // there are shortened by roughly its footprint — measured from the font size rather than the
  // rendered text, which is not available at layout time.
  // Floor of 10px, not 8: at phone width a cell is ~43px, which put the totals at 11px — legible
  // but at the edge, and on Ultimate the totals ARE the puzzle (no digits are given at all).
  const cageSumFontSize = Math.max(10, Math.round(cellSize * 0.28));
  const cageNotchW = cageSum == null ? 0 : Math.round(cageSumFontSize * 0.62 * String(cageSum).length) + 4;
  const cageNotchH = cageSum == null ? 0 : Math.round(cageSumFontSize * 0.95);
  const cageInset = cageInsetFor(cellSize);
  // How far a cage line overshoots into the next cell when the cage CONTINUES that way. Without it
  // the outline breaks at every internal join and every corner: each cell drew its own inset box, so
  // two cells of one cage left a hole of twice the inset plus the 1px cell line between their outlines
  // (owner-reported: "some of the corners are missing"). Overshooting past the cell edge makes
  // neighbouring segments overlap, so a cage reads as one continuous dashed shape however it bends.
  const cageBridge = cageInset + 1;
  // The largest Digit Size stops growing sooner in Killer, to leave the cage total its room.
  const digitRoom = cageEdges ? cellSize - Math.round(cageSumFontSize * 0.75) : cellSize;
  const digitSize = Math.min(numberFontSize, Math.round(digitRoom * 0.85));
  // Big digits sit in the middle of the square, in Killer too. From there a large Digit Size would
  // touch the cage total, so it moves down by just what it takes to clear it, and it does so in every
  // square: a row stays level even when only some of its squares carry a total.
  const digitDrop = cageEdges
    ? Math.max(0, Math.ceil(CAGE_SUM_TOP + cageSumFontSize * DIGIT_HEIGHT + 1 - (cellSize - digitSize * DIGIT_HEIGHT) / 2))
    : 0;
  // Notes fill the square edge to edge, so each one sits in the middle of an exact ninth of it. In
  // Killer they fill the part inside the cage lines and below the totals instead, in every square,
  // with a total or without: all notes on the board are one size, and they line up from square to
  // square (owner-raised 2027-01-01: squares with a total used to shrink theirs to fit).
  const noteGap = cageNoteGapFor(cellSize);
  const noteTop = cageEdges ? CAGE_SUM_TOP + cageSumFontSize * DIGIT_HEIGHT + noteGap / 2 : 0;
  const notePad = cageEdges ? cageInset + CAGE_LINE_WIDTH : 0;
  const noteArea = { position: 'absolute', top: noteTop, right: notePad, bottom: notePad, left: notePad } as const;
  // Killer's rows are tight on a phone, so there the limit is measured on the digits themselves and in
  // quarter pixels. The 1 is the cell line, which takes its pixel from the square.
  const noteRoom = cageEdges
    ? Math.floor((((cellSize - 1 - noteTop - notePad) / 3 - noteGap) / DIGIT_HEIGHT) * 4) / 4
    : Math.floor((cellSize - 2) / 3);
  const noteSize = Math.min(noteFontSize, noteRoom);
  // The pencil note of the digit in focus, if this square has one. A hint's crossed-off note keeps
  // the hint's look.
  const litNote =
    assist && value === 0 && noteFocus != null && notes?.has(noteFocus) && !eliminated?.includes(noteFocus) ? noteFocus : null;

  return (
    <Pressable
      ref={cellRef}
      onPress={onPress}
      tabIndex={tabStop ? 0 : -1}
      accessibilityRole="button"
      accessibilityHint={description || undefined}
      {...(Platform.OS === 'web' && description ? { 'aria-description': description } : {})}
      // The accessible name replaces the rendered digit for assistive tech, so it has to carry the
      // full state of the cell (value/emptiness, notes, given vs entered, conflict, selection).
      // The variant phrases are appended rather than baked into buildCellAccessibilityLabel so the
      // classic label is character-for-character what it always was. For the variants they are
      // essential: the diagonal line / window shading tells a sighted player why a digit was
      // rejected, and this is the only way a screen-reader player can learn the same thing. At
      // most one of the two phrases is ever non-empty (a board is one variant at a time).
      accessibilityLabel={
        buildCellAccessibilityLabel({
          index: i,
          value,
          given,
          selected,
          notes,
          hasConflict,
        }) +
        (diagonalPhrase ? `, ${diagonalPhrase}` : '') +
        (windowPhrase ? `, ${windowPhrase}` : '') +
        (parityPhrase ? `, ${parityPhrase}` : '') +
        (cagePhrase ? `, ${cagePhrase}` : '')
      }
      style={(state) => {
        const hovered =
          Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
        return {
          width: cellSize,
          height: cellSize,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: bg,
          // 1px gaps acting as minor grid lines (right/bottom only; box separators are stronger).
          borderColor: board.minorLine,
          borderWidth: 0,
          borderRightWidth: isRightEdge ? 0 : 1,
          borderBottomWidth: isBottomEdge ? 0 : 1,
          zIndex: selected ? 2 : 0,
          opacity: state.pressed ? 0.92 : 1,
          ...(Platform.OS === 'web'
            ? ({
                transform: hovered && !state.pressed ? 'scale(1.01)' : 'scale(1)',
                transition: 'transform 160ms ease, background-color 160ms ease, opacity 120ms ease',
              } as unknown as object)
            : null),
        };
      }}
    >
      {/* Windoku windows: ONE flat theme-calibrated shade UNDER the digit and notes, painted only
          when the cell shows no game-state look — selection, peer, same-digit, conflict and error
          grounds all REPLACE the shade outright rather than tinting through it (the first shipped
          version blended, and every combination produced a new meaningless grey). Every cell rests
          on the same ground, so one alpha means one colour. Nothing animates, so reduced motion is
          identical. Screen readers get the window from the label. */}
      {shouldTintWindow(windowBox, cellShowsState) ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: board.boxSeparator,
            opacity: windowOpacity,
          }}
        />
      ) : null}
      {/* Even/Odd parity mark: a circle outline inset behind the digit, meaning "even digits only".
          Drawn ALWAYS — not suppressed on selection, highlight or conflict the way the diagonal and
          window markings are. Those two mark a REGION, so a cell that loses its marking can still
          be read from its neighbours; parity is per-cell and unshareable, and hiding it on the cell
          the player is working in would remove the one fact they need to pick a digit. A foreground
          outline rather than a background tint for the same reason the other two stopped tinting:
          the background channel carries game state. An unmarked cell is deliberately blank — with
          exactly two states, one mark reads as "even here, odd everywhere else" and marking all 81
          would be noise. */}
      {isEven ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            // Inset so the circle never touches the grid lines or a neighbour's mark.
            left: cellSize * 0.14,
            top: cellSize * 0.14,
            width: cellSize * 0.72,
            height: cellSize * 0.72,
            borderRadius: cellSize * 0.36,
            borderWidth: PARITY_RING_WIDTH,
            borderColor: board.boxSeparator,
          }}
        />
      ) : null}
      {/* Variant diagonals: thin corner-to-corner segments UNDER the digit and selection ring.
          Adjacent cells share corner coordinates so segments join seamlessly; the 2px block gaps
          are painted in the same token, so the line reads continuous through them. Suppressed on
          a conflicting cell — drawing structure over the red that says "this is wrong" would trade
          an alert for decoration. Screen readers still get the diagonal from the label. */}
      {shouldTintDiagonal(diagonal, hasConflict) ? (
        <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
          <Svg width={cellSize} height={cellSize}>
            {diagonalSegments(diagonal).map((seg) => {
              const p = segmentEndpoints(seg, cellSize);
              return (
                <Line
                  key={seg}
                  x1={p.x1}
                  y1={p.y1}
                  x2={p.x2}
                  y2={p.y2}
                  stroke={board.boxSeparator}
                  strokeWidth={DIAGONAL_LINE_WIDTH}
                />
              );
            })}
          </Svg>
        </View>
      ) : null}
      {/* A pencil note matching the digit in focus lights its own ninth of the square, in the very
          colours of a lit same-digit square (decision D12, Neil, 31 Dec 2026): same colour for "this
          number", and the size says whether it is placed or only possible. Flush and square-cornered
          so it reads as part of the grid. Painted OVER the parity circle and the diagonals: those run
          straight through the middle of a note and would muddy its digit, and both still read with a
          ninth missing. Painted UNDER the window outlines and the selection ring, which run along the
          edges and have to stay whole. In Killer it sits just inside the cage lines, like every note. */}
      {litNote != null ? (
        <View pointerEvents="none" style={noteArea}>
          <View
            testID="lit-note"
            style={{
              position: 'absolute',
              left: `${((litNote - 1) % 3) * 33.33}%`,
              top: `${Math.floor((litNote - 1) / 3) * 33.33}%`,
              // A hair over a third, so the last column and row reach the edge.
              width: '33.34%',
              height: '33.34%',
              backgroundColor: highlightColors.sameDigitCell,
            }}
          />
        </View>
      ) : null}
      {/* Killer cage outline: a dashed border inset from the cell edge, drawn only on the sides
          that are the cage's boundary. Inset so two adjacent cages read as two outlines with a
          gap between them rather than one shared line, and dashed so it never reads as a box
          separator — the solid heavy lines still mean the 3x3 boxes. Always visible, like the
          parity ring and for the same reason: the cage is the puzzle, so hiding it under a
          highlight would take away the information the player is working from. */}
      {cageEdges ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
          {cageEdges.top ? (
            <View
              testID="cage-line"
              style={{
                position: 'absolute',
                top: cageInset,
                // The cage total sits ON the corner and the dashes break around it, the way every
                // reference implementation draws it — so the two lines that meet at this corner
                // start past the label instead of running under it.
                left: (cageEdges.left ? cageInset : -cageBridge) + cageNotchW,
                right: cageEdges.right ? cageInset : -cageBridge,
                borderTopWidth: CAGE_LINE_WIDTH,
                borderStyle: 'dashed',
                borderColor: board.note,
              }}
            />
          ) : null}
          {cageEdges.bottom ? (
            <View
              testID="cage-line"
              style={{
                position: 'absolute',
                bottom: cageInset,
                left: cageEdges.left ? cageInset : -cageBridge,
                right: cageEdges.right ? cageInset : -cageBridge,
                borderTopWidth: CAGE_LINE_WIDTH,
                borderStyle: 'dashed',
                borderColor: board.note,
              }}
            />
          ) : null}
          {cageEdges.left ? (
            <View
              testID="cage-line"
              style={{
                position: 'absolute',
                left: cageInset,
                top: cageSum != null ? cageNotchH + 1 : cageEdges.top ? cageInset : -cageBridge,
                bottom: cageEdges.bottom ? cageInset : -cageBridge,
                borderLeftWidth: CAGE_LINE_WIDTH,
                borderStyle: 'dashed',
                borderColor: board.note,
              }}
            />
          ) : null}
          {cageEdges.right ? (
            <View
              testID="cage-line"
              style={{
                position: 'absolute',
                right: cageInset,
                top: cageEdges.top ? cageInset : -cageBridge,
                bottom: cageEdges.bottom ? cageInset : -cageBridge,
                borderLeftWidth: CAGE_LINE_WIDTH,
                borderStyle: 'dashed',
                borderColor: board.note,
              }}
            />
          ) : null}
        </View>
      ) : null}
      {/* Window perimeter outline in the structural token: carries the window's SHAPE through the
          highlight sweeps that replace its shading. Straddled box gaps are painted in the same
          token, so the outline reads continuous across them (the diagonals' trick). Suppressed on
          a conflicting cell like every other structure mark; neighbours keep the outline legible. */}
      {windowEdges && !hasConflict ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            inset: 0,
            borderColor: board.boxSeparator,
            borderTopWidth: windowEdges.top ? WINDOW_OUTLINE_WIDTH : 0,
            borderRightWidth: windowEdges.right ? WINDOW_OUTLINE_WIDTH : 0,
            borderBottomWidth: windowEdges.bottom ? WINDOW_OUTLINE_WIDTH : 0,
            borderLeftWidth: windowEdges.left ? WINDOW_OUTLINE_WIDTH : 0,
          }}
        />
      ) : null}
      {/* A solid square marks selection. Rounded corners distinguish a hint
          even with colour removed. Only the solver's own cells get a cue. */}
      {selected || logicCue ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', inset: 0,
            borderWidth: logicCue && !selected ? 1 : 2,
            borderRadius: logicCue ? Math.max(5, Math.round(cellSize * 0.18)) : 0,
            borderStyle: logicCue === 'target' ? 'dashed' : 'solid',
            borderColor: logicCue ? hintColor : board.selectionRing,
          }}
        />
      ) : null}
      {/* A bar under the entered digit, a dot beside a clashing clue. */}
      {hasConflict ? (
        <View pointerEvents="none" {...(Platform.OS === 'web' ? { dataSet: { sudokuInk: 'error' } } : {})} style={{
          position: 'absolute', backgroundColor: board.errorDigit, borderRadius: 4,
          ...(isWrongEntry
            ? { width: Math.round(cellSize * 0.42), height: 2, bottom: 3 }
            : { width: 5, height: 5, right: 3, top: 3 }),
        }} />
      ) : null}
      {value === 0 ? (
        notes && notes.size > 0 ? (
          <View style={{ ...noteArea, flexDirection: 'row', flexWrap: 'wrap' }}>
            {([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) => {
              // On its lit ninth a note is extra-bold, in the colour made for that ground. The weight
              // also carries it in Windows high-contrast mode, which drops background colours.
              const lit = n === litNote;
              return (
                <View
                  key={n}
                  style={{
                    width: '33.33%',
                    height: '33.33%',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: notes.has(n) ? 1 : 0,
                    // For Windows high-contrast mode only: it paints a patch behind every digit, taller than
                    // the digit, which would cover part of the note above and cut gaps in the grid lines.
                    overflow: 'hidden',
                  }}
                >
                  <MakeText
                    tone="muted"
                    weight="semibold"
                    style={{
                      fontSize: noteSize,
                      lineHeight: noteSize,
                      color: eliminated?.includes(n) ? hintColor : lit ? board.digitSame : notesAreHint ? board.digitHint : board.note,
                      textDecorationLine: eliminated?.includes(n) ? 'line-through' : 'none',
                      fontVariant: ['tabular-nums'],
                      ...(lit ? { fontWeight: '800' as const } : null),
                      ...centredDigit,
                    }}
                  >
                    {String(n)}
                  </MakeText>
                </View>
              );
            })}
          </View>
        ) : (
          <MakeText>{''}</MakeText>
        )
      ) : (
        <MakeText
          weight={given ? 'bold' : 'semibold'}
          style={{
            fontSize: digitSize,
            lineHeight: Math.round(digitSize * 1.1),
            marginTop: digitDrop * 2,
            color: digitColor,
            fontVariant: ['tabular-nums'],
            ...centredDigit,
          }}
        >
          {String(value)}
        </MakeText>
      )}
      {/* The cage total, printed once per cage in its top-left cell. Small and tucked into the
          corner so it never competes with the digit; `allowFontScaling` off because this has to
          stay inside the inset outline at any accessibility text size. Painted last: in Windows
          high-contrast mode the patch behind a big digit is taller than the digit and would cover
          part of the total, which is a clue. */}
      {cageSum != null ? (
        <View
          pointerEvents="none"
          // ON the corner: the dashes stop either side of it (see cageNotchW/H), so the number
          // reads as part of the cage outline rather than as something floating inside the cell.
          // Clipped a pixel above and below its digits: in high-contrast mode its own patch would
          // otherwise cut gaps in the grid line above and the selection ring.
          style={{ position: 'absolute', left: cageInset + 1, top: CAGE_SUM_TOP - 1, paddingVertical: 1, overflow: 'hidden' }}
        >
          <MakeText
            testID="cage-total"
            allowFontScaling={false}
            weight="semibold"
            style={{
              fontSize: cageSumFontSize,
              // Hugs the digits, so they reach the corner even in a browser that cannot trim the line.
              // Native text would be cut off at that height.
              lineHeight: Math.round(cageSumFontSize * (Platform.OS === 'web' ? 0.75 : 1.1)),
              color: makeTheme.text.secondary,
              fontVariant: ['tabular-nums'],
              ...centredDigit,
            }}
          >
            {cageSum}
          </MakeText>
        </View>
      ) : null}
    </Pressable>
  );
}

type InputMeta = { autoAdvanceDirection?: 'forward' | 'backward' };

export function SudokuGrid({
  keyboardScope,
  puzzle,
  givensMask,
  variant = 'classic',
  parityMarks = null,
  cages = null,
  cageOf = null,
  notes,
  notesMode,
  selectedIndex,
  focusDigit = null,
  uiSizing,
  cellSizePx,
  autoCandidatesEnabled,
  hintCandidates,
  logicHint,
  showConflicts,
  flashCell,
  errorCells,
  highlightContrast,
  highlightAssistance,
  onSelectCell,
  onNavigateCell,
  onDigit,
  onClear,
  onToggleNotesMode,
  onUndo,
  onRedo,
  onEscape,
}: {
  puzzle: Grid;
  givensMask: boolean[];
  /**
   * Which rule set the board is played under. Drives conflict detection, auto-candidates and the
   * diagonal markings. Defaults to classic so every existing caller is unaffected.
   */
  variant?: PlayVariant;
  /**
   * Even/Odd parity marks, or null/absent for every other variant. Derived by the caller from the
   * solution via `parityMarksFor` — the grid never invents them, so the marks it draws and the
   * marks the rules enforce are always the same array.
   */
  parityMarks?: ReadonlyArray<boolean> | null;
  /**
   * Killer cage layout, or null/absent for every other variant. Unlike the parity marks these
   * cannot be derived from anything — the cages ARE the puzzle — so they come from the store.
   */
  cages?: KillerCages | null;
  cageOf?: ReadonlyArray<number> | null;
  notes?: Array<Set<number>>;
  notesMode?: boolean;
  selectedIndex: number | null;
  /**
   * Lock mode's chosen digit, or null. When set, every square holding it gets the same-digit
   * ground even with no square selected (see computeGridHighlights).
   */
  focusDigit?: number | null;
  uiSizing?: UiSizingSettings;
  /**
   * Optional override used by responsive containers to ensure the grid never exceeds the viewport.
   * This is the rendered cell size (in px), not the user's stored preference.
   */
  cellSizePx?: number;
  /**
   * When enabled, show computed candidates in empty cells that have no manual notes.
   */
  autoCandidatesEnabled?: boolean;
  /**
   * Hint affordance (Make: Assist) to show candidates for a single cell without mutating notes.
   */
  hintCandidates?: { cell: number; candidates: ReadonlySet<number> } | null;
  logicHint?: LogicHintStep;
  /**
   * When enabled, show Make-style red conflict highlights for duplicate values.
   */
  showConflicts?: boolean;
  /**
   * One transient cell to paint with the wrong-entry error treatment: the cell whose counted
   * mistake just happened (see wrongEntryFlash.ts). Rendered through the SAME path as a computed
   * conflict so the look is identical (board.errorCell ground + board.errorDigit) — and it is a
   * UNION with the computed conflicts, so real conflict highlighting is never suppressed. Timing
   * (the ~1.5s window, identical under reduced motion because nothing animates) belongs to the
   * caller; this component just paints the current frame.
   */
  flashCell?: number | null;
  /**
   * Persistently marked cells (mistake display 'full': entries that differ from the solution —
   * see mistakeDisplayGating.ts). Same union as flashCell: rendered through the conflict path so
   * the treatment is pixel-identical (board.errorCell ground + board.errorDigit), and the cell's
   * accessibility label carries the same conflict phrase a sighted player's red conveys. The set
   * is computed once per board change by the caller; cells only do a membership lookup here.
   */
  errorCells?: ReadonlySet<number> | null;
  /**
   * Make GridCustomizer: 0=Off, 100=Normal, 150=High, 200=Max
   */
  highlightContrast?: number;
  /**
   * When false, disables row/col/box/same-number highlights (selection still shows).
   */
  highlightAssistance?: boolean;
  /** Include sibling controls in keyboard play. Null suspends input under a dialog. */
  keyboardScope?: React.RefObject<View | null> | null;
  onSelectCell: (i: number) => void;
  /** Arrow navigation must not place a locked digit like a tap would. */
  onNavigateCell?: (i: number) => void;
  onDigit?: (d: Digit, meta?: InputMeta) => void;
  onClear?: () => void;
  onToggleNotesMode?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onEscape?: () => void;
}) {
  const [active, setActive] = useState(false);
  const [focusRing, setFocusRing] = useState(false);
  const pointerDownRef = React.useRef(false);
  // Cells render in box order, but selection and keyboard navigation use row order.
  const cellRefs = useMemo(() => Array.from({ length: 81 }, () => React.createRef<View>()), []);
  const { theme: makeTheme } = useMakeTheme();
  const highlights = React.useMemo(
    () => computeGridHighlights({ puzzle, selectedIndex, focusDigit }),
    [puzzle, selectedIndex, focusDigit],
  );

  // Board frame (design system board.md):
  // - the outer wrapper paints the board frame (theme.board.frame, the box-line colour since D1)
  // - the inner container paints the 3×3 box separators (theme.board.boxSeparator) through 2px gaps
  // - minor lines are 1px right/bottom cell borders (theme.board.minorLine); cells are opaque
  // Important: don't round the cell size; fractional px keeps the board perfectly “flush” inside its card.
  const cellSize = Math.max(20, Math.min(96, cellSizePx ?? 36));
  const outerPad = 2; // visible frame edge
  // 3×3 box separator thickness. Widened on Killer: the dashed cage overlay covers every cell, so
  // the box structure needs more weight to stay the thing the eye reads first.
  const majorGap = variant === 'killer' ? 3 : 2;
  const blockSize = cellSize * 3;
  // Outer frame padding + 2 internal box-separator gaps.
  const boardSize = 9 * cellSize + 2 * outerPad + 2 * majorGap;

  const digitScale = (uiSizing?.digitSizePct ?? 100) / 100;
  // Leave room for small cage totals while making the main numbers legible on phones.
  // Cap high values so very large digits never overlap cell borders.
  const numberFontSize = Math.max(12, Math.round(Math.min(cellSize * 0.72, cellSize * (variant === 'killer' ? 0.47 : 0.54) * digitScale)));

  // Make parity: notes scale as a percentage of the sub-cell size (not a simple multiplier).
  // noteSizePct is one of 120/160/200/250/300 (XS..XL). Make maps 100→50% .. 300→90%.
  const noteSizePct = uiSizing?.noteSizePct ?? 200;
  const subCellSize = cellSize / 3;
  const notePercentage = 0.5 + (noteSizePct - 100) / 500; // 100→50%, 150→60%, ..., 300→90%
  // Design system (board.md, review change "Make small notes easy to read"): notes never go under
  // 11px. The cell itself still caps them (a 3x3 mini grid has to fit), so this floor only bites
  // where there is room for it: about 39px cells and up, i.e. every phone in portrait. Killer needs
  // some of that room for the cage totals and lines, so there the cell caps them lower (see Cell).
  const noteFontSize = Math.max(11, Math.round(subCellSize * notePercentage));
  const effectiveHighlightContrast = typeof highlightContrast === 'number' && Number.isFinite(highlightContrast) ? highlightContrast : 100;
  const effectiveHighlightAssistance = typeof highlightAssistance === 'boolean' ? highlightAssistance : effectiveHighlightContrast > 0;

  // Scaled once per (theme, setting) and handed to all 81 cells, like windowOpacity below.
  const highlightColors = useMemo(
    () => scaledHighlightColors(makeTheme.board, effectiveHighlightContrast),
    [makeTheme.board, effectiveHighlightContrast],
  );

  const autoNotes = useMemo(() => {
    if (!autoCandidatesEnabled) return null;
    const out: Array<ReadonlySet<number>> = Array.from({ length: 81 }, () => new Set<number>());
    for (let i = 0; i < 81; i++) {
      if (puzzle[i] !== 0) continue;
      const candidates = candidatesForVariantCell(variant, puzzle as unknown as number[], i, { parityMarks, cages, cageOf });
      out[i] = new Set<number>(candidates);
    }
    return out;
  }, [autoCandidatesEnabled, puzzle, variant, parityMarks, cages, cageOf]);


  // Variant-aware: a diagonal clash has to be flagged exactly like a row/column/box clash, or the
  // board would silently accept a move that breaks a rule it drew on screen.
  const conflicts = useMemo(() => {
    if (!showConflicts) return null;
    return conflictCellsForVariant(variant, puzzle as unknown as number[], { parityMarks, cages, cageOf });
  }, [puzzle, showConflicts, variant, parityMarks, cages, cageOf]);

  // Windoku shading strength, once per theme — one flat alpha (the ground is uniform: the
  // checkerboard is flattened on Windoku boards). Zero outside Windoku so the memo is free.
  const windowShade = useMemo(() => {
    if (variant !== 'windoku') return 0;
    return windowShadeOpacity(makeTheme.board);
  }, [variant, makeTheme]);

  const handleKey = useCallback(
    (event: GridKeyEvent, preventDefault?: () => void) => {
      // Mapping lives in resolveGridKeyAction so modifier combos (Ctrl+R must reload the page, not
      // redo a move) and the "nothing selected yet" case are unit tested. Keys that resolve to
      // 'none' are left untouched for the browser.
      const action = resolveGridKeyAction(event, { selectedIndex });
      if (action.type === 'none') return;

      preventDefault?.();
      switch (action.type) {
        // Let the host decide whether to dismiss guidance or pause.
        case 'escape':
          onEscape?.();
          return;
        case 'toggleNotes':
          onToggleNotesMode?.();
          return;
        case 'undo':
          onUndo?.();
          return;
        case 'redo':
          onRedo?.();
          return;
        case 'digit':
          onDigit?.(action.digit, { autoAdvanceDirection: action.direction });
          return;
        case 'clear':
          onClear?.();
          return;
        case 'select':
          (onNavigateCell ?? onSelectCell)(action.index);
          if (Platform.OS === 'web') cellRefs[action.index]?.current?.focus();
          return;
      }
    },
    [cellRefs, onClear, onDigit, onEscape, onRedo, onSelectCell, onNavigateCell, onToggleNotesMode, onUndo, selectedIndex],
  );

  useEffect(() => {
    if (keyboardScope === null || (!keyboardScope && !active && !focusRing)) return;
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || (e.repeat && !e.key.startsWith('Arrow'))) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))) return;
      if (keyboardScope && !active && !focusRing) {
        const scope = keyboardScope.current as unknown as HTMLElement | null;
        // A dismissed hint or a consumed Redo control returns focus to body.
        if (e.target !== document.body && (!(e.target instanceof Node) || !scope?.contains(e.target))) return;
      }
      // NOTE: keeping this local allows keyboard support without relying on react-native-web specific props.
      handleKey({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey }, () =>
        e.preventDefault(),
      );
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, focusRing, handleKey, keyboardScope]);

  return (
    <Pressable
      tabIndex={-1}
      accessibilityLabel={
        variant === 'sudoku-x' ? 'Sudoku X grid' : variant === 'windoku' ? 'Windoku grid' : 'Sudoku grid'
      }
      // The extra rule is stated up front for the variants: it changes which moves are legal, so a
      // screen-reader player needs it before they start entering digits, not after a rejection.
      accessibilityHint={`${
        variant === 'sudoku-x'
          ? 'Sudoku X: both main diagonals must each contain 1 through 9, in addition to the usual rows, columns and boxes. '
          : variant === 'windoku'
            ? 'Windoku: four extra shaded 3 by 3 boxes must each contain 1 through 9, in addition to the usual rows, columns and boxes. '
            : ''
      }Use arrow keys to move between cells. Use number keys 1 through 9 to enter. Use Backspace or Delete to clear. N toggles notes, U undoes, R redoes. Notes mode is ${notesMode ? 'on' : 'off'}.`}
      onFocus={() => {
        // RN-web may focus this wrapper on pointer click; emulate focus-visible by only
        // showing the ring when focus did not originate from a pointer down.
        if (pointerDownRef.current) return;
        setFocusRing(true);
      }}
      onBlur={() => {
        setFocusRing(false);
        setActive(false);
      }}
      // On web, clicking a cell should enable keyboard immediately, but should NOT show a focus ring.
      onPressIn={() => {
        pointerDownRef.current = true;
        setFocusRing(false);
      }}
      onPressOut={() => {
        // Reset after the click/focus sequence completes.
        pointerDownRef.current = false;
      }}
      onPress={() => setActive(true)}
      style={() => ({
        alignItems: 'center',
        alignSelf: 'center',
        // Keep focus indication on web via outline to avoid layout shifts.
        ...(Platform.OS === 'web'
          ? ({
              outline: focusRing ? `2px solid ${makeTheme.accent}` : 'none',
              outlineOffset: 2,
            } as unknown as object)
          : null),
      })}
    >
      {/* Outer wrapper: board frame */}
      <View
        {...(Platform.OS === 'web' ? { dataSet: { sudokuInk: 'frame' } } : {})}
        style={{
          width: boardSize,
          height: boardSize,
          backgroundColor: makeTheme.board.frame,
          // Make: rounded-lg
          borderRadius: 8,
          overflow: 'hidden',
          padding: outerPad,
        }}
      >
        {/* 3×3 major grid; this container's background shows through the 2px gaps as the box separators */}
        <View
          {...(Platform.OS === 'web' ? { dataSet: { sudokuInk: 'boxes' } } : {})}
          style={{
            width: boardSize - 2 * outerPad,
            height: boardSize - 2 * outerPad,
            backgroundColor: makeTheme.board.boxSeparator,
            flexDirection: 'row',
            flexWrap: 'wrap',
          }}
        >
          {([0, 1, 2] as const).flatMap((majorRow) =>
            ([0, 1, 2] as const).map((majorCol) => {
              const isLastMajorCol = majorCol === 2;
              const isLastMajorRow = majorRow === 2;
              return (
                <View
                  key={`${majorRow}-${majorCol}`}
                  style={{
                    width: blockSize,
                    height: blockSize,
                    marginRight: isLastMajorCol ? 0 : majorGap,
                    marginBottom: isLastMajorRow ? 0 : majorGap,
                    // Cells are opaque (Midnight Focus); the block itself needs no surface of its own.
                  }}
                >
                  {/* 3×3 minor grid of cells */}
                  <View style={{ width: blockSize, height: blockSize, flexDirection: 'row', flexWrap: 'wrap' }}>
                    {([0, 1, 2] as const).flatMap((minorRow) =>
                      ([0, 1, 2] as const).map((minorCol) => {
                        const rowIndex = majorRow * 3 + minorRow;
                        const colIndex = majorCol * 3 + minorCol;
                        const i = rowIndex * 9 + colIndex;
                        const isRightEdge = minorCol === 2;
                        const isBottomEdge = minorRow === 2;
                        const v = puzzle[i] ?? 0;
                        const inlineHintCandidates =
                          hintCandidates && hintCandidates.cell === i && hintCandidates.candidates.size > 0 ? hintCandidates.candidates : null;
                        const notesToShow = resolveCellNotes({
                          manualNotes: notes?.[i],
                          hintCandidates: inlineHintCandidates,
                          autoNotes: autoNotes?.[i],
                        });

                        return (
                          <Cell
                            key={i}
                            i={i}
                            cellRef={cellRefs[i]!}
                            value={v}
                            notes={notesToShow}
                            tabStop={i === (selectedIndex ?? 0)}
                            notesAreHint={inlineHintCandidates != null && notesToShow === inlineHintCandidates}
                            noteFocus={!logicHint && effectiveHighlightAssistance ? highlights.digit : null}
                            logicCue={logicHint?.focusCell === i ? 'focus' : logicHint?.cells.includes(i) ? 'evidence' :
                              logicHint?.eliminations?.[i]?.length ? 'target' : undefined}
                            eliminated={logicHint?.eliminations?.[i]}
                            selected={selectedIndex === i}
                            // A hint gently lights the row, column and box that matter: for a naked single all
                            // three around its square, otherwise the unit the step uses. It follows the
                            // player's highlight setting like any other highlight.
                            highlightRowCol={logicHint
                              ? effectiveHighlightAssistance && (logicHint.technique === 'NAKED_SINGLE' && selectedIndex != null &&
                                selectedIndex === logicHint.focusCell
                                ? highlights.row.has(i) || highlights.col.has(i) || highlights.box.has(i)
                                : !!logicHint.support?.includes(i))
                              : effectiveHighlightAssistance && selectedIndex != null && (highlights.row.has(i) || highlights.col.has(i))}
                            highlightBox={!logicHint && effectiveHighlightAssistance && selectedIndex != null && highlights.box.has(i)}
                            // Empty unless a square is selected or Lock mode has a digit.
                            highlightSameValue={!logicHint && effectiveHighlightAssistance && highlights.sameValue.has(i)}
                            hasConflict={!!conflicts?.has(i) || flashCell === i || !!errorCells?.has(i)}
                            isRightEdge={isRightEdge}
                            isBottomEdge={isBottomEdge}
                            given={!!givensMask[i]}
                            diagonal={diagonalForCell(variant, i)}
                            diagonalPhrase={diagonalAccessibilityPhrase(variant, i)}
                            windowBox={windowBoxForCell(variant, i)}
                            windowPhrase={windowAccessibilityPhrase(variant, i)}
                            windowEdges={windowEdgeFlags(variant, i)}
                            windowOpacity={windowShade}
                            isEven={isEvenCell(variant, parityMarks, i)}
                            parityPhrase={parityAccessibilityPhrase(variant, parityMarks, i)}
                            cageEdges={cageEdgeFlags(variant, cageOf, i)}
                            cageSum={cageSumLabelForCell(variant, cages, cageOf, i)}
                            cagePhrase={cageAccessibilityPhrase(variant, cages, cageOf, i)}
                            cellSize={cellSize}
                            numberFontSize={numberFontSize}
                            noteFontSize={noteFontSize}
                            makeTheme={makeTheme}
                            highlightContrast={effectiveHighlightContrast}
                            highlightAssistance={effectiveHighlightAssistance}
                            highlightColors={highlightColors}
                            onPress={() => {
                              setActive(true);
                              onSelectCell(i);
                            }}
                          />
                        );
                      }),
                    )}
                  </View>
                </View>
              );
            }),
          )}
        </View>
      </View>
    </Pressable>
  );
}



