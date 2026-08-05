import { createFeedbackService } from '../feedbackService';
import type { FeedbackSettings, SoundBackend, ToneSpec, VibrationBackend } from '../types';

type PlayedSound = { tones: readonly ToneSpec[]; volume: number };

function makeHarness(settings: Partial<FeedbackSettings> = {}) {
  const played: PlayedSound[] = [];
  const vibrated: Array<number | readonly number[]> = [];

  const current: FeedbackSettings = {
    soundEnabled: true,
    hapticsEnabled: true,
    soundVolume: 70,
    ...settings,
  };

  let soundSupported = true;
  let hapticsSupported = true;

  const sound: SoundBackend = {
    isSupported: () => soundSupported,
    play: (tones, volume) => {
      played.push({ tones, volume });
    },
  };
  const vibration: VibrationBackend = {
    isSupported: () => hapticsSupported,
    vibrate: (pattern) => {
      vibrated.push(pattern);
    },
  };

  const service = createFeedbackService({ sound, vibration, readSettings: () => current });

  return {
    service,
    played,
    vibrated,
    setSettings: (patch: Partial<FeedbackSettings>) => Object.assign(current, patch),
    setSoundSupported: (v: boolean) => {
      soundSupported = v;
    },
    setHapticsSupported: (v: boolean) => {
      hapticsSupported = v;
    },
  };
}

describe('feedback service: respects the persisted settings', () => {
  test('plays a distinct, non-empty sound for each game moment', () => {
    const h = makeHarness();

    h.service.playDigitPlaced();
    h.service.playButtonTap();
    h.service.playMistake();
    h.service.playWin();

    expect(h.played).toHaveLength(4);
    for (const entry of h.played) {
      expect(entry.tones.length).toBeGreaterThan(0);
    }

    const [digit, tap, mistake, win] = h.played;
    // Mistake must be clearly lower than the placement tap so the two never blur together.
    expect(mistake?.tones[0]?.freqHz).toBeLessThan(digit?.tones[0]?.freqHz ?? 0);
    expect(tap?.tones[0]?.freqHz).toBeLessThan(digit?.tones[0]?.freqHz ?? 0);
    // Win is a rising arpeggio: several notes, each higher than the last.
    const winFreqs = (win?.tones ?? []).map((t) => t.freqHz);
    expect(winFreqs.length).toBeGreaterThan(2);
    for (let i = 1; i < winFreqs.length; i += 1) {
      expect(winFreqs[i]).toBeGreaterThan(winFreqs[i - 1] ?? 0);
    }
  });

  test('sounds are short and quiet enough for a calm puzzle game', () => {
    const h = makeHarness();
    h.service.playDigitPlaced();
    h.service.playMistake();
    h.service.playWin();

    for (const entry of h.played) {
      for (const tone of entry.tones) {
        expect(tone.durationMs).toBeLessThanOrEqual(300);
        expect(tone.peakGain).toBeGreaterThan(0);
        expect(tone.peakGain).toBeLessThanOrEqual(0.3);
      }
    }
  });

  test('nothing plays when sound is disabled, but haptics still fire', () => {
    const h = makeHarness({ soundEnabled: false });

    h.service.playDigitPlaced();
    h.service.playMistake();
    h.service.playWin();
    h.service.feedbackMistake();

    expect(h.played).toHaveLength(0);
    expect(h.vibrated).toHaveLength(1);
  });

  test('nothing vibrates when haptics are disabled, but sound still plays', () => {
    const h = makeHarness({ hapticsEnabled: false });

    h.service.vibrateMistake();
    h.service.vibrateWin();
    h.service.feedbackWin();

    expect(h.vibrated).toHaveLength(0);
    expect(h.played).toHaveLength(1);
  });

  test('volume is applied as a 0..1 multiplier', () => {
    const h = makeHarness({ soundVolume: 70 });
    h.service.playDigitPlaced();
    expect(h.played[0]?.volume).toBeCloseTo(0.7, 5);

    h.setSettings({ soundVolume: 25 });
    h.service.playDigitPlaced();
    expect(h.played[1]?.volume).toBeCloseTo(0.25, 5);

    h.setSettings({ soundVolume: 100 });
    h.service.playDigitPlaced();
    expect(h.played[2]?.volume).toBeCloseTo(1, 5);
  });

  test('volume of zero plays nothing at all', () => {
    const h = makeHarness({ soundVolume: 0 });
    h.service.playDigitPlaced();
    h.service.playWin();
    expect(h.played).toHaveLength(0);
  });

  test('out-of-range volumes are clamped rather than trusted', () => {
    const h = makeHarness({ soundVolume: 500 });
    h.service.playDigitPlaced();
    expect(h.played[0]?.volume).toBe(1);

    h.setSettings({ soundVolume: -20 });
    h.service.playDigitPlaced();
    expect(h.played).toHaveLength(1);
  });

  test('settings are re-read on every call, so a toggle takes effect immediately', () => {
    const h = makeHarness();
    h.service.playDigitPlaced();
    h.setSettings({ soundEnabled: false });
    h.service.playDigitPlaced();
    h.setSettings({ soundEnabled: true });
    h.service.playDigitPlaced();

    expect(h.played).toHaveLength(2);
  });
});

