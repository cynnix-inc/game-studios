import { createSaveService } from '@cynnix-studios/game-foundation';

import { boardKey, clearBoards, readBoards, saveBoard } from './boardSlots';
import { activeAccountId } from './accountScope';
import { usePlayerStore } from '../state/usePlayerStore';
import { checkedFreePlayRules } from './freePlayRestore';
import { forcePaused, parseSavedBoard, type InProgressSaveV1, type InProgressSaveV1Free } from './savedBoardPayload';

export { parseSavedBoard, type InProgressSaveV1 } from './savedBoardPayload';
export const saveService = createSaveService({ strictReads: true });

export async function readLocalInProgressSave(mode?: 'free' | 'daily', key?: string): Promise<InProgressSaveV1 | null> {
  const boards = await readBoards(saveService.local);
  for (const data of boards) {
    if (!data || (key && boardKey(data) !== mode + ':' + key)) continue;
    const parsed = parseSavedBoard(data);
    if (!parsed || (mode && parsed.mode !== mode)) continue;
    if (mode && (parsed.runStatus === 'failed' || parsed.runStatus === 'completed')) continue;
    return parsed;
  }
  return null;
}

export async function readFreePlayGames() {
  const boards = await readBoards(saveService.local);
  const games: InProgressSaveV1Free[] = [];
  for (const data of boards) {
    const saved = parseSavedBoard(data);
    if (saved?.mode === 'free' && (saved.runStatus === 'running' || saved.runStatus === 'paused')) games.push(saved);
  }
  return games;
}

export async function readLocalResumeTarget(): Promise<{ mode: 'free' | 'daily'; dailyDateKey?: string } | null> {
  const parsed = await readLocalInProgressSave();
  if (!parsed) return null;
  if (parsed.mode === 'daily') return { mode: 'daily', dailyDateKey: parsed.dailyDateKey };
  return { mode: 'free' };
}

export async function loadLocalSave(variantId?: string): Promise<boolean> {
  const owner = activeAccountId();
  const saved = await readLocalInProgressSave('free', variantId);
  if (activeAccountId() !== owner || !saved || saved.mode !== 'free') return false;

  let rules: ReturnType<typeof checkedFreePlayRules>;
  try {
    rules = checkedFreePlayRules(saved);
  } catch {
    // A newer build or a recovered pack may be able to open this game later.
    // Never erase a saved run or replace it behind the Continue button.
    return false;
  }

  const nowMs = Date.now();
  usePlayerStore.getState().hydrateFromSave(saved.serializedPuzzle, saved.serializedSolution, saved.givensMask, {
    ...rules,
    isReplay: saved.isReplay === true,
    // Keep this installation's device ID. The move history still records
    // which device made each earlier change.
    runId: saved.runId,
    variantId: saved.variantId,
    subVariantId: saved.subVariantId ?? null,
    statsStartedCounted: saved.statsStartedCounted,
    zenModeAtStart: saved.zenModeAtStart ?? null,
    revision: saved.revision ?? undefined,
    moves: saved.moves ?? undefined,
    undoStack: saved.undoStack ?? undefined,
    redoStack: saved.redoStack ?? undefined,
    mistakes: saved.mistakes,
    hintBreakdown: saved.hintBreakdown ?? {},
    hintsUsedCount: saved.hintsUsedCount,
    runTimer: forcePaused(saved.runTimer, nowMs),
    runStatus: 'paused',
    difficulty: saved.difficulty,
  });
  return true;
}

export async function writeLocalSave() {
  const payload = usePlayerStore.getState().getSavePayload();
  if (!payload) return;
  const clientUpdatedAtMs = Date.now();
  // Persist mid-play saves as paused AT SAVE TIME. If the session dies without a clean
  // shutdown (crash, OS kill, power loss), a restored "running" timer would count the whole
  // away period as play time. Restore paths resume explicitly (resumeRun) when appropriate.
  const data =
    payload.runStatus === 'running'
      ? { ...payload, runTimer: forcePaused(payload.runTimer, clientUpdatedAtMs), runStatus: 'paused' as const, clientUpdatedAtMs }
      : { ...payload, clientUpdatedAtMs };
  await saveBoard(saveService.local, data);
}

export async function clearLocalInProgressSave(): Promise<void> {
  await clearBoards(saveService.local);
}


