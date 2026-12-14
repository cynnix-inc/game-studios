import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import metro from 'expo/metro-config.js';
import { buildPuzzleWorker } from './scripts/build-puzzle-worker.mjs';

// Metro starts before Expo serves or copies public/, including in E2E builds.
buildPuzzleWorker();
const config = metro.getDefaultConfig(dirname(fileURLToPath(import.meta.url)));
// Expo inlines these values into each transformed module. A separate output
// directory alone doesn't prevent a web export from reusing a test server URL.
const publicEnv = Object.keys(process.env)
  .filter((name) => name.startsWith('EXPO_PUBLIC_'))
  .sort()
  .map((name) => [name, process.env[name]]);
const fingerprint = createHash('sha256').update(JSON.stringify(publicEnv)).digest('hex');
config.cacheVersion = `${config.cacheVersion}-sudoku-${fingerprint}`;

export default config;
