// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { AppProvider, useApp } from '../../../src/store/AppContext';
import { lsClearAll, lsGet } from '../../../src/lib/storage';
import { moneyAdd, moneySubtract, moneyMultiply } from '@partflow/decimal-money';

const wrapper = ({children}: {children: ReactNode}) => <AppProvider>{children}</AppProvider>;
beforeEach(() => { localStorage.clear(); lsClearAll(); });
afterEach(cleanup);
function fixture() {
  const hook = renderHook(useApp, {wrapper});
  let id = '';
  act(() => { id = hook.result.current.addProduct({code:'FIN-REPAIR',name:'Pieces',unit:'box',retailUnit:'piece',piecesPerUnit:12,quantity:100,looseQuantity:0,purchasePrice:120,avgCost:120,retailPrice:240,wholesalePrice:240,category:'audit',minStock:0,archived:false,hasExpiry:false}).id; });
  return {...hook,id};
}
it('snapshots cost in the sold piece unit and retains it after product cost changes and returns', async () => {
  const {result,id} = fixture();
  let invoiceId = '';
  await act(async () => { invoiceId = (await result.current.addSalesInvoice({invoiceNumber:'PIECE',date:'2026-10-15',customerId:'customer',customerName:'Customer',lines:[{id:'piece',productId:id,productName:'Pieces',unit:'piece',isRetailUnit:true,priceType:'retail',quantity:2,price:240,subtotal:480}],total:480,amountReceived:480,paymentType:'cash',priceType:'retail'})).id; });
  const invoice = result.current.salesInvoices.find(x=>x.id===invoiceId)!;
  expect(invoice.lines[0].costPrice).toBe(10);
  expect(invoice.total - invoice.lines[0].costPrice! * 2).toBe(460);
  act(() => { result.current.updateProduct(id,{avgCost:240,purchasePrice:240}); });
  act(() => { result.current.addSalesReturn({originalInvoiceId:invoiceId,originalInvoiceNumber:'PIECE',date:'2026-10-15',customerId:'customer',customerName:'Customer',lines:[{...invoice.lines[0],id:'ret',sourceLineId:'piece',quantity:1,subtotal:240}],total:240,refundCash:true}); });
  expect(result.current.salesReturns[0].lines[0].costPrice).toBe(10);
  expect(result.current.products.find(x=>x.id===id)).toMatchObject({quantity:99,looseQuantity:11});
  act(() => { result.current.addSalesReturn({originalInvoiceId:invoiceId,originalInvoiceNumber:'PIECE',date:'2026-10-15',customerId:'customer',customerName:'Customer',lines:[{...invoice.lines[0],id:'ret2',sourceLineId:'piece',quantity:1,subtotal:240}],total:240,refundCash:true}); });
  expect(result.current.products.find(x=>x.id===id)).toMatchObject({quantity:100,looseQuantity:0});
});
it('rejects excess stock before changing product or ledger, including stale same-render calls', () => {
  const {result,id}=fixture();
  const before = result.current.products;
  const movements = result.current.stockMovements;
  act(() => { expect(() => result.current.adjustStock(id,-110,'excess')).toThrow(); });
  expect(result.current.products).toEqual(before);
  expect(result.current.stockMovements).toEqual(movements);
  act(() => {
    result.current.adjustStock(id,-60,'first');
    expect(() => result.current.adjustStock(id,-60,'stale')).toThrow();
  });
  expect(result.current.products.find(x=>x.id===id)?.quantity).toBe(40);
  act(() => { result.current.adjustStock(id,-40,'exact'); });
  expect(result.current.products.find(x=>x.id===id)?.quantity).toBe(0);
  expect(lsGet<import('../../../src/types').StockMovement[]>('stockMovements',[]).filter(x=>x.productId===id).reduce((n,x)=>n+x.quantity,0)).toBe(-100);
});
it('rejects decimal additions, subtractions and products whose exact result cannot be stored', () => {
  expect(() => moneyAdd(9999999999999996,0.01)).toThrow(/precision/);
  expect(() => moneySubtract(1e16,0.01)).toThrow(/precision/);
  expect(() => moneyMultiply(9007199254740991,1.01)).toThrow(/precision/);
  expect(moneyAdd(0.1,0.2)).toBe(0.3);
  expect(moneySubtract(0.3,0.1)).toBe(0.2);
  expect(moneyMultiply(0.333,0.1)).toBe(0.0333);
});
it('preserves independent box and piece snapshots on a mixed invoice through returns and reload', async()=>{
  const f=fixture();
  const lines=[{id:'box',productId:f.id,productName:'Pieces',unit:'box',quantity:1,price:240,subtotal:240,priceType:'wholesale' as const},{id:'piece',productId:f.id,productName:'Pieces',unit:'piece',isRetailUnit:true,quantity:1,price:240,subtotal:240,priceType:'retail' as const}];
  let invoiceId='';
  await act(async()=>{invoiceId=(await f.result.current.addSalesInvoice({invoiceNumber:'MIXED-UNITS',date:'2026-10-15',customerId:'customer',customerName:'Customer',lines,total:480,amountReceived:480,paymentType:'cash',priceType:'wholesale'})).id;});
  const invoice=f.result.current.salesInvoices.find(x=>x.id===invoiceId)!;
  expect(invoice.lines.map(x=>x.costPrice)).toEqual([120,10]);
  expect(480-120-10).toBe(350);
  expect(f.result.current.products.find(x=>x.id===f.id)).toMatchObject({quantity:98,looseQuantity:11});
  act(()=>{f.result.current.updateProduct(f.id,{avgCost:240,purchasePrice:240});});
  for(const line of [...invoice.lines].reverse()){
    act(()=>{f.result.current.addSalesReturn({originalInvoiceId:invoiceId,originalInvoiceNumber:'MIXED-UNITS',date:'2026-10-15',customerId:'customer',customerName:'Customer',lines:[{...line,id:'return-'+line.id,sourceLineId:line.id}],total:240,refundCash:true});});
  }
  expect(f.result.current.products.find(x=>x.id===f.id)).toMatchObject({quantity:100,looseQuantity:0});
  expect(f.result.current.salesReturns.map(x=>x.lines[0].costPrice).sort((a,b)=>a!-b!)).toEqual([10,120]);
  f.unmount();
  const restarted=renderHook(useApp,{wrapper});
  expect(restarted.result.current.salesInvoices.find(x=>x.id===invoiceId)?.lines.map(x=>x.costPrice)).toEqual([120,10]);
  expect(restarted.result.current.products.find(x=>x.id===f.id)).toMatchObject({quantity:100,looseQuantity:0});
});
it('rejects an unrepresentable edit before stock, invoice, cash or ledger changes',async()=>{
  const f=fixture();let invoiceId='';
  await act(async()=>{invoiceId=(await f.result.current.addSalesInvoice({invoiceNumber:'EXTREME-EDIT',date:'2026-10-15',customerId:'customer',customerName:'Customer',lines:[{id:'line',productId:f.id,productName:'Pieces',unit:'box',quantity:1,price:1e16,subtotal:1e16}],total:1e16,amountReceived:0,paymentType:'account',priceType:'wholesale'})).id;});
  const invoice=f.result.current.salesInvoices.find(x=>x.id===invoiceId)!;
  const before={products:f.result.current.products,invoices:f.result.current.salesInvoices,cash:f.result.current.cashEntries,ledger:lsGet('stockMovements',[])};
  act(()=>{expect(()=>f.result.current.updateSalesInvoice(invoiceId,{...invoice,lines:[{...invoice.lines[0],quantity:2,subtotal:2e16}],discount:0.01})).toThrow(/precision_loss/);});
  expect({products:f.result.current.products,invoices:f.result.current.salesInvoices,cash:f.result.current.cashEntries,ledger:lsGet('stockMovements',[])}).toEqual(before);
});
