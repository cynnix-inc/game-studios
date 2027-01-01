import { cropFor, dotsFor, hideEmails, markOf, type Line, type Mark } from './model';

/**
 * The picture of the screen, drawn on the device from the page itself (a website can't take a real
 * screenshot), so nothing outside the game is involved. Ported from another app, where the same
 * library and steps were tried on real phones.
 */
export type Picture = {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** How many of its dots make one pixel of the page. */
  scale: number;
};

/** The feedback screens leave themselves out of it, and so does the button. */
export const FEEDBACK_SCREEN = { dataSet: { feedback: 'screen' } } as object;
export const FEEDBACK_BUTTON = { dataSet: { feedback: 'button' } } as object;

function canvasOf(width: number, height: number): [canvas: HTMLCanvasElement, pen: CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: width < 100 });
  if (!pen) throw new Error('no canvas');
  return [canvas, pen];
}

/** Blanks out emails in the copy the picture is drawn from. The page itself doesn't change. */
function hidePrivate(copy: Element): void {
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    const shown = hideEmails(text.data);
    if (shown !== text.data) text.data = shown;
  }
  copy.querySelectorAll('input').forEach((field) => {
    if (!field.value) return;
    const shown = field.type === 'email' ? dotsFor(field.value) : hideEmails(field.value);
    field.value = shown;
    field.setAttribute('value', shown);
  });
  // Still there, so nothing beside it moves, but not in the way.
  copy.querySelectorAll<HTMLElement>('[data-feedback="button"]').forEach((button) => { button.style.opacity = '0'; });
}

/** The colours of a picture, very small. */
function glance(picture: HTMLCanvasElement): Uint8ClampedArray {
  const [, pen] = canvasOf(48, 48);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, 0, 0, 48, 48);
  return pen.getImageData(0, 0, 48, 48).data;
}
/** One flat colour isn't a picture of a screen. */
const isEmpty = (picture: HTMLCanvasElement) => glance(picture).every((value, i, all) => Math.abs(value - all[i % 4]!) < 4);

async function drawScreen(): Promise<Picture> {
  // Only the few who send feedback ever load this, on their first tap.
  const { snapdom } = await import('@zumer/snapdom');
  const [width, height] = [document.documentElement.clientWidth, window.innerHeight];
  // At most 1600 across and 2 million dots: sharp enough to read a pencil note, small enough to send.
  const scale = Math.min(2, 1600 / Math.max(width, height), Math.sqrt(2e6 / (width * height)));
  let blanked = false;
  const copy = await snapdom(document.documentElement, {
    dpr: scale,
    embedFonts: true,
    // The page as it is now, never one it remembered.
    invalidate: true,
    clip: { x: window.scrollX, y: window.scrollY, width, height },
    exclude: ['[data-feedback="screen"]'],
    excludeMode: 'remove',
    plugins: [{
      name: 'hide-private',
      afterClone({ clone }) {
        if (!clone) return;
        hidePrivate(clone);
        blanked = true;
      },
    }],
  });
  // Never a picture that skipped the blanking.
  if (!blanked) throw new Error('not blanked');
  const [drawn] = canvasOf(1, 1);
  const [canvas, pen] = canvasOf(Math.floor(width * scale), Math.floor(height * scale));
  const draw = async () => {
    await copy.toCanvas({ canvas: drawn });
    pen.fillStyle = getComputedStyle(document.body).backgroundColor;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(drawn, 0, 0);
    return glance(canvas);
  };
  // Safari is late with images: the first drawing can leave them out. So until two in a row look the same.
  let before: Uint8ClampedArray | null = null;
  let now = await draw();
  for (let tries = 0; tries < 4 && !(before && now.every((value, i) => Math.abs(value - before![i]!) < 4)); tries++) {
    [before, now] = [now, await draw()];
  }
  // Gives a phone its memory back right away.
  drawn.width = drawn.height = 0;
  return { canvas, width: canvas.width, height: canvas.height, scale };
}

export async function takePicture(): Promise<Picture> {
  const slow = new Promise<never>((_, failed) => setTimeout(() => failed(new Error('slow')), 12_000));
  const take = async () => {
    const first = await drawScreen();
    if (!isEmpty(first.canvas)) return first;
    const again = await drawScreen();
    if (isEmpty(again.canvas)) throw new Error('empty');
    return again;
  };
  return Promise.race([take(), slow]);
}

/**
 * White under red, to show on any colour. Lines go through the middles of what the finger touched,
 * so they bend smoothly.
 */
export function drawLines(pen: CanvasRenderingContext2D, lines: readonly Line[], scale: number): void {
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  for (const [colour, width] of [['#ffffffd9', 11], ['#e02b20', 6]] as const) {
    pen.strokeStyle = colour;
    pen.lineWidth = width * scale;
    for (const line of lines) {
      const [first, last] = [line[0], line[line.length - 1]];
      if (!first || !last) continue;
      pen.beginPath();
      pen.moveTo(...first);
      for (let i = 1; i < line.length - 1; i++) {
        const [here, next] = [line[i]!, line[i + 1]!];
        pen.quadraticCurveTo(...here, (here[0] + next[0]) / 2, (here[1] + next[1]) / 2);
      }
      pen.lineTo(...last);
      pen.stroke();
    }
  }
}

/** As base64, at the best quality that stays under what the database takes. */
function jpegOf(canvas: HTMLCanvasElement, most: number): string {
  let data = '';
  for (const quality of [0.88, 0.7, 0.5]) {
    data = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
    if (data.length * 0.75 <= most) break;
  }
  return data;
}

const SMALL = 144;

/** What is sent: the picture with the drawing on it, a small square for the list, and where the drawing is. */
export function composePicture(picture: Picture, lines: readonly Line[]): { jpeg: string; small: string; mark: Mark | null } {
  const [whole, pen] = canvasOf(picture.width, picture.height);
  pen.drawImage(picture.canvas, 0, 0);
  drawLines(pen, lines, picture.scale);
  const mark = markOf(lines, picture);
  const { x, y, side } = cropFor(mark, picture.width, picture.height);
  const [small, smallPen] = canvasOf(SMALL, SMALL);
  smallPen.imageSmoothingQuality = 'high';
  smallPen.drawImage(whole, x, y, side, side, 0, 0, SMALL, SMALL);
  return { jpeg: jpegOf(whole, 1_450_000), small: jpegOf(small, 55_000), mark };
}
