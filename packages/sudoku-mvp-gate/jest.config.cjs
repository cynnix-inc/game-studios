/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // The uniqueness solver calls Math.floor in its inner loop. Avoid repeated VM global lookups.
  sandboxInjectedGlobals: ['Math'],
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  moduleNameMapper: {
    '^@cynnix-studios/sudoku-core$': '<rootDir>/../sudoku-core/src/index.ts',
    '^@cynnix-studios/game-foundation/http$': '<rootDir>/../game-foundation/src/http/index.ts',
    // Supabase Edge Functions import supabase-js via a Deno URL import; map it to a local mock
    // so the handlers can be exercised directly in Jest (see tests/edge-function-handlers.test.ts).
    '^https://esm\\.sh/@supabase/supabase-js@2\\.49\\.1$': '<rootDir>/tests/helpers/supabaseJsMock.ts',
  },
  transform: {
    // Supabase Edge Function sources are Deno TypeScript (URL imports, Deno globals). Transpile
    // them without per-file type diagnostics; `tsc -p tsconfig.json --noEmit` still type-checks
    // them via tests/types/edge-runtime.d.ts.
    '[/\\\\]supabase[/\\\\]functions[/\\\\].+\\.ts$': ['ts-jest', { diagnostics: false }],
    '^.+\\.tsx?$': ['ts-jest', {}],
  },
};
