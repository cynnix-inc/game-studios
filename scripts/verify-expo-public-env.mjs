import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Build-time guard for Expo web exports.
 *
 * Why: Expo web bundles bake `EXPO_PUBLIC_*` at build time. If Netlify branch deploys
 * are missing these variables, the site will deploy but crash at runtime.
 *
 * This script fails the build early with clear diagnostics (without printing secrets).
 */
const required = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
];
const optional = [
  'EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL',
  'EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL',
  'EXPO_PUBLIC_SUDOKU_FREEPLAY_BASE_URL',
];

function isPresent(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function envPresence(key) {
  return isPresent(process.env[key]);
}

// Netlify-provided context variables (safe to log).
const netlifyContext = {
  NETLIFY: process.env.NETLIFY,
  CONTEXT: process.env.CONTEXT,
  BRANCH: process.env.BRANCH,
  HEAD: process.env.HEAD,
  URL: process.env.URL,
  DEPLOY_PRIME_URL: process.env.DEPLOY_PRIME_URL,
  DEPLOY_URL: process.env.DEPLOY_URL,
  REVIEW_ID: process.env.REVIEW_ID,
};

const missingRequired = required.filter((k) => !envPresence(k));

// eslint-disable-next-line no-console
console.log('[env] Expo public env check (web export)');
// eslint-disable-next-line no-console
console.log('[env] Netlify context:', JSON.stringify(netlifyContext, null, 2));
// eslint-disable-next-line no-console
console.log(
  '[env] Presence:',
  JSON.stringify(
    {
      required: Object.fromEntries(required.map((k) => [k, envPresence(k)])),
      optional: Object.fromEntries(optional.map((k) => [k, envPresence(k)])),
    },
    null,
    2,
  ),
);

if (missingRequired.length > 0) {
  // eslint-disable-next-line no-console
  console.error(
    `[env] Missing required EXPO_PUBLIC_* variables: ${missingRequired.join(', ')}`,
  );
  // eslint-disable-next-line no-console
  console.error(
    [
      '[env] Fix (Netlify): Site settings → Build & deploy → Environment → Environment variables.',
      '[env] Make sure the variables are scoped to the deploy context you are building (Branch deploys for `dev`).',
      '[env] Then trigger a fresh deploy.',
    ].join('\n'),
  );
  process.exit(1);
}

// Check the actual release bundle as well as the input environment. Metro can
// reuse a previously transformed module even when an export directory is new.
const output = process.argv[2];
if (output) {
  const files = readdirSync(output, { recursive: true });
  const scripts = files.filter((file) => file.endsWith('.js'))
    .map((file) => readFileSync(join(output, file), 'utf8'));
  const expected = [...required, 'EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL'].filter(envPresence);
  const missing = expected.filter((key) => !scripts.some((js) => js.includes(process.env[key])));
  if (missing.length) throw new Error(`Export missing configured values for ${missing.join(', ')}`);
  if (scripts.some((js) => /e2e-anon-key|e2e-access-token/.test(js)) ||
      files.some((file) => file.endsWith('.html') && /__E2E_EXPO_PUBLIC|__VISUAL_TEST__/.test(readFileSync(join(output, file), 'utf8')))) {
    throw new Error('Test configuration found in release files');
  }
}

// eslint-disable-next-line no-console
if (!envPresence('EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL')) {
  console.log(
    [
      '[env] Note: EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL is not set.',
      '[env] Web builds will default to `${window.location.origin}/puzzles/daily` at runtime.',
      '[env] Native builds still require EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL to be set.',
    ].join('\n'),
  );
}


