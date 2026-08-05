/**
 * Correcting a `position: fixed` element that an ancestor has captured.
 *
 * `position: fixed` only resolves against the viewport when no ancestor
 * establishes a containing block. `transform`, `filter`, `backdrop-filter`,
 * `perspective`, `contain` and some `will-change` values all establish one, and
 * this app uses several of them — the in-game menu drawer animates with a
 * transform, and cards carry `backdrop-filter`. Inside such an ancestor, the
 * `top`/`left` we set from viewport measurements are applied to a different
 * origin, so the element lands somewhere else entirely (measured: 238px off).
 *
 * Rather than guess which ancestor captured the element — that guess breaks the
 * moment someone adds a filter or an animation anywhere in the tree — ask the
 * browser where it actually put it and correct the difference. The correction
 * converges in a single pass: once applied, rendered position equals desired
 * position and the delta is zero.
 */

export type Point = { x: number; y: number };

export const NO_CORRECTION: Point = { x: 0, y: 0 };

/** Sub-pixel noise that is not worth a re-render. */
const EPSILON = 0.5;

export function nextCorrection(
  current: Point,
  desired: Point,
  rendered: Point,
): Point | null {
  const dx = desired.x - rendered.x;
  const dy = desired.y - rendered.y;
  if (Math.abs(dx) <= EPSILON && Math.abs(dy) <= EPSILON) return null;
  return { x: current.x + dx, y: current.y + dy };
}
