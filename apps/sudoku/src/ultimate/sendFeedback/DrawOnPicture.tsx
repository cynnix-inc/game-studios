import React from 'react';
import { View } from 'react-native';

import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius } from '../../theme/tokens';
import { finishLine, type Line, type Point } from './model';
import { drawLines, type Picture } from './picture';

const FILL = { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' } as const;
/** A finger that lifts while it still moves is a flick to Chrome, which then swallows the next tap: the one on Send. */
const noFlick = (event: TouchEvent) => event.preventDefault();

/** The picture of the screen, as large as fits, to draw on with a finger or the mouse. Web only. */
export function DrawOnPicture({ picture, lines, locked, onLines, onTouch }: {
  picture: Picture;
  lines: readonly Line[];
  /** While it's being sent. */
  locked: boolean;
  onLines: (lines: readonly Line[]) => void;
  /** Before a line starts. True when the touch was for something else (putting the keyboard away). */
  onTouch: () => boolean;
}) {
  const { theme } = useMakeTheme();
  const [room, setRoom] = React.useState({ width: 0, height: 0 });
  const ink = React.useRef<HTMLCanvasElement | null>(null);
  const line = React.useRef<Point[] | null>(null);

  const redraw = () => {
    const pen = ink.current?.getContext('2d');
    if (!pen) return;
    pen.clearRect(0, 0, picture.width, picture.height);
    drawLines(pen, line.current ? [...lines, line.current] : lines, picture.scale);
  };
  // Every time it's drawn on screen: a canvas that was just made, or that changed size, is empty.
  React.useLayoutEffect(redraw);

  const at = (event: { clientX: number; clientY: number }): Point => {
    const box = ink.current!.getBoundingClientRect();
    const part = (value: number) => Math.min(1, Math.max(0, value));
    return [part((event.clientX - box.left) / box.width) * picture.width, part((event.clientY - box.top) / box.height) * picture.height];
  };
  const lift = () => {
    if (!line.current) return;
    const done = finishLine(line.current, picture.scale);
    line.current = null;
    onLines([...lines, done]);
  };

  const by = Math.min((room.width - 2) / picture.width, (room.height - 2) / picture.height);
  return (
    <View onLayout={({ nativeEvent: { layout } }) => setRoom({ width: layout.width, height: layout.height })}
      style={{ flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {/* With the keyboard up on a small phone, nothing could be made out on what's left. */}
      {room.height >= 70 ? (
        <View style={{
          width: Math.floor(picture.width * by) + 2, height: Math.floor(picture.height * by) + 2,
          borderWidth: 1, borderColor: theme.control.border, borderRadius: radius.md, overflow: 'hidden',
        }}>
          <div style={FILL} ref={(holder) => {
            Object.assign(picture.canvas.style, FILL);
            if (holder && picture.canvas.parentElement !== holder) holder.replaceChildren(picture.canvas);
          }} />
          <canvas
            ref={(canvas) => {
              ink.current = canvas;
              // React's own onTouchStart can't do this: it listens passively.
              canvas?.addEventListener('touchstart', noFlick, { passive: false });
            }}
            data-testid="feedback-ink"
            role="img"
            aria-label="The screen as it was. Draw on it to circle something."
            width={picture.width}
            height={picture.height}
            style={{ ...FILL, touchAction: 'none', cursor: 'crosshair' }}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button > 0 || locked) return;
              event.preventDefault();
              if (onTouch()) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              line.current = [at(event)];
              redraw();
            }}
            onPointerMove={(event) => {
              if (!line.current || !event.isPrimary) return;
              const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
              line.current.push(...(steps.length ? steps : [event]).map(at));
              redraw();
            }}
            onPointerUp={lift}
            onPointerCancel={lift}
          />
        </View>
      ) : null}
    </View>
  );
}
