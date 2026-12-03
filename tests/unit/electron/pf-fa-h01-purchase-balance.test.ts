import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,it} from 'vitest';

it.each(['decimal','neighbor','settlement','subcent','split','large','legacy'])('PF-FA-H01 native purchase balance and settlement: %s',mode=>{
 const output=execFileSync(path.resolve('node_modules/.bin/electron.cmd'),['scripts/pf-fa-h01-native-smoke.cjs',mode],{encoding:'utf8',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},shell:process.platform==='win32',timeout:30000});
 expect(JSON.parse(output.trim()).ok).toBe(true);
});
