import React from 'react';
import { Platform, View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { size } from '../../../theme/tokens';
import type { PlayVariant } from '../../screens/game/variantRules';

const GRID_LINES = 'M18.5 2V52M35.5 2V52M2 18.5H52M2 35.5H52';

/**
 * A small drawing of a puzzle layout (design system PuzzleTypeMap): the 9x9 grid in outline with one
 * mark that shows the rule. Decoration only: the row beside it carries the meaning, so it is hidden
 * from screen readers.
 */
export function PuzzleTypeMap({ variant, color, dimension = size.control }: { variant: PlayVariant; color: string; dimension?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as unknown as object) : null)}
      style={{ width: dimension, height: dimension }}
    >
      <Svg width={dimension} height={dimension} viewBox="0 0 54 54" fill="none" stroke={color} strokeWidth={1.5}>
        <Rect x={1.5} y={1.5} width={51} height={51} rx={5} />
        <Path d={GRID_LINES} />
        {variant === 'classic' ? <Rect x={21} y={21} width={12} height={12} rx={2} fill={color} /> : null}
        {variant === 'sudoku-x' ? <Path strokeWidth={2.5} d="M5 5L49 49M49 5L5 49" /> : null}
        {variant === 'killer' ? (
          <Path strokeDasharray="3 2" strokeWidth={2} d="M5 5H32V32H22V15H5ZM5 23H15V39H32V49H5ZM39 5H49V49H39Z" />
        ) : null}
        {variant === 'even-odd' ? (
          <G strokeWidth={2}>
            <Circle cx={10} cy={10} r={5} />
            <Circle cx={44} cy={27} r={5} />
            <Circle cx={27} cy={44} r={5} />
            <Circle cx={27} cy={10} r={5} />
          </G>
        ) : null}
        {variant === 'windoku' ? (
          <Path fill={color} stroke="none" d="M7 7h17v17H7zM30 7h17v17H30zM7 30h17v17H7zM30 30h17v17H30z" />
        ) : null}
      </Svg>
    </View>
  );
}
