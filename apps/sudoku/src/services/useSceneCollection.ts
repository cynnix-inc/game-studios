import React from 'react';
import { activeAccountId } from './accountScope';
import { refreshAchievements } from './achievements';
import { changeScene, progressVersion, subscribeProgress } from './progression';
import { emptyProgress, sceneCollection, type ProgressData, type SceneId } from './progressionModel';

export { SCENES, CHOICE_SCENES, type SceneId } from './progressionModel';

export function useSceneCollection() {
  const version = React.useSyncExternalStore(subscribeProgress, progressVersion, progressVersion);
  const owner = activeAccountId();
  const [snapshot, setSnapshot] = React.useState<{ owner: string | null; data: ProgressData }>();
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    let alive = true;
    void refreshAchievements().then(result => {
      if (alive) setSnapshot({ owner, data: result.progress });
    });
    return () => { alive = false; };
  }, [owner, version]);
  React.useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 86_400_000 - (now % 86_400_000) + 10);
    return () => clearTimeout(timer);
  }, [now]);
  const current = snapshot?.owner === owner ? snapshot.data : null;
  return React.useMemo(() => ({
    loaded: !!current, ...sceneCollection(current ?? emptyProgress(), now),
    claim: (claim: SceneId) => changeScene(owner, { claim }),
    pin: (pin: SceneId) => changeScene(owner, { pin }),
    setRotation: (rotation: SceneId[]) => changeScene(owner, { rotation }),
  }), [current, now, owner]);
}
