// Ambient declarations so the Deno-targeted Supabase Edge Function sources
// (supabase/functions/**) type-check under this package's Node tsconfig when the handler
// tests import them. At Jest runtime the URL module is mapped to tests/helpers/supabaseJsMock.ts
// via moduleNameMapper, and the Deno global is shimmed by the test setup.

declare module 'https://esm.sh/@supabase/supabase-js@2.49.1' {
  // Typed loosely on purpose: the real types live in Deno; tests drive behavior via the mock.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export function createClient(url: string, key: string, options?: unknown): any;
}

declare const Deno: {
  env: { get(name: string): string | undefined };
  // Present in the edge runtime; absent under Jest (the entrypoint guards on it).
  serve?: (handler: (req: Request) => Promise<Response> | Response) => unknown;
};
