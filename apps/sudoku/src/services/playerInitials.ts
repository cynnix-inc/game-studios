/**
 * The letters on a player's round badge: first and last initial, or the first two letters of a
 * one-word name. Counts whole characters, so an emoji in a name is never cut in half.
 */
export function playerInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).map((word) => Array.from(word));
  const first = words[0];
  if (!first) return '??';
  const last = words[words.length - 1]!;
  return (words.length === 1 ? first.slice(0, 2).join('') : first[0]! + last[0]!).toUpperCase();
}
