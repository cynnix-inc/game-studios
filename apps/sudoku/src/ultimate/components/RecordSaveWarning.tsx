import React from 'react';
import { Pressable, View } from 'react-native';

import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { activeAccountId, onAccountChanged } from '../../services/accountScope';
import { observeRecordSaves, retryRecordSaves, unsavedRecords } from '../../services/recordRecovery';
import { type as typeScale } from '../../theme/tokens';

export function useUnsavedRecords() {
  const owner = React.useSyncExternalStore(onAccountChanged, activeAccountId, activeAccountId);
  const read = () => unsavedRecords(owner);
  return React.useSyncExternalStore(observeRecordSaves, read, read);
}

export function RecordSaveWarning() {
  const { theme } = useMakeTheme();
  const pending = useUnsavedRecords();
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  if (!pending) return null;

  async function retry() {
    const owner = activeAccountId();
    setBusy(true);
    await retryRecordSaves(owner);
    setFailed(!!unsavedRecords(owner));
    setBusy(false);
  }

  return (
    <View testID="record-save-warning" style={{ width: '100%', backgroundColor: theme.card.background }}>
      <View style={{ width: '100%', maxWidth: 600, alignSelf: 'center', flexDirection: 'row',
        alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 4, paddingVertical: 4 }}>
        <MakeText accessibilityRole="alert" accessibilityLiveRegion="polite"
          style={[typeScale.callout, { flex: 1, color: theme.text.primary }]}>
          {pending} {failed ? 'still unsaved. Check device storage before closing.' : 'unsaved. Keep this game open and retry.'}
        </MakeText>
        <Pressable testID="retry-record-save" accessibilityRole="button" accessibilityLabel="Retry saving records"
          disabled={busy} onPress={() => void retry()} style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' }}>
          <MakeText weight="semibold" style={{ color: theme.accent }}>{busy ? 'Saving…' : 'Retry'}</MakeText>
        </Pressable>
      </View>
    </View>
  );
}
