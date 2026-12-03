import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {createRequire} from 'node:module';
import {expect,it} from 'vitest';
const {isCalendarDate}=createRequire(import.meta.url)('../../../electron/calendar-date.cjs');
it.each(['2026-99-99','2026-02-29','1900-02-29','2026-04-31','2026-00-01','0000-01-01','2026-1-01','2026-10-15T00:00:00Z'])('rejects invalid date-only Gregorian date %s',date=>{
  expect(isCalendarDate(date)).toBe(false);
});
it.each(['2000-02-29','2024-02-29','2026-02-28','2026-10-15'])('accepts valid date-only Gregorian date %s',date=>{
  expect(isCalendarDate(date)).toBe(true);
});
it('rejects unrepresentable customer and supplier payments atomically and preserves exact retries',()=>{
  const output=execFileSync(path.resolve('node_modules/.bin/electron.cmd'),['scripts/fin-01-repair-payment-smoke.cjs'],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},shell:process.platform==='win32',timeout:30000});
  expect(JSON.parse(output.trim()).ok).toBe(true);
});
