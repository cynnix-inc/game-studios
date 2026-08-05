import { celebrationTimings } from './celebration';
import type { ReducedMotionSetting } from './reducedMotion';

describe('celebrationTimings', () => {
  it('holds completely still when the user prefers reduced motion', () => {
    const t = celebrationTimings({ reducedMotion: true });
    expect(t.animate).toBe(false);
    expect(t.iconPopMs).toBe(0);
    expect(t.ringPulseMs).toBe(0);
    expect(t.ringPulses).toBe(0);
    expect(t.statsFadeMs).toBe(0);
  });

  it('celebrates when there is no reduced-motion preference', () => {
    const t = celebrationTimings({ reducedMotion: false });
    expect(t.animate).toBe(true);
    expect(t.iconPopMs).toBeGreaterThan(0);
    expect(t.ringPulses).toBeGreaterThan(0);
  });

  it('treats an unknown preference as no preference', () => {
    const reducedMotion: ReducedMotionSetting = null;
    expect(celebrationTimings({ reducedMotion }).animate).toBe(true);
  });

  it('never pulses forever', () => {
    expect(celebrationTimings({ reducedMotion: false }).ringPulses).toBeLessThanOrEqual(3);
  });
});
