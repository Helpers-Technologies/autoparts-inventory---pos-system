import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,it} from 'vitest';
it('round 2 production native sales conserve branch pieces, decimal obligations and edit costs',()=>{
 const result=execFileSync(path.resolve('node_modules/.bin/electron.cmd'),['scripts/financial-round2-native-smoke.cjs'],{encoding:'utf8',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},shell:process.platform==='win32',timeout:30000});
 expect(JSON.parse(result.trim()).ok).toBe(true);
});