describe('feedback service: unsupported platforms and broken APIs', () => {
  test('is a silent no-op when the platform cannot play sound', () => {
    const h = makeHarness();
    h.setSoundSupported(false);

    h.service.playDigitPlaced();
    h.service.playMistake();
    h.service.feedbackWin();

    expect(h.service.isSoundSupported()).toBe(false);
    expect(h.played).toHaveLength(0);
    // Haptics are independent: losing audio must not mute vibration.
    expect(h.vibrated).toHaveLength(1);
  });

  test('is a silent no-op when the browser cannot vibrate', () => {
    const h = makeHarness();
    h.setHapticsSupported(false);

    h.service.vibrateMistake();
    h.service.feedbackDigitPlaced();

    expect(h.service.isHapticsSupported()).toBe(false);
    expect(h.vibrated).toHaveLength(0);
    expect(h.played).toHaveLength(1);
  });

  test('never throws when the underlying APIs throw', () => {
    const boom = () => {
      throw new Error('audio device exploded');
    };
    const service = createFeedbackService({
      sound: { isSupported: () => true, play: boom },
      vibration: { isSupported: () => true, vibrate: boom },
      readSettings: () => ({ soundEnabled: true, hapticsEnabled: true, soundVolume: 70 }),
    });

    expect(() => {
      service.playDigitPlaced();
      service.playButtonTap();
      service.playMistake();
      service.playWin();
      service.vibrateDigitPlaced();
      service.vibrateMistake();
      service.vibrateWin();
      service.feedbackDigitPlaced();
      service.feedbackMistake();
      service.feedbackWin();
    }).not.toThrow();
  });

  test('never throws when reading settings throws', () => {
    const service = createFeedbackService({
      sound: { isSupported: () => true, play: () => undefined },
      vibration: { isSupported: () => true, vibrate: () => undefined },
      readSettings: () => {
        throw new Error('settings store unavailable');
      },
    });

    expect(() => {
      service.feedbackDigitPlaced();
      service.feedbackMistake();
      service.feedbackWin();
    }).not.toThrow();
  });

  test('capability probes never throw, they report false', () => {
    const service = createFeedbackService({
      sound: {
        isSupported: () => {
          throw new Error('nope');
        },
        play: () => undefined,
      },
      vibration: {
        isSupported: () => {
          throw new Error('nope');
        },
        vibrate: () => undefined,
      },
      readSettings: () => ({ soundEnabled: true, hapticsEnabled: true, soundVolume: 70 }),
    });

    expect(service.isSoundSupported()).toBe(false);
    expect(service.isHapticsSupported()).toBe(false);
  });
});
