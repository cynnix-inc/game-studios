import React from 'react';
import { Image, Pressable, View } from 'react-native';
import { Check, LockKeyhole } from 'lucide-react-native';
import { MakeButton } from '../../components/make/MakeButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { CHOICE_SCENES, SCENES, useSceneCollection, type SceneId } from '../../services/useSceneCollection';
import { sceneArt } from './sceneArt';
import { Sheet } from './Sheet';

const milestones: Partial<Record<SceneId, string>> = {
  'moonlit-bridge': 'Finish all six Journey chapters.',
  'northern-lights': 'Win 12 Weekly Challenges.',
  'sunset-cliffs': 'Win 26 Weekly Challenges.',
  starfall: 'Win 52 Weekly Challenges.',
};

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
  const message = <MakeText accessibilityRole="alert" style={{ color: theme.feedback.errorText }}>Couldn’t save. Please try again.</MakeText>;
  return (
    <View style={{ gap: 12 }}>
      <MakeText weight="semibold" style={{ fontSize: 17 }}>{SCENES[active]} · {rotation.length ? 'Daily rotation' : 'Pinned'}</MakeText>
      <MakeText tone="secondary" style={{ lineHeight: 20 }}>
        {picks ? 'Choose at least two scenes. Your Home changes once a day at midnight UTC.'
          : (available ? available + (available === 1 ? ' choice left. ' : ' choices left. ') : '') +
            'Preview any scene. Earn choices and exclusive scenes in Progress.'}
      </MakeText>
      {owned.length > 1 ? (
        <View style={{ gap: 6 }}>
          {picks ? <>
            <MakeButton title={'Rotate ' + picks.length + ' scenes'} disabled={saving || picks.length < 2}
              onPress={() => void save(() => setRotation(picks))} />
            <MakeButton title="Cancel" variant="ghost" onPress={() => setPicks(null)} />
          </> : <>
            <MakeButton title={rotation.length ? 'Edit daily rotation' : 'Set up daily rotation'} variant="secondary"
              onPress={() => setPicks(rotation.length ? rotation : owned)} />
            {rotation.length ? <MakeButton title="Stop rotation" variant="ghost" disabled={saving}
              onPress={() => void save(() => setRotation([]))} /> : null}
          </>}
        </View>
      ) : null}
      {error && !preview ? message : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 15 }}>
        {(picks ? owned : Object.keys(SCENES) as SceneId[]).map((id) => {
          const locked = !owned.includes(id);
          const selected = picks ? picks.includes(id) : id === active;
          return (
            <Pressable key={id} accessibilityRole="button" accessibilityLabel={SCENES[id]}
              accessibilityState={{ selected, disabled: !loaded || saving }} disabled={!loaded || saving}
              accessibilityHint={locked ? milestones[id] ?? 'Unlock with a scene choice' : 'Owned'}
              onPress={() => {
                setError(false);
                if (!picks) setPreview(id);
                else setPicks(selected ? picks.filter(pick => pick !== id) : [...picks, id]);
              }} style={{ width: '48%', gap: 6 }}>
              <View style={{ aspectRatio: 1.42, width: '100%', borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: selected ? theme.accent : 'transparent' }}>
                <Image accessible={false} source={sceneArt[id]} style={{ width: '100%', height: '100%' }} />
                {selected || locked ? (
                  <View style={{ position: 'absolute', right: 5, top: 5, padding: 6, borderRadius: 16, backgroundColor: '#021820CC' }}>
                    {locked ? <LockKeyhole size={14} color="#fff" /> : <Check size={15} color="#87fbe6" />}
                  </View>
                ) : null}
              </View>
              <MakeText weight="medium" style={{ fontSize: 14 }}>{SCENES[id]}</MakeText>
            </Pressable>
          );
        })}
      </View>
      {preview ? (
        <Sheet title={SCENES[preview]} onClose={() => setPreview(null)} footer={saved ?
          <MakeButton title="Pin to Home" disabled={saving} onPress={() => void save(() => pin(preview))} /> :
          choice && available ? <MakeButton title="Use one choice" disabled={saving} onPress={() => void save(() => claim(preview))} /> : undefined}>
          <View style={{ width: '100%', aspectRatio: 1 }}>
            <Image accessible={false} source={sceneArt[preview]} style={{ width: '100%', height: '100%', borderRadius: 18 }} />
          </View>
          <MakeText tone="secondary" style={{ lineHeight: 21, marginTop: 12 }}>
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
