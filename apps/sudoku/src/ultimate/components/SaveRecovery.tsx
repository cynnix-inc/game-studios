import React from 'react';
import { Pressable, View } from 'react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { activeAccountId, onAccountChanged } from '../../services/accountScope';
import {
  accountBoards, boardKey, boardVersion, readBoards, reserveBoard, selectSavedCopy, subscribeToBoards, validBoard, type AccountBoards,
} from '../../services/boardSlots';
import { finished, type BoardData, type BoardDocument } from '../../services/boardVersions';
import { saveService } from '../../services/saves';
import { usePlayerStore } from '../../state/usePlayerStore';
import { type as typeScale } from '../../theme/tokens';
import { freePlayPreview, variantShortLabel } from '../screens/menuModel';
import { Sheet } from './Sheet';

type Request = { owner: string; key: string; doc: BoardDocument; resolve: (open: boolean) => void };
let request: Request | null = null;
const observers = new Set<() => void>();
const currentRequest = () => request;

function watch(listener: () => void) {
  observers.add(listener);
  return () => { observers.delete(listener); };
}

function close(open = false) {
  const previous = request;
  request = null;
  previous?.resolve(open);
  observers.forEach((listener) => listener());
}
onAccountChanged(() => close());

export async function confirmBoardOpen(key: string): Promise<boolean> {
  const owner = activeAccountId();
  if (!owner) {
    const boards = await readBoards(saveService.local);
    for (const board of boards) {
      if (board && (!boardKey(board) || (boardKey(board) === key && !validBoard(key, board)))) {
        throw new Error('Cannot open the saved puzzle.');
      }
    }
    return !activeAccountId();
  }
  if (request) return false;
  const doc = (await accountBoards(saveService.local, owner))[key]?.document;
  if (activeAccountId() !== owner || request) return false;
  if (doc?.needsChoice && doc.backup) {
    const selected = await new Promise<boolean>((resolve) => {
      request = { owner, key, doc, resolve };
      observers.forEach((listener) => listener());
    });
    if (!selected || activeAccountId() !== owner) return false;
  }
  reserveBoard(key);
  return true;
}

function titleFor(key: string) {
  return key.startsWith('daily:') ? 'Daily · ' + key.slice(6) : variantShortLabel(key.slice(5));
}

function CopyPreview({ data, label, onSelect, disabled }: {
  data: BoardData; label: string; onSelect: () => void; disabled: boolean;
}) {
  const { theme } = useMakeTheme();
  const deviceId = usePlayerStore((state) => state.deviceId);
  const device = data.deviceId && data.deviceId === deviceId ? 'This device'
    : data.deviceId ? 'Device ' + data.deviceId.slice(-5).toUpperCase() : 'Earlier device';
  const board = data.serializedPuzzle ?? '';
  const progress = freePlayPreview(board, data.givensMask ?? []);
  const count = finished(data) ? 'Finished' : progress ? progress.filled + ' of ' + progress.blankCount + ' filled' : 'In progress';
  const time = data.clientUpdatedAtMs ? new Date(data.clientUpdatedAtMs).toLocaleString() : 'Earlier save';
  return (
    <Pressable
      accessibilityRole="button" disabled={disabled} onPress={onSelect}
      accessibilityLabel={[label, device, count, time].join(', ')}
      style={({ pressed }) => ({
        backgroundColor: theme.card.background, borderColor: theme.card.border, borderWidth: 1,
        padding: 12, borderRadius: 16, flexDirection: 'row', gap: 14, alignItems: 'center', opacity: pressed ? 0.72 : 1,
      })}
    >
      <View accessible={false} importantForAccessibility="no-hide-descendants"
        style={{ borderColor: theme.text.muted, borderWidth: 1, width: 92, height: 92 }}>
        {Array.from({ length: 9 }, (_, row) => (
          <View key={row} style={{ flexDirection: 'row' }}>
            {Array.from({ length: 9 }, (_, column) => {
              const i = row * 9 + column;
              const given = data.givensMask?.[i];
              return (
                <View key={i} style={{
                  width: 10, height: 10, alignItems: 'center', justifyContent: 'center', borderColor: theme.text.muted,
                  borderLeftWidth: column && column % 3 === 0 ? 1 : 0,
                  borderTopWidth: row && row % 3 === 0 ? 1 : 0,
                }}>
                  <MakeText allowFontScaling={false} style={{ fontSize: 8, lineHeight: 9, color: given ? theme.text.secondary : theme.accent }}>
                    {board[i] === '.' ? '' : board[i]}
                  </MakeText>
                </View>
              );
            })}
          </View>
        ))}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <MakeText weight="semibold">{device}</MakeText>
        <MakeText tone="secondary">{count}</MakeText>
        <MakeText tone="secondary" style={typeScale.footnote}>{time}</MakeText>
        <MakeText weight="semibold" style={{ color: theme.accent, paddingTop: 6 }}>{label}</MakeText>
      </View>
    </Pressable>
  );
}

