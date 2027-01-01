import React from 'react';
import { Image, Pressable, View } from 'react-native';
import { Check, LockKeyhole } from 'lucide-react-native';
import { MakeButton } from '../../components/make/MakeButton';
import { LIST_GROUP_GAP } from '../../components/make/MakeList';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, space, type as typeScale } from '../../theme/tokens';
import { CHOICE_SCENES, SCENES, useSceneCollection, type SceneId } from '../../services/useSceneCollection';
import { sceneArt } from './sceneArt';
import { Sheet } from './Sheet';

const milestones: Partial<Record<SceneId, string>> = {
  'moonlit-bridge': 'Finish all six Journey chapters.',
  'northern-lights': 'Win 12 Weekly Challenges.',
  'sunset-cliffs': 'Win 26 Weekly Challenges.',
  starfall: 'Win 52 Weekly Challenges.',
};
const ALL = Object.keys(SCENES) as SceneId[];
const EXCLUSIVE = Object.keys(milestones) as SceneId[];
/** A locked thumbnail sits under the page ground at this opacity: dimmed on dark themes, faded on Light (D11). */
const LOCKED_DIM = 0.45;

export function HomeScenes() {
  const { theme } = useMakeTheme();
  const { owned, available, loaded, pin, claim, active, rotation, setRotation } = useSceneCollection();
  const [preview, setPreview] = React.useState<SceneId | null>(null);
  const [picks, setPicks] = React.useState<SceneId[] | null>(null);
  const [error, setError] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  async function save(operation: () => Promise<boolean>) {
    setSaving(true);
    setError(false);
    try {
      if (!(await operation())) { setError(true); return; }
      setPreview(null);
      setPicks(null);
    } catch { setError(true); }
    finally { setSaving(false); }
  }
  const saved = preview && owned.includes(preview);
  const choice = preview && CHOICE_SCENES.includes(preview);
  const message = <MakeText accessibilityRole="alert" style={{ color: theme.danger.text }}>Couldn’t save. Please try again.</MakeText>;
  // Locked scenes stay in view, because a choice is spent on one the player can see, but they are
  // grouped after the player's own and dimmed, and an exclusive one says how it is earned
  // (decision D11, 25 Dec 2026). Picking scenes for the daily rotation lists only owned ones.
  const sections: { label?: string; ids: SceneId[] }[] = picks ? [{ ids: owned }]
    : [
        { label: 'Your scenes', ids: ALL.filter((id) => owned.includes(id)) },
        { label: 'Unlock with a choice', ids: CHOICE_SCENES.filter((id) => !owned.includes(id)) },
        { label: 'Exclusive rewards', ids: EXCLUSIVE.filter((id) => !owned.includes(id)) },
      ].filter((section) => section.ids.length > 0);
  const card = (id: SceneId) => {
    const locked = !owned.includes(id);
    const selected = picks ? picks.includes(id) : id === active;
    const how = locked ? milestones[id]?.replace(/\.$/, '') : undefined;
    return (
      <Pressable key={id} accessibilityRole="button" accessibilityLabel={SCENES[id]}
        accessibilityState={{ selected, disabled: !loaded || saving }} disabled={!loaded || saving}
        accessibilityHint={locked ? milestones[id] ?? 'Unlock with a scene choice' : 'Owned'}
        onPress={() => {
          setError(false);
          if (!picks) setPreview(id);
          else setPicks(selected ? picks.filter(pick => pick !== id) : [...picks, id]);
        }} style={{ width: '48%', gap: space[2] }}>
        <View style={{ aspectRatio: 1.42, width: '100%', borderRadius: radius.md, overflow: 'hidden', borderWidth: 2, borderColor: selected ? theme.accent : 'transparent' }}>
          <Image accessible={false} source={sceneArt[id]} style={{ width: '100%', height: '100%' }} />
          {locked ? (
            <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.bg, opacity: LOCKED_DIM }} />
          ) : null}
          {selected || locked ? (
            <View style={{ position: 'absolute', right: space[2], bottom: space[2], width: 24, height: 24, borderRadius: radius.full,
              alignItems: 'center', justifyContent: 'center', backgroundColor: theme.scene.chip }}>
              {locked ? <LockKeyhole size={14} color={theme.scene.ink} /> : <Check size={14} color={theme.scene.done} />}
            </View>
          ) : null}
        </View>
        <View>
          <MakeText style={[typeScale.callout, { color: theme.text.primary }]}>{SCENES[id]}</MakeText>
          {how ? <MakeText style={[typeScale.footnote, { color: theme.text.muted }]}>{how}</MakeText> : null}
        </View>
      </Pressable>
    );
  };
  return (
    <View style={{ gap: space[3] }}>
      <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{SCENES[active]} · {rotation.length ? 'Daily rotation' : 'Pinned'}</MakeText>
      <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
        {picks ? 'Choose at least two scenes. Your Home changes once a day at midnight UTC.'
          : (available ? available + (available === 1 ? ' choice left. ' : ' choices left. ') : '') +
            'Preview any scene. Earn choices and exclusive scenes in Progress.'}
      </MakeText>
      {owned.length > 1 ? (
        <View style={{ gap: space[2] }}>
          {picks ? <>
            <MakeButton title={'Rotate ' + picks.length + ' scenes'} disabled={saving || picks.length < 2}
              onPress={() => void save(() => setRotation(picks))} />
            <MakeButton title="Cancel" variant="text" onPress={() => setPicks(null)} />
          </> : <>
            <MakeButton title={rotation.length ? 'Edit daily rotation' : 'Set up daily rotation'} variant="secondary"
              onPress={() => setPicks(rotation.length ? rotation : owned)} />
            {rotation.length ? <MakeButton title="Stop rotation" variant="text" disabled={saving}
              onPress={() => void save(() => setRotation([]))} /> : null}
          </>}
        </View>
      ) : null}
      {error && !preview ? message : null}
      <View style={{ gap: LIST_GROUP_GAP }}>
        {sections.map((section) => (
          <View key={section.label ?? 'all'}>
            {section.label ? (
              <MakeText accessibilityRole="header"
                style={[typeScale.callout, { color: theme.text.secondary, fontWeight: '600', marginBottom: space[2] }]}>
                {section.label}
              </MakeText>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space[4] }}>
              {section.ids.map(card)}
            </View>
          </View>
        ))}
      </View>
      {preview ? (
        <Sheet title={SCENES[preview]} onClose={() => setPreview(null)} footer={saved ?
          <MakeButton title="Pin to Home" disabled={saving} onPress={() => void save(() => pin(preview))} /> :
          choice && available ? <MakeButton title="Use one choice" disabled={saving} onPress={() => void save(() => claim(preview))} /> : undefined}>
          <View style={{ width: '100%', aspectRatio: 1 }}>
            <Image accessible={false} source={sceneArt[preview]} style={{ width: '100%', height: '100%', borderRadius: radius.lg }} />
          </View>
          <MakeText style={[typeScale.body, { color: theme.text.secondary, marginTop: space[3] }]}>
            {saved ? (rotation.length ? 'Pinning this scene turns off daily rotation.' : 'Keep this scene on Home until you choose another.')
              : milestones[preview] ?? (available ? 'This uses one of your ' + available + ' remaining choices. Your Home stays the same.'
                : 'Earn a scene choice through puzzles, Daily, Weekly Challenges or Journey. Your first five solves earn one.')}
          </MakeText>
          {error ? message : null}
        </Sheet>
      ) : null}
    </View>
  );
}
