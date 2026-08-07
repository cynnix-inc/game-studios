import { createSaveService } from '@cynnix-studios/game-foundation';
import { DIFFICULTIES, type Difficulty } from '@cynnix-studios/sudoku-core';

// Remembers the player's last free-play choice (game type + difficulty) so the
// home card can quick-start a new game with one tap. Written on every free-play
// start; read by the menu. Same storage pattern as `lockModePreference`.

const GAME_KEY = 'sudoku';
const SLOT = 'lastFreePlaySetup';
const WEB_KEY = 'lastFreePlaySetup';

export type LastFreePlaySetup = { variantId: string; difficulty: Difficulty };

const saveService = createSaveService();

function parseSetup(data: unknown): LastFreePlaySetup | null {
  if (!data || typeof data !== 'object') return null;
  const variantId = (data as { variantId?: unknown }).variantId;
  const difficulty = (data as { difficulty?: unknown }).difficulty;
  if (typeof variantId !== 'string' || variantId.length === 0) return null;
  if (typeof difficulty !== 'string' || !(DIFFICULTIES as readonly string[]).includes(difficulty)) return null;
  return { variantId, difficulty: difficulty as Difficulty };
}

// No react-native import here: this module is loaded by the player store, which jest tests import,
// and react-native is ESM that breaks jest parsing (same reason telemetry.ts imports it lazily).
// `localStorage` existing is a sufficient web check — it is undefined on native and in node.
export async function readLastFreePlaySetup(): Promise<LastFreePlaySetup | null> {
  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(WEB_KEY);
    if (raw == null) return null;
    try {
      return parseSetup(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  try {
    const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
    return parseSetup(saved?.data);
  } catch {
    // Best-effort preference: a storage failure just means no quick-start.
    return null;
  }
}

export async function writeLastFreePlaySetup(setup: LastFreePlaySetup): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(WEB_KEY, JSON.stringify(setup));
    return;
  }
  try {
    await saveService.local.write({ gameKey: GAME_KEY, slot: SLOT, data: setup });
  } catch {
    // Best-effort preference: losing it costs one extra tap, never a crash.
  }
}
