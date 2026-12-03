// @vitest-environment jsdom
import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,beforeEach,expect,it} from 'vitest';
import type {ReactNode} from 'react';
import {AppProvider,useApp} from '../../../src/store/AppContext';
import {useAutoPartsPro} from '../../../src/store/AutoPartsProContext';
import {lsClearAll,lsSetBatch} from '../../../src/lib/storage';
import type {InvoiceLine,PurchaseInvoice} from '../../../src/types';
const wrapper=({children}:{children:ReactNode})=><AppProvider>{children}</AppProvider>;
beforeEach(()=>{localStorage.clear();lsClearAll();});afterEach(cleanup);
function fixture(branchId?:string,single=false){
 if(!arguments.length)branchId='other';
 const line:InvoiceLine={id:'L',productId:'p',productName:'Part',unit:'unit',quantity:3,price:0.1,subtotal:0.3};
 const inv:PurchaseInvoice={id:'pur',invoiceNumber:'P',date:'2026-10-16',createdAt:'2026-10-16T00:00:00Z',supplierId:'s',supplierName:'Supplier',branchId,lines:[line],total:0.3,amountPaid:0.1,remaining:0.2,status:'partial'};
 lsSetBatch({products:[{id:'p',code:'P',name:'Part',category:'test',unit:'unit',quantity:1003,purchasePrice:0.1,avgCost:0.1,retailPrice:1,wholesalePrice:1,minStock:0,hasExpiry:false,archived:false}],suppliers:[{id:'s',name:'Supplier'}],purchaseInvoices:[inv],purchaseReturns:[],cashEntries:[{id:'cash',type:'purchase-payment',amount:-0.1,referenceId:'pur',date:inv.date}],stockMovements:[{id:'mov',productId:'p',productName:'Part',type:'purchase',quantity:3,referenceId:'pur',referenceType:'purchase',date:inv.date}],branches:single?[{id:'main',name:'Main',isMain:true,active:true}]:[{id:'main',name:'Main',isMain:true,active:true},{id:'other',name:'Other',active:true}],branchStocks:single?[{branchId:'main',productId:'p',quantity:1003}]:[{branchId:'main',productId:'p',quantity:branchId==='main'?603:600},{branchId:'other',productId:'p',quantity:branchId==='main'?400:403}]});
 const h=renderHook(()=>({app:useApp(),pro:useAutoPartsPro()}),{wrapper});
 const edit=(q:number)=>act(()=>h.result.current.app.updatePurchaseInvoice('pur',{date:inv.date,lines:[{...line,quantity:q,subtotal:q/10}]}));
 const check=(q:number)=>{expect(h.result.current.app.products[0].quantity).toBe(1000+q);expect(h.result.current.pro.branchQuantity('main','p')).toBe(branchId==='main'?600+q:600);expect(h.result.current.pro.branchQuantity('other','p')).toBe(branchId==='main'?400:400+q);};
 return {h,inv,line,edit,check};
}
it.each(['main','other'])('H02 net increases/decreases and repeated edits stay in %s before persistence and remount',async branch=>{
 const f=fixture(branch);for(const q of [4,2,5,3]){f.edit(q);f.check(q);const ledger=await f.h.result.current.app.hydrateStockMovements();expect(ledger.reduce((s,m)=>s+m.quantity,0)).toBe(q);}
 await act(async()=>{await new Promise(r=>setTimeout(r,2200));});f.h.unmount();const h=renderHook(()=>({app:useApp(),pro:useAutoPartsPro()}),{wrapper});expect(h.result.current.app.products[0].quantity).toBe(1003);expect(h.result.current.pro.branchQuantity(branch,'p')).toBe(branch==='main'?603:403);
});
it.each(['main','other'])('H02 repeated-product lines aggregate their net change in %s',branch=>{
 const f=fixture(branch);for(const quantities of [[2,2],[1,1],[3,2]]){act(()=>f.h.result.current.app.updatePurchaseInvoice('pur',{date:f.inv.date,lines:quantities.map((q,i)=>({...f.line,id:'line-'+i,quantity:q,subtotal:q/10}))}));f.check(quantities[0]+quantities[1]);}
});
it('H02 partial return locks the purchase edit and preserves the remaining returnable quantity',async()=>{
 const f=fixture('main');f.edit(4);act(()=>f.h.result.current.app.addPurchaseReturn({date:f.inv.date,originalInvoiceId:'pur',originalInvoiceNumber:'P',supplierId:'s',supplierName:'Supplier',lines:[{...f.line,id:'ret',sourceLineId:'L',quantity:1,subtotal:0.1}],total:0.1}));
 expect(()=>f.edit(2)).toThrow('linked_invoice_edit_locked:return');f.check(3);
 const ledger=await f.h.result.current.app.hydrateStockMovements();expect(ledger.reduce((s,m)=>s+m.quantity,0)).toBe(3);
 const before=f.h.result.current.app.products;expect(()=>act(()=>f.h.result.current.app.addPurchaseReturn({date:f.inv.date,originalInvoiceId:'pur',originalInvoiceNumber:'P',supplierId:'s',supplierName:'Supplier',lines:[{...f.line,id:'excess',sourceLineId:'L',quantity:4,subtotal:0.4}],total:0.4}))).toThrow();expect(f.h.result.current.app.products).toEqual(before);
 act(()=>f.h.result.current.app.addPurchaseReturn({date:f.inv.date,originalInvoiceId:'pur',originalInvoiceNumber:'P',supplierId:'s',supplierName:'Supplier',lines:[{...f.line,id:'full',sourceLineId:'L',quantity:3,subtotal:0.3}],total:0.3}));f.check(0);expect(f.h.result.current.app.purchaseInvoices[0]).toMatchObject({total:0,remaining:0,overpayment:0.1});
});
it('H02 consumed receiving stock cannot be borrowed from another branch or invented by an unchanged edit',()=>{
 const f=fixture();const products=f.h.result.current.app.products.map(p=>({...p,quantity:901}));f.h.unmount();lsSetBatch({products,branchStocks:[{branchId:'main',productId:'p',quantity:900},{branchId:'other',productId:'p',quantity:1}]});const h=renderHook(()=>({app:useApp(),pro:useAutoPartsPro()}),{wrapper});const edit=(q:number)=>act(()=>h.result.current.app.updatePurchaseInvoice('pur',{date:f.inv.date,lines:[{...f.line,quantity:q,subtotal:q/10}]}));edit(3);expect(h.result.current.app.products[0].quantity).toBe(901);const before={products:h.result.current.app.products,invoices:h.result.current.app.purchaseInvoices,branches:h.result.current.pro.branchStocks};expect(()=>edit(1)).toThrow();expect({products:h.result.current.app.products,invoices:h.result.current.app.purchaseInvoices,branches:h.result.current.pro.branchStocks}).toEqual(before);
});
it('H02 missing multi-branch provenance rejects stock edits without changing invoice or stock',()=>{
 const f=fixture(undefined);const before={products:f.h.result.current.app.products,invoices:f.h.result.current.app.purchaseInvoices,branches:f.h.result.current.pro.branchStocks};expect(()=>f.edit(4)).toThrow(/branch|فرع/);expect({products:f.h.result.current.app.products,invoices:f.h.result.current.app.purchaseInvoices,branches:f.h.result.current.pro.branchStocks}).toEqual(before);
});
it('H02 legacy single-branch provenance has one documented allocation',()=>{
 const f=fixture(undefined,true);f.edit(4);expect(f.h.result.current.app.products[0].quantity).toBe(1004);expect(f.h.result.current.pro.branchQuantity('main','p')).toBe(1004);
});
it('H02 ordinary fractional edit quantities retain exact receiving allocations',()=>{
 const f=fixture();for(const q of [4.25,2.5,3]){f.edit(q);f.check(q);}
});
it('H02 price-only legacy edit does not invent missing multi-branch provenance',()=>{
 const f=fixture(undefined);const before=f.h.result.current.pro.branchStocks;act(()=>f.h.result.current.app.updatePurchaseInvoice('pur',{date:f.inv.date,lines:[{...f.line,price:0.2,subtotal:0.6}]}));expect(f.h.result.current.pro.branchStocks).toEqual(before);expect(f.h.result.current.app.products[0].quantity).toBe(1003);
});
