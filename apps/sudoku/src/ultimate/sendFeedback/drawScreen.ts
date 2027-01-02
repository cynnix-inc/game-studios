import { snapdom } from '@zumer/snapdom';

import { dotsFor, hideEmails } from './model';
import { canvasOf, type Picture } from './picture';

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
export const isEmpty = (picture: HTMLCanvasElement) => glance(picture).every((value, i, all) => Math.abs(value - all[i % 4]!) < 4);

/** The screen as it is now, without the feedback screens and the button. */
export async function drawScreen(): Promise<Picture> {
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