function ChooseCopy({ owner, slot, doc, onDone, recovering }: {
  owner: string; slot: string; doc: BoardDocument; onDone: () => void; recovering: boolean;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const select = async (useBackup: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await selectSavedCopy(saveService.local, owner, slot, doc.version, useBackup);
      if (activeAccountId() === owner) onDone();
    } catch {
      setError('Could not save your choice. Both copies are still available. Reopen Saved games to retry.');
      setBusy(false);
    }
  };
  if (!doc.backup) return null;
  return (
    <View style={{ gap: 12 }}>
      <MakeText tone="secondary" style={{ lineHeight: 20 }}>
        {recovering ? 'Restoring the other copy swaps it with your current game. You can switch back here.'
          : 'Two devices changed this puzzle. Choose one to continue. The other stays in Saved games.'}
      </MakeText>
      <CopyPreview data={doc.head} disabled={busy} onSelect={() => recovering ? onDone() : void select(false)}
        label={recovering ? 'Keep current game' : 'Continue this copy'} />
      <CopyPreview data={doc.backup} disabled={busy} onSelect={() => void select(true)}
        label={recovering ? 'Restore this copy' : 'Continue this copy'} />
      {error ? <MakeText accessibilityRole="alert">{error}</MakeText> : null}
    </View>
  );
}

export function SaveConflictModal() {
  const selection = React.useSyncExternalStore(watch, currentRequest, currentRequest);
  React.useEffect(() => () => close(), []);
  if (!selection) return null;
  return (
    <Sheet title={titleFor(selection.key)} onClose={() => close()}
      footer={<MakeButton variant="secondary" title="Decide later" onPress={() => close()} />}>
      <ChooseCopy owner={selection.owner} slot={selection.key} doc={selection.doc} recovering={false}
        onDone={() => { if (selection === request) close(true); }} />
    </Sheet>
  );
}

export function RecoveryList() {
  const { theme } = useMakeTheme();
  const revision = React.useSyncExternalStore(subscribeToBoards, boardVersion, boardVersion);
  const owner = activeAccountId();
  const [data, setData] = React.useState<{ owner: string; boards: AccountBoards } | null>(null);
  const [expanded, setExpanded] = React.useState('');
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    if (owner) void accountBoards(saveService.local, owner).then((boards) => {
      if (live) {
        setData({ owner, boards });
        setFailed(false);
      }
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [owner, revision]);
  if (owner && failed) return <MakeText accessibilityRole="alert">Cannot read saved games. Check device storage and try again.</MakeText>;
  if (!owner || data?.owner !== owner) return null;
  const copies = Object.entries(data.boards).filter(([, item]) => item.document.backup && !finished(item.document.backup));
  if (!copies.length) return null;
  return (
    <View style={{ gap: 8 }}>
      <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.secondary }]}>Other saved copies</MakeText>
      {copies.map(([key, item]) => (
        <View key={key}>
          <MakeButton title={titleFor(key)} variant="secondary"
            accessibilityState={{ expanded: key === expanded }}
            onPress={() => setExpanded(expanded === key ? '' : key)} />
          {key === expanded ? (
            <View style={{ paddingTop: 12 }}>
              <ChooseCopy slot={key} owner={owner} doc={item.document} recovering onDone={() => setExpanded('')} />
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}
