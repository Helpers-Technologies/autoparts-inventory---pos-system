import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,it} from 'vitest';
it('excludes COD in party rebuilds, incremental changes and version-9 upgrades without changing invoices',()=>{
  const output=execFileSync(path.resolve('node_modules/.bin/electron.cmd'),['scripts/fin-01-repair-projection-smoke.cjs'],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},shell:process.platform==='win32',timeout:30000});
  expect(JSON.parse(output.trim()).ok).toBe(true);
});
