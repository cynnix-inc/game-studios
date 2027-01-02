import { cropFor, markOf, type Line, type Mark } from './model';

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

export function canvasOf(width: number, height: number): [canvas: HTMLCanvasElement, pen: CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: width < 100 });
  if (!pen) throw new Error('no canvas');
  return [canvas, pen];
}

export async function takePicture(): Promise<Picture> {
  const slow = new Promise<never>((_, failed) => setTimeout(() => failed(new Error('slow')), 12_000));
  const take = async () => {
    // Only the few who send feedback ever load this, on their first tap.
    const { drawScreen, isEmpty } = await import('./drawScreen');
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
