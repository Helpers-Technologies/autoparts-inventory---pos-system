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
 seed('suppliers',[{id:'s',name:'Supplier'}]);seed('shifts',[]);seed('deliveryOrders',[]);seed('customers',[{id:'c',name:'Customer'}]);seed('branches',[{id:'main',name:'Main',isMain:true,active:true},{id:'other',name:'Other',active:true}]);
 seed('branchStocks',[{branchId:'main',productId:'p',quantity:60},{branchId:'other',productId:'p',quantity:40},{branchId:'main',productId:'decimal',quantity:1000}]);seed('settings',{openingBalance:10000});Q.runUpgrade(db);
 const handlers=new Map(),owner={id:'owner',name:'Owner',role:'owner'};
 const branch=require(path.join(E,'branch-scope.cjs'));
 const {projectCommittedRows}=require(path.join(E,'branch-storage.cjs'));
 const context=vm.createContext({...money,...branch,financialRevision:0,rendererFinancialRevisions:new Map(),
  productPatchesForRenderer:(_user,patches)=>patches,
  committedRowsForRenderer:(user,rows)=>projectCommittedRows(user,rows,get),require:createRequire(main),process,console,Buffer,performance,crypto:require('node:crypto'),HW_E2E:false, authorizeStorageBatch:policy.authorizeStorageBatch, normalizeRendererStorageValue:(_k,v)=>v,
  ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},sessionCanMutateModule:()=>true,projectionQueriesAvailable:()=>true,getSessionUser:()=>owner,isFeatureLicensed:()=>true,
  openDatabase:()=>db,queryProjection:Q,STORE_PREFIX:P,BUSINESS_CHUNK_SIZE:500,BUSINESS_CHUNK_TOMBSTONE:'"__partflow_chunked__"',businessChunkKey:(n,i)=>P+n+'#'+String(i).padStart(4,'0'),
  storageGet:get,getStmtSet:()=>put,assertMoney:require(path.join(E,'money-safety.cjs')).assertMoney,assertBranchStockIntegrity:require(path.join(E,'branch-stock-integrity.cjs')).assertBranchStockIntegrity,
  readJsonKey:(key,fallback)=>{const raw=get(key);if(!raw)return fallback;return raw==='"__partflow_chunked__"'?policy.readCollection(key.slice(P.length),get):JSON.parse(raw);},
 });
 vm.runInContext(source.slice(source.indexOf('function readPendingRow('),source.indexOf('function storeIntegrationSecret(')),context);
 vm.runInContext(source.slice(source.indexOf('  const { invoiceOperation,'),source.indexOf('  ipcMain.handle("purchases:create"')),context);
 vm.runInContext(source.slice(source.indexOf('  ipcMain.handle("purchases:create"'),source.indexOf('  ipcMain.handle("shipping:settle-cod"')),context);
 const read=name=>policy.readCollection(name,get),snapshot=()=>JSON.stringify(db.prepare('SELECT * FROM kv_store ORDER BY key').all());
 const purchase=(total,paid,quantity=1,price=total)=>handlers.get('purchases:create')({sender:{id:1}},{invoice:{invoiceNumber:'P',date:'2026-10-16',supplierId:'s',branchId:'main',lines:[{id:'L',productId:'decimal',unit:'unit',quantity,price,subtotal:total}],total,amountPaid:paid}});
 const pay=(id,amount,operationId='payment')=>handlers.get('payments:record')({sender:{id:1}},{kind:'purchase',invoiceId:id,amount,operationId,paymentMethod:'cash'});
 return {db,get,seed,read,snapshot,purchase,pay};
}

const mode=process.argv[2],f=fixture();
try {
 if(mode==='legacy') {
  const r=f.purchase(0.3,0.1);assert.equal(r.ok,true,JSON.stringify(r));
  const old={...r.invoice,remaining:0.19999999999999998};
  // Isolated canonical legacy fixture, not a migration or product normalization.
  f.db.prepare('UPDATE kv_store SET value=? WHERE key=?').run(JSON.stringify([old]),P+'purchaseInvoices#0000');
  Q.rebuildEntity(f.db,'purchaseInvoices');
  const before=f.snapshot(),p=f.pay(old.id,0.2);
  assert.equal(p.ok,false);assert.match(p.error,/precision_loss/);assert.equal(f.snapshot(),before);
  assert.equal(f.read('purchaseInvoices')[0].remaining,old.remaining);
 } else {
  const [total,paid,due,q,price]=({settlement:[0.3,0.1,0.2,3,0.1],decimal:[0.3,0.1,0.2,3,0.1],neighbor:[0.87,0.29,0.58,3,0.29],subcent:[0.012,0.004,0.008,3,0.004],split:[0.3,0.1,0.2,3,0.1],large:[1e16,9999999999999996,4,1,1e16]})[mode];
  const r=f.purchase(total,paid,q,price);assert.equal(r.ok,true,JSON.stringify(r));
  if(mode!=='settlement') assert.equal(r.invoice.remaining,due,'canonical purchase due');
  if(mode==='large') {const before=f.snapshot(),bad=f.pay(r.invoice.id,0.01,'too-small');assert.equal(bad.ok,false);assert.equal(f.snapshot(),before);}
  const amounts=mode==='split'?[0.07,0.03,0.1]:[due];let last;
  for(const [i,amount] of amounts.entries()) {
   last=f.pay(r.invoice.id,amount,'pay-'+i);assert.equal(last.ok,true,JSON.stringify(last));
   assert.equal(require('../electron/financial-payments.cjs').acknowledgePayment(f.db,last.operationId,{id:'owner'}).ok,true);
  }
  assert.equal(last.invoice.remaining,0);assert.equal(last.invoice.amountPaid,total);
  const before=f.snapshot(),again=f.pay(r.invoice.id,amounts.at(-1),'pay-'+(amounts.length-1));assert.equal(again.replayed,true);assert.equal(f.snapshot(),before);
  assert.equal(last.invoice.paymentLog.length,amounts.length);
  assert.equal(f.read('cashEntries').length,amounts.length+1);
 }
 console.log(JSON.stringify({ok:true,mode,layer:'production purchase/payment handlers with real isolated SQLite; session plumbing supplied'}));
}finally{f.db.close();}
