import { buildSync } from 'esbuild';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = resolve(dirname(script), '..');

// A standalone classic worker has no dependency on Expo's app runtime, HTML,
// or additional network requests. Tests can build into a private directory.
export function buildPuzzleWorker(outputDir = join(root, 'public')) {
  buildSync({
    entryPoints: [join(root, 'src/workers/puzzleWorker.ts')],
    outfile: join(outputDir, 'puzzle-worker.js'),
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    bundle: true,
    minify: true,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === script) buildPuzzleWorker(process.argv[2]);
