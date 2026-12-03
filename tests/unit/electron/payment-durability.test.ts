import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, it } from 'vitest';
it('atomically commits payments, replays lost responses once and rejects stale snapshots', () => {
  const result = execFileSync(path.resolve('node_modules/.bin/electron.cmd'), ['scripts/payment-durability-smoke.cjs'], {
    cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, shell: process.platform === 'win32', timeout: 30_000,
  });
  expect(JSON.parse(result.trim()).ok).toBe(true);
});
