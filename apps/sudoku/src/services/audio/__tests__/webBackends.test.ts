import {
  createWebAudioSoundBackend,
  createWebVibrationBackend,
  isWebPlatform,
  type AudioContextLike,
} from '../webBackends';
import type { ToneSpec } from '../types';

/* -------------------------------------------------------------------------- */
/* Fake Web Audio                                                             */
/* -------------------------------------------------------------------------- */

type ParamEvent = { kind: 'set' | 'linear' | 'exp'; value: number; time: number };

class FakeParam {
  value = 0;
  readonly events: ParamEvent[] = [];
  setValueAtTime(value: number, time: number): void {
    this.events.push({ kind: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number): void {
    this.events.push({ kind: 'linear', value, time });
  }
  exponentialRampToValueAtTime(value: number, time: number): void {
    this.events.push({ kind: 'exp', value, time });
  }
  /** Highest value this param was ever ramped to. */
  peak(): number {
    return this.events.reduce((max, e) => Math.max(max, e.value), 0);
  }
}

class FakeGain {
  readonly gain = new FakeParam();
  connectedTo: unknown = null;
  disconnected = false;
  connect(destination: unknown): void {
    this.connectedTo = destination;
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeOscillator {
  type = '';
  readonly frequency = new FakeParam();
  connectedTo: unknown = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  connect(destination: unknown): void {
    this.connectedTo = destination;
  }
  start(when: number): void {
    this.startedAt = when;
  }
  stop(when: number): void {
    this.stoppedAt = when;
  }
  disconnect(): void {
    /* no-op */
  }
}

class FakeAudioContext {
  state: string;
  currentTime = 10;
  readonly destination = { id: 'speakers' };
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  resumeCalls = 0;

  constructor(initialState: string = 'running') {
    this.state = initialState;
  }
  createOscillator(): FakeOscillator {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  }
  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
}

function asContext(ctx: FakeAudioContext): AudioContextLike {
  return ctx as unknown as AudioContextLike;
}

const TONE: ToneSpec = { wave: 'sine', freqHz: 440, durationMs: 100, peakGain: 0.2 };

/* -------------------------------------------------------------------------- */

describe('web audio sound backend', () => {
  test('does not create an AudioContext until a sound actually plays', () => {
    const ctx = new FakeAudioContext();
    const create = jest.fn(() => asContext(ctx));

    const backend = createWebAudioSoundBackend({ createContext: create, isWebPlatform: () => true });

    // Construction and capability probing must stay inert: browsers warn or throw if an
    // AudioContext is created before a user gesture.
    expect(create).not.toHaveBeenCalled();
    expect(backend.isSupported()).toBe(true);
    expect(create).not.toHaveBeenCalled();

    backend.play([TONE], 1);
    expect(create).toHaveBeenCalledTimes(1);

    // The context is shared, not recreated per sound.
    backend.play([TONE], 1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(ctx.oscillators).toHaveLength(2);
  });

  test('resumes a suspended context on the first sound', () => {
    const ctx = new FakeAudioContext('suspended');
    const backend = createWebAudioSoundBackend({ createContext: () => asContext(ctx), isWebPlatform: () => true });

    backend.play([TONE], 1);

    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.oscillators).toHaveLength(1);
  });

  test('builds an oscillator with the requested wave, pitch and envelope', () => {
    const ctx = new FakeAudioContext();
    const backend = createWebAudioSoundBackend({ createContext: () => asContext(ctx), isWebPlatform: () => true });

    backend.play([{ wave: 'triangle', freqHz: 196, endFreqHz: 164.81, durationMs: 220, peakGain: 0.2 }], 1);

    const osc = ctx.oscillators[0];
    const gain = ctx.gains[0];
    expect(osc?.type).toBe('triangle');
    expect(osc?.frequency.events[0]).toMatchObject({ kind: 'set', value: 196 });
    // The glide target is ramped, not jumped to.
    expect(osc?.frequency.events[1]).toMatchObject({ kind: 'linear', value: 164.81 });

    // Envelope: starts silent, rises to peak, decays back to silence.
    expect(gain?.gain.events[0]?.value).toBeLessThan(0.001);
    expect(gain?.gain.events[1]?.value).toBeCloseTo(0.2, 5);
    expect(gain?.gain.events[2]?.value).toBeLessThan(0.001);

    // Wired to the speakers, and stopped after the decay finishes.
    expect(osc?.connectedTo).toBe(gain);
    expect(gain?.connectedTo).toBe(ctx.destination);
    expect(osc?.startedAt).toBe(ctx.currentTime);
    expect(osc?.stoppedAt).toBeGreaterThan(ctx.currentTime + 0.22);
  });

  test('scales peak gain by the master volume', () => {
    const ctx = new FakeAudioContext();
    const backend = createWebAudioSoundBackend({ createContext: () => asContext(ctx), isWebPlatform: () => true });

    backend.play([TONE], 0.5);
    expect(ctx.gains[0]?.gain.peak()).toBeCloseTo(0.1, 5);

    backend.play([TONE], 0.25);
    expect(ctx.gains[1]?.gain.peak()).toBeCloseTo(0.05, 5);
  });

  test('a master volume of zero schedules nothing and never opens a context', () => {
    const create = jest.fn(() => asContext(new FakeAudioContext()));
    const backend = createWebAudioSoundBackend({ createContext: create, isWebPlatform: () => true });

    backend.play([TONE], 0);

    expect(create).not.toHaveBeenCalled();
  });

  test('delayed notes are scheduled forward in time', () => {
    const ctx = new FakeAudioContext();
    const backend = createWebAudioSoundBackend({ createContext: () => asContext(ctx), isWebPlatform: () => true });

    backend.play(
      [
        { wave: 'sine', freqHz: 523.25, durationMs: 140, peakGain: 0.2, delayMs: 0 },
        { wave: 'sine', freqHz: 659.25, durationMs: 140, peakGain: 0.2, delayMs: 110 },
      ],
      1,
    );

    expect(ctx.oscillators[0]?.startedAt).toBeCloseTo(10, 5);
    expect(ctx.oscillators[1]?.startedAt).toBeCloseTo(10.11, 5);
  });

  test('is unsupported and silent when the platform is not web', () => {
    const create = jest.fn(() => asContext(new FakeAudioContext()));
    const backend = createWebAudioSoundBackend({ createContext: create, isWebPlatform: () => false });

    expect(backend.isSupported()).toBe(false);
    expect(() => backend.play([TONE], 1)).not.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  test('is unsupported and silent when the browser has no Web Audio API', () => {
    const backend = createWebAudioSoundBackend({ createContext: null, isWebPlatform: () => true });

    expect(backend.isSupported()).toBe(false);
    expect(() => backend.play([TONE], 1)).not.toThrow();
  });

  test('never throws when constructing the context throws, and stops retrying', () => {
    const create = jest.fn(() => {
      throw new Error('audio blocked');
    });
    const backend = createWebAudioSoundBackend({ createContext: create, isWebPlatform: () => true });

    expect(() => backend.play([TONE], 1)).not.toThrow();
    expect(backend.isSupported()).toBe(false);

    backend.play([TONE], 1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('never throws when scheduling throws mid-flight', () => {
    const ctx = new FakeAudioContext();
    ctx.createOscillator = () => {
      throw new Error('too many nodes');
    };
    const backend = createWebAudioSoundBackend({ createContext: () => asContext(ctx), isWebPlatform: () => true });

    expect(() => backend.play([TONE], 1)).not.toThrow();
  });

  test('never throws on a closed context', () => {
    const ctx = new FakeAudioContext('closed');
    const backend = createWebAudioSoundBackend({ createContext: () => asContext(ctx), isWebPlatform: () => true });

    expect(() => backend.play([TONE], 1)).not.toThrow();
    expect(ctx.oscillators).toHaveLength(0);
  });

  test('the default backend is unsupported and silent outside a browser', () => {
    // Jest runs this in node: no window, no AudioContext.
    expect(isWebPlatform()).toBe(false);
    const backend = createWebAudioSoundBackend();
    expect(backend.isSupported()).toBe(false);
    expect(() => backend.play([TONE], 1)).not.toThrow();
  });
});

describe('web vibration backend', () => {
  test('passes a single duration straight through', () => {
    const vibrate = jest.fn();
    const backend = createWebVibrationBackend({ getVibrate: () => vibrate, isWebPlatform: () => true });

    expect(backend.isSupported()).toBe(true);
    backend.vibrate(35);
    expect(vibrate).toHaveBeenCalledWith(35);
  });

  test('passes a pattern through as a mutable copy', () => {
    const vibrate = jest.fn();
    const backend = createWebVibrationBackend({ getVibrate: () => vibrate, isWebPlatform: () => true });
    const pattern: readonly number[] = [30, 60, 30];

    backend.vibrate(pattern);

    expect(vibrate).toHaveBeenCalledWith([30, 60, 30]);
    expect(vibrate.mock.calls[0]?.[0]).not.toBe(pattern);
  });

  test('is unsupported and silent when navigator.vibrate is missing (e.g. iOS Safari)', () => {
    const backend = createWebVibrationBackend({ getVibrate: () => null, isWebPlatform: () => true });

    expect(backend.isSupported()).toBe(false);
    expect(() => backend.vibrate(35)).not.toThrow();
  });

  test('is unsupported and silent when the platform is not web', () => {
    const vibrate = jest.fn();
    const backend = createWebVibrationBackend({ getVibrate: () => vibrate, isWebPlatform: () => false });

    expect(backend.isSupported()).toBe(false);
    backend.vibrate(35);
    expect(vibrate).not.toHaveBeenCalled();
  });

  test('never throws when the browser blocks vibration', () => {
    const backend = createWebVibrationBackend({
      getVibrate: () => () => {
        throw new Error('vibration blocked by permissions policy');
      },
      isWebPlatform: () => true,
    });

    expect(() => backend.vibrate([30, 60, 30])).not.toThrow();
  });

  test('the default backend is unsupported and silent outside a browser', () => {
    const backend = createWebVibrationBackend();
    expect(backend.isSupported()).toBe(false);
    expect(() => backend.vibrate(35)).not.toThrow();
  });
});
