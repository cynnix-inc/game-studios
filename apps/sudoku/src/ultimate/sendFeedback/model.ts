/**
 * Send feedback, the part without a screen or a connection: what the answers look like, what was
 * circled, and the private link. The database's side is supabase/migrations/0008_sudoku_feedback.sql
 * and 0009_sudoku_feedback_by_email.sql.
 */

export type FeedbackStatus = 'new' | 'question' | 'testing' | 'good' | 'live' | 'closed';
export type ReplyKind = 'question' | 'testing' | 'closed' | 'live' | 'note' | 'good' | 'not_yet' | 'answer';

type Common = {
  id: number;
  status: FeedbackStatus;
  created_at: string;
  /** The title of the screen it was sent from. */
  place: string;
  words: string;
  mine: boolean;
  /** Who sent it. */
  by: string;
};
export type ListedItem = Common & { unread: boolean; small: string | null };
export type Reply = { kind: ReplyKind; words: string; created_at: string; mine: boolean; by: string };
export type Item = Common & { site: 'live' | 'test'; picture: string | null; replies: Reply[] };
export type Person = { id: string; name: string; email: string | null; owner: boolean; you: boolean; opened_at: string | null; sent: number };

// ---- The private link ----

const LIVE = 'https://sudoku.cynnix.com';
export const TEST_SITE = 'https://stage.sudoku.cynnix.com';

/** Both sites run the same build, so the address is what tells them apart. */
export const siteOf = (origin: string): 'live' | 'test' => (origin === LIVE ? 'live' : 'test');

/** The part after # never leaves the device, so the key is in no server's log. */
export const linkFor = (origin: string, key: string): string => `${origin}/#feedback=${key}`;

export const keyInHash = (hash: string): string | null => /^#feedback=([0-9a-f]{32})$/.exec(hash)?.[1] ?? null;

/** Good enough to add somebody by. The database asks the same of it. */
export const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

// ---- What was drawn on the picture ----

/** In the picture's own dots. */
export type Point = readonly [x: number, y: number];
export type Line = readonly Point[];
/** x, y, width and height of what was circled. */
export type Mark = readonly [x: number, y: number, width: number, height: number];

const range = (line: Line, axis: 0 | 1): [low: number, high: number] => {
  const values = line.map((point) => point[axis]);
  return [Math.min(...values), Math.max(...values)];
};

/** A tap draws a ring around the spot. Anything longer stays as it was drawn. `scale` is dots per pixel. */
export function finishLine(line: Line, scale: number): Line {
  const [first] = line;
  const length = Math.max(...([0, 1] as const).map((axis) => { const [low, high] = range(line, axis); return high - low; }));
  if (!first || length >= 10 * scale) return line;
  const size = 26 * scale;
  return Array.from({ length: 41 }, (_, i) =>
    [first[0] + size * Math.cos((i * Math.PI) / 20), first[1] + size * Math.sin((i * Math.PI) / 20)] as const);
}

/** The box around everything drawn, kept inside the picture. Null when nothing was. */
export function markOf(lines: readonly Line[], picture: { width: number; height: number; scale: number }): Mark | null {
  const all = lines.flat();
  if (!all.length) return null;
  // Half the width of the line itself (drawLines in picture.ts).
  const edge = 5.5 * picture.scale;
  const [[left, right], [top, bottom]] = [range(all, 0), range(all, 1)];
  const inside = (value: number, most: number) => Math.round(Math.min(most, Math.max(0, value)));
  const [x, y] = [inside(left - edge, picture.width), inside(top - edge, picture.height)];
  return [x, y, inside(right + edge, picture.width) - x, inside(bottom + edge, picture.height) - y];
}

/** The square the list shows: around what was circled, or the top of the screen. */
export function cropFor(mark: Mark | null, width: number, height: number): { x: number; y: number; side: number } {
  const most = Math.min(width, height);
  if (!mark) return { x: (width - most) / 2, y: 0, side: most };
  const side = Math.min(most, Math.max(mark[2] * 1.3, mark[3] * 1.3, most * 0.4));
  const around = (start: number, length: number, room: number) =>
    Math.min(room - side, Math.max(0, start + length / 2 - side / 2));
  return { x: around(mark[0], mark[2], width), y: around(mark[1], mark[3], height), side };
}

// ---- Words ----

const EMAIL = /[^\s@<>()·,;]+@[^\s@<>()·,;]+\.[^\s@<>()·,;]+/g;

/** As many dots, so nothing around it moves. */
export const dotsFor = (text: string): string => '•'.repeat(text.length);

/** An email on the screen (the profile, Sign in) is blanked out before the picture is drawn. */
export const hideEmails = (text: string): string => text.replace(EMAIL, dotsFor);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const day = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return date.getFullYear() === now.getFullYear() ? day : `${day}, ${date.getFullYear()}`;
}

/** What the list calls an item: its words, cut short, or that there are none. */
export function titleOf(item: { words: string }): string {
  const words = item.words.replace(/\s+/g, ' ').trim();
  if (!words) return 'Circled on the picture';
  return words.length <= 90 ? words : words.slice(0, 89).trimEnd() + '…';
}

/** The list in the order things matter to the reader: what needs them first, what's done last. */
export function groupItems(items: readonly ListedItem[]): { title: string; items: ListedItem[] }[] {
  const groups: [title: string, belongs: (item: ListedItem) => boolean][] = [
    ['Question for you', (item) => item.status === 'question' && item.mine],
    ['Ready to try', (item) => item.status === 'testing'],
    ['Waiting for their answer', (item) => item.status === 'question' && !item.mine],
    ['Not done yet', (item) => item.status === 'new'],
    ['Waiting to go live', (item) => item.status === 'good'],
    ['Done', (item) => item.status === 'live' || item.status === 'closed'],
  ];
  return groups.map(([title, belongs]) => ({ title, items: items.filter(belongs) })).filter((group) => group.items.length);
}

/** The answer that is on the table now, and what was said before it. */
export function splitReplies(item: Pick<Item, 'status' | 'replies'>): { current: Reply | null; before: Reply[] } {
  const open = item.status === 'question' || item.status === 'testing' || item.status === 'closed';
  const at = open ? item.replies.map((reply) => reply.kind).lastIndexOf(item.status as ReplyKind) : -1;
  return { current: item.replies[at] ?? null, before: item.replies.filter((_, i) => i !== at) };
}
