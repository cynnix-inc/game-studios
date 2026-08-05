import fs from 'node:fs';
import path from 'node:path';

function repoPath(...parts: string[]): string {
  const repoRoot = path.resolve(__dirname, '../../..');
  return path.join(repoRoot, ...parts);
}

function read(relPath: string): string {
  return fs.readFileSync(repoPath(relPath), 'utf8');
}

describe('Epic 11: Web release readiness (Cloudflare Pages + SPA)', () => {
  test('Netlify config is gone (hosting moved to Cloudflare Pages)', () => {
    expect(fs.existsSync(repoPath('apps/sudoku/netlify.toml'))).toBe(false);
  });

  test('Immutable caching rule for hashed bundles is in public/_headers', () => {
    const headers = read('apps/sudoku/public/_headers');
    expect(headers).toMatch(/\/_expo\/static\/\*/);
    expect(headers).toMatch(/Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/);
  });

  test('SPA fallback redirect is present', () => {
    const redirects = read('apps/sudoku/public/_redirects');
    expect(redirects).toMatch(/\/\*\s+\/index\.html\s+200/);
  });

  test('Root deploy scripts publish apps/sudoku/dist to the Cloudflare Pages projects', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
    const scripts = pkg.scripts ?? {};

    const prod = scripts['deploy:web'];
    expect(typeof prod).toBe('string');
    expect(prod).toMatch(/export:web:sudoku/);
    expect(prod).toMatch(/wrangler\s+pages\s+deploy\s+apps\/sudoku\/dist/);
    expect(prod).toMatch(/--project-name=ultimate-sudoku(\s|$)/);

    const stage = scripts['deploy:web:stage'];
    expect(typeof stage).toBe('string');
    expect(stage).toMatch(/export:web:sudoku/);
    expect(stage).toMatch(/wrangler\s+pages\s+deploy\s+apps\/sudoku\/dist/);
    expect(stage).toMatch(/--project-name=ultimate-sudoku-stage/);
    expect(stage).toMatch(/--branch=stage/);
  });
});
