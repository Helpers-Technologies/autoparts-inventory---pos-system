"use strict";
// Real production handler and SQLite, isolated in memory. Only app/session plumbing is supplied.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const Database=require('better-sqlite3-multiple-ciphers');
const E=process.env.PARTFLOW_R2_SOURCE||path.resolve(__dirname,'../electron');
const Q=require(path.join(E,'query-projection.cjs')),policy=require(path.join(E,'storage-mutation-policy.cjs'));
const money=require(path.join(E,'decimal-money.cjs')),units=require(path.join(E,'inventory-units.cjs'));
const main=path.join(E,'main.cjs'),source=fs.readFileSync(main,'utf8'),P=policy.PREFIX;
function fixture(){
 const db=new Database(':memory:');db.exec('CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)');
 const put=db.prepare('INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at');
 const get=key=>db.prepare('SELECT value FROM kv_store WHERE key=?').get(key)?.value;
 const seed=(name,rows)=>put.run(P+name,JSON.stringify(rows),'seed');
 for(const n of ['salesInvoices','purchaseInvoices','cashEntries','stockMovements','auditLogs','salesReturns','purchaseReturns','quotations'])seed(n,[]);
 seed('products',[{id:'p',name:'Pieces',code:'P',unit:'box',piecesPerUnit:12,quantity:100,looseQuantity:0,purchasePrice:120,avgCost:120,wholesalePrice:240,retailPrice:240},{id:'decimal',name:'Decimal',code:'D',unit:'unit',quantity:1000,purchasePrice:0.05,avgCost:0.05,wholesalePrice:0.1,retailPrice:0.1}]);
 seed('customers',[{id:'c',name:'Customer'}]);seed('branches',[{id:'main',name:'Main',isMain:true,active:true},{id:'other',name:'Other',active:true}]);
 seed('branchStocks',[{branchId:'main',productId:'p',quantity:60},{branchId:'other',productId:'p',quantity:40},{branchId:'main',productId:'decimal',quantity:1000}]);seed('settings',{openingBalance:10000});Q.runUpgrade(db);
 const handlers=new Map(),owner={id:'owner',name:'Owner',role:'owner'};
 const branch=require(path.join(E,'branch-scope.cjs'));
 const {projectCommittedRows}=require(path.join(E,'branch-storage.cjs'));
 const context=vm.createContext({...money,...branch,financialRevision:0,
  productPatchesForRenderer:(_user,patches)=>patches,
  committedRowsForRenderer:(user,rows)=>projectCommittedRows(user,rows,get),require:createRequire(main),process,console,Buffer,performance,crypto:require('node:crypto'),HW_E2E:false,
  ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},sessionCanMutateModule:()=>true,projectionQueriesAvailable:()=>true,getSessionUser:()=>owner,isFeatureLicensed:()=>true,
  openDatabase:()=>db,queryProjection:Q,STORE_PREFIX:P,BUSINESS_CHUNK_SIZE:500,BUSINESS_CHUNK_TOMBSTONE:'"__partflow_chunked__"',businessChunkKey:(n,i)=>P+n+'#'+String(i).padStart(4,'0'),
  storageGet:get,getStmtSet:()=>put,assertMoney:require(path.join(E,'money-safety.cjs')).assertMoney,assertBranchStockIntegrity:require(path.join(E,'branch-stock-integrity.cjs')).assertBranchStockIntegrity,
  readJsonKey:(key,fallback)=>{const raw=get(key);if(!raw)return fallback;return raw==='"__partflow_chunked__"'?policy.readCollection(key.slice(P.length),get):JSON.parse(raw);},
 });
 vm.runInContext(source.slice(source.indexOf('function readPendingRow('),source.indexOf('function storeIntegrationSecret(')),context);
 vm.runInContext(source.slice(source.indexOf('  const { invoiceOperation,'),source.indexOf('  ipcMain.handle("purchases:create"')),context);
 vm.runInContext(source.slice(source.indexOf('  ipcMain.handle("sales:create"'),source.indexOf('  ipcMain.handle("sales:commit"')),context);
 const read=name=>policy.readCollection(name,get),snapshot=()=>JSON.stringify(db.prepare('SELECT * FROM kv_store ORDER BY key').all());
 const sale=(lines,other={})=>handlers.get('sales:create')({sender:{id:1}},{invoice:{date:'2026-10-15',customerId:'c',customerName:'Customer',branchId:'main',lines,total:240,amountReceived:240,paymentType:'cash',paymentMethod:'cash',...other}});
 return {db,get,seed,read,snapshot,sale};
}
const piece=(quantity=1,isRetailUnit=true)=>({id:require('node:crypto').randomUUID(),productId:'p',quantity,price:240,isRetailUnit,priceType:isRetailUnit?'retail':'wholesale',unit:isRetailUnit?'piece':'box'});
const evidence=[];
{
 const f=fixture(),r=f.sale([piece()]);assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.invoice.lines[0].costPrice,10);
 const p=f.read('products').find(p=>p.id==='p'),rows=f.read('branchStocks'),main=rows.find(r=>r.productId==='p'&&r.branchId==='main'),other=rows.find(r=>r.productId==='p'&&r.branchId==='other');
 assert.equal(p.quantity*12+p.looseQuantity,1199);assert.equal(main.quantity*12+(main.looseQuantity||0),719);assert.equal(other.quantity*12+(other.looseQuantity||0),480);
 const mixed=f.sale([piece(1,false),piece(2),piece(3)],{total:1440,amountReceived:1440});assert.equal(mixed.ok,true,JSON.stringify(mixed));
 const after=f.read('branchStocks').find(r=>r.productId==='p'&&r.branchId==='main');assert.equal(after.quantity*12+after.looseQuantity,702);
 const before=f.snapshot(),rejected=f.sale([piece(703)],{total:168720,amountReceived:168720});assert.equal(rejected.ok,false);assert.equal(f.snapshot(),before);
 evidence.push({case:'retail-mixed-repeated-and-excess',mainAfterFirst:719,mainAfterMixed:702,globalAfterFirst:1199});f.db.close();
}
{
 const f=fixture(),full=f.sale([piece(720)],{total:172800,amountReceived:172800});assert.equal(full.ok,true,JSON.stringify(full));
 const main=f.read('branchStocks').find(r=>r.productId==='p'&&r.branchId==='main');assert.equal(main.quantity*12+(main.looseQuantity||0),0);
 const before=f.snapshot();assert.equal(f.sale([piece()]).ok,false);assert.equal(f.snapshot(),before);
 const other=f.sale([piece()],{branchId:'other'});assert.equal(other.ok,true,JSON.stringify(other));
 const rows=f.read('branchStocks');assert.equal(rows.find(r=>r.productId==='p'&&r.branchId==='other').quantity*12+rows.find(r=>r.productId==='p'&&r.branchId==='other').looseQuantity,479);
 evidence.push({case:'exact-main-depletion-rejection-and-other-branch',otherBasePieces:479});f.db.close();
}
for(const [price,quantity,total,tender,credit,due] of [[0.1,3,0.3,0.3,0,0],[0.29,3,0.87,0.87,0,0],[0.1,3,0.3,0.31,0.01,0],[0.1,3,0.3,0.2,0,0.1]]){
 const f=fixture(),r=f.sale([{productId:'decimal',quantity,price}],{total,amountReceived:tender,paymentType:'account'});assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.invoice.total,total);assert.equal(r.invoice.overpayment||0,credit);assert.equal(r.invoice.remaining,due);evidence.push({case:'native-decimals',price,quantity,total,tender,credit,due});f.db.close();
}
{
 const f=fixture(),r=f.sale([piece()]);assert.equal(r.ok,true);
 const old=f.read('salesInvoices'),before=f.snapshot();
 for(const costPrice of [-50,null,'50']){
  const changed=old.map(i=>({...i,lines:i.lines.map(l=>({...l,costPrice}))}));
  assert.throws(()=>policy.authorizeStorageBatch({[P+'salesInvoices#0000']:JSON.stringify(changed)},{user:{id:'owner',role:'owner'},read:f.get}),/cost|money/);assert.equal(f.snapshot(),before);
 }
 evidence.push({case:'native-edited-snapshot-policy-rejects-negative-null-string',unchanged:true});f.db.close();
}
console.log(JSON.stringify({ok:true,layer:'actual production sales:create handler + real isolated SQLite; session plumbing supplied',evidence}));
