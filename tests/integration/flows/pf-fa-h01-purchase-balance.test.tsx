// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it} from 'vitest';
import {act,cleanup,renderHook} from '@testing-library/react';
import type {ReactNode} from 'react';
import {AppProvider,useApp} from '../../../src/store/AppContext';
import {lsClearAll} from '../../../src/lib/storage';
import type {PurchaseInvoice} from '../../../src/types';
const wrapper=({children}:{children:ReactNode})=><AppProvider>{children}</AppProvider>;
beforeEach(()=>{localStorage.clear();lsClearAll();});afterEach(cleanup);

it('PF-FA-H01 decimal purchase edits and returns preserve paid money and supplier credit',()=>{
 const h=renderHook(useApp,{wrapper});let inv!:PurchaseInvoice;let productId='',supplierId='';
 act(()=>{
  const p=h.result.current.addProduct({code:'H01',name:'H01',category:'test',unit:'unit',quantity:10,purchasePrice:0.1,avgCost:0.1,retailPrice:0.1,wholesalePrice:0.1,minStock:0,hasExpiry:false,archived:false});
  const s=h.result.current.addSupplier({name:'H01 Supplier'});
  productId=p.id;supplierId=s.id;
 });
 act(()=>{inv=h.result.current.addPurchaseInvoice({invoiceNumber:'H01',date:'2026-10-16',supplierId,supplierName:'H01 Supplier',lines:[{id:'line',productId:productId,productName:'H01',unit:'unit',quantity:3,price:0.1,subtotal:0.3}],total:0.3,amountPaid:0.1});});
 expect(inv.remaining).toBe(0.2);
 act(()=>h.result.current.updatePurchaseInvoice(inv.id,{date:inv.date,lines:[{...inv.lines[0],quantity:4,subtotal:0.4}]}));
 expect(h.result.current.purchaseInvoices[0]).toMatchObject({total:0.4,amountPaid:0.1,remaining:0.3});
 for(let i=0;i<4;i++)act(()=>h.result.current.addPurchaseReturn({date:inv.date,originalInvoiceId:inv.id,originalInvoiceNumber:inv.invoiceNumber,supplierId:inv.supplierId,supplierName:inv.supplierName,lines:[{...inv.lines[0],id:'return-'+i,sourceLineId:'line',quantity:1,subtotal:0.1}],total:0.1}));
 expect(h.result.current.purchaseInvoices[0]).toMatchObject({total:0,amountPaid:0,remaining:0,overpayment:0.1});
 expect(h.result.current.cashEntries.filter(e=>e.referenceId===inv.id)).toHaveLength(1);
});
