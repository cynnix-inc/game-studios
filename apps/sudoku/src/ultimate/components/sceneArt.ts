import type { ImageSourcePropType } from 'react-native';
import type { SceneId } from '../../services/useSceneCollection';
import firstLight from '../../../assets/scenes/first-light.webp';
import moonlitBridge from '../../../assets/scenes/moonlit-bridge.webp';
import cedarMist from '../../../assets/scenes/cedar-mist.webp';
import wildflowerPass from '../../../assets/scenes/wildflower-pass.webp';
import seaglassCove from '../../../assets/scenes/seaglass-cove.webp';
import winterPines from '../../../assets/scenes/winter-pines.webp';
import cherryWalk from '../../../assets/scenes/cherry-walk.webp';
import rainOnTheLake from '../../../assets/scenes/rain-on-the-lake.webp';
import harvestMoon from '../../../assets/scenes/harvest-moon.webp';
import autumnValley from '../../../assets/scenes/autumn-valley.webp';
import starlitPeaks from '../../../assets/scenes/starlit-peaks.webp';
import gardenSteps from '../../../assets/scenes/garden-steps.webp';
import northernLights from '../../../assets/scenes/northern-lights.webp';
import sunsetCliffs from '../../../assets/scenes/sunset-cliffs.webp';
import starfall from '../../../assets/scenes/starfall.webp';

// Static references let Metro fingerprint and package the collection for offline play.
export const sceneArt: Record<SceneId, ImageSourcePropType> = {
  'first-light': firstLight,
  'moonlit-bridge': moonlitBridge,
  'cedar-mist': cedarMist,
  'wildflower-pass': wildflowerPass,
  'seaglass-cove': seaglassCove,
  'winter-pines': winterPines,
  'cherry-walk': cherryWalk,
  'rain-on-the-lake': rainOnTheLake,
  'harvest-moon': harvestMoon,
  'autumn-valley': autumnValley,
  'starlit-peaks': starlitPeaks,
  'garden-steps': gardenSteps,
  'northern-lights': northernLights,
  'sunset-cliffs': sunsetCliffs,
  'starfall': starfall,
};
