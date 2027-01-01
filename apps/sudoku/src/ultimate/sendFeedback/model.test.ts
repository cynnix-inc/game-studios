import {
  cropFor, finishLine, groupItems, hideEmails, keyInHash, linkFor, markOf, shortDate, siteOf, splitReplies, TEST_SITE, titleOf,
  type FeedbackStatus, type Line, type ListedItem, type Reply,
} from './model';

const KEY = '0123456789abcdef0123456789abcdef';
const picture = { width: 824, height: 1784, scale: 2 };

describe('the private link', () => {
  test('is read back from the address it makes', () => {
    const link = linkFor(TEST_SITE, KEY);
    expect(link).toBe(`https://stage.sudoku.cynnix.com/#feedback=${KEY}`);
    expect(keyInHash(new URL(link).hash)).toBe(KEY);
  });

  test.each(['', '#', '#access_token=abc', `#feedback=${KEY}0`, '#feedback=', `#feedback=${KEY.toUpperCase()}`, `#x&feedback=${KEY}`])(
    'anything else in the address is left alone: %s', (hash) => expect(keyInHash(hash)).toBeNull());

  test('the address tells the live site from the rest', () => {
    expect(siteOf('https://sudoku.cynnix.com')).toBe('live');
    expect(siteOf(TEST_SITE)).toBe('test');
    expect(siteOf('http://127.0.0.1:4401')).toBe('test');
  });
});

describe('what was circled', () => {
  test('a tap becomes a ring around the spot', () => {
    const ring = finishLine([[400, 600], [404, 603]], 2);
    expect(ring).toHaveLength(41);
    for (const [x, y] of ring) expect(Math.hypot(x - 400, y - 600)).toBeCloseTo(52);
    expect(ring[0]![0]).toBeCloseTo(ring[40]![0]);
  });

  test('a longer line stays as it was drawn', () => {
    const line: Line = [[100, 100], [140, 100], [140, 160]];
    expect(finishLine(line, 2)).toBe(line);
  });

  test('the box goes around every line, with the width of the line, and stays on the picture', () => {
    expect(markOf([], picture)).toBeNull();
    expect(markOf([[[100, 200], [300, 260]], [[150, 180], [160, 400]]], picture)).toEqual([89, 169, 222, 242]);
    const [x, y, width, height] = markOf([[[2, 3], [823, 1783]]], picture)!;
    expect([x, y, x + width, y + height]).toEqual([0, 0, 824, 1784]);
  });

  test.each([
    ['in the middle', [400, 800, 60, 60]], ['in a corner', [0, 0, 40, 40]], ['at the far end', [780, 1740, 44, 44]],
    ['nearly everything', [0, 20, 824, 1700]],
  ] as const)('the small picture shows it, %s', (_, mark) => {
    const { x, y, side } = cropFor(mark, picture.width, picture.height);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(x + side).toBeLessThanOrEqual(picture.width);
    expect(y + side).toBeLessThanOrEqual(picture.height);
    const [middle, centre] = [mark[0] + mark[2] / 2, mark[1] + mark[3] / 2];
    expect(middle).toBeGreaterThanOrEqual(x);
    expect(middle).toBeLessThanOrEqual(x + side);
    expect(centre).toBeGreaterThanOrEqual(y);
    expect(centre).toBeLessThanOrEqual(y + side);
  });

  test('with nothing circled it shows the top of the screen', () => {
    expect(cropFor(null, 824, 1784)).toEqual({ x: 0, y: 0, side: 824 });
    expect(cropFor(null, 1600, 1000)).toEqual({ x: 300, y: 0, side: 1000 });
  });
});

describe('words', () => {
  test('emails are blanked out, and nothing else is', () => {
    expect(hideEmails('Signed in as a.b+1@example.co.uk, since May')).toBe('Signed in as ' + '•'.repeat(19) + ', since May');
    expect(hideEmails('1:02:33 · Row 1 · Column 8 @ 5')).toBe('1:02:33 · Row 1 · Column 8 @ 5');
  });

  test('a date has its year only when that is not this one', () => {
    const now = new Date(2027, 0, 15);
    expect(shortDate(new Date(2027, 0, 2, 12).toISOString(), now)).toBe('Jan 2');
    expect(shortDate(new Date(2026, 11, 31, 12).toISOString(), now)).toBe('Dec 31, 2026');
  });

  test('a title is the words on one line, cut short', () => {
    expect(titleOf({ words: ' Bigger\nnotes ' })).toBe('Bigger notes');
    expect(titleOf({ words: '' })).toBe('Circled on the picture');
    expect(titleOf({ words: 'word '.repeat(60) }).length).toBeLessThanOrEqual(90);
  });
});

describe('the list', () => {
  const item = (id: number, status: FeedbackStatus, mine = true): ListedItem =>
    ({ id, status, mine, by: 'Anna', created_at: '', place: 'Home', words: '', unread: false, small: null });

  test('puts what needs the reader first, and never drops an item', () => {
    const all = [item(1, 'closed'), item(2, 'live'), item(3, 'good'), item(4, 'new'), item(5, 'question', false), item(6, 'testing', false), item(7, 'question')];
    const groups = groupItems(all);
    expect(groups.map((group) => [group.title, group.items.map(({ id }) => id)])).toEqual([
      ['Question for you', [7]], ['Ready to try', [6]], ['Waiting for an answer from them', [5]], ['Not done yet', [4]],
      ['Waiting to go live', [3]], ['Done', [1, 2]],
    ]);
  });
});

describe('the answer on the table', () => {
  const reply = (kind: Reply['kind'], words: string = kind): Reply => ({ kind, words, created_at: '', mine: false, by: '' });

  test('is the last one of where the item stands, and the rest came before', () => {
    const replies = [reply('question'), reply('answer'), reply('testing', 'first'), reply('not_yet'), reply('testing', 'second'), reply('note')];
    const { current, before } = splitReplies({ status: 'testing', replies });
    expect(current?.words).toBe('second');
    expect(before.map(({ words }) => words)).toEqual(['question', 'answer', 'first', 'not_yet', 'note']);
  });

  test.each(['new', 'good', 'live'] as const)('is nobody’s turn while it is %s', (status) => {
    const replies = [reply('testing'), reply('good')];
    expect(splitReplies({ status, replies })).toEqual({ current: null, before: replies });
  });
});
