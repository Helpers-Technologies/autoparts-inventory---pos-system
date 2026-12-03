// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it} from 'vitest';
import {act,cleanup,renderHook} from '@testing-library/react';
import type {ReactNode} from 'react';
import {AppProvider,useApp} from '../../../src/store/AppContext';
import {lsClearAll,lsGet,lsSet} from '../../../src/lib/storage';
import {branchStocksAfterSale,reconcileBranchStocks} from '../../../src/store/AutoPartsProContext';
import type {SalesInvoice,InvoiceLine} from '../../../src/types';
const wrapper=({children}:{children:ReactNode})=><AppProvider>{children}</AppProvider>;
beforeEach(()=>{localStorage.clear();lsClearAll();});afterEach(cleanup);
function fresh(){const h=renderHook(useApp,{wrapper});let p!:ReturnType<typeof h.result.current.addProduct>,c!:ReturnType<typeof h.result.current.addCustomer>;act(()=>{p=h.result.current.addProduct({code:'R2',name:'Round 2',category:'audit',unit:'unit',quantity:1000,looseQuantity:0,purchasePrice:0.05,avgCost:0.05,retailPrice:100,wholesalePrice:100,minStock:0,hasExpiry:false,archived:false});c=h.result.current.addCustomer({name:'Round 2'});});return {h,p,c};}
async function sale(f:ReturnType<typeof fresh>,quantity=1,price=100,paid=100){let invoice!:Awaited<ReturnType<typeof f.h.result.current.addSalesInvoice>>;await act(async()=>{invoice=await f.h.result.current.addSalesInvoice({invoiceNumber:'R2',date:'2026-10-15',customerId:f.c.id,customerName:f.c.name,lines:[{id:'line',productId:f.p.id,productName:f.p.name,unit:'unit',quantity,price,subtotal:quantity*price}],total:quantity*price,amountReceived:paid,paymentType:'account',paymentMethod:'cash',priceType:'wholesale'});});return invoice;}
const financial=(a:ReturnType<typeof useApp>)=>({products:a.products,invoices:a.salesInvoices,returns:a.salesReturns,cash:a.cashEntries,movements:a.stockMovements});
it.each([-50,NaN,Infinity,null,'50'])('PFPOST-H01 rejects supplied edit cost %s before any financial mutation',async cost=>{const f=fresh(),inv=await sale(f),before=financial(f.h.result.current);expect(()=>act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[{...inv.lines[0],costPrice:cost as number}],amountReceived:100,discount:0}))).toThrow();expect(financial(f.h.result.current)).toEqual(before);});
it('PFPOST-H01 preserves zero and omitted transaction-time costs through edit persistence and remount',async()=>{const f=fresh(),inv=await sale(f);act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[{...inv.lines[0],costPrice:0}],amountReceived:100,discount:0}));act(()=>f.h.result.current.updateProduct(f.p.id,{avgCost:50}));const {costPrice:_,...omitted}=inv.lines[0];act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[omitted],amountReceived:100,discount:0}));expect(f.h.result.current.salesInvoices[0].lines[0].costPrice).toBe(0);await act(async()=>{await new Promise(r=>setTimeout(r,2200));});expect(lsGet<typeof inv[]>('salesInvoices',[])[0].lines[0].costPrice).toBe(0);f.h.unmount();const restart=renderHook(useApp,{wrapper});expect(restart.result.current.salesInvoices[0].lines[0].costPrice).toBe(0);});
it('PFPOST-H02 branch caller keeps one sold piece as one piece, including repeated mixed-unit lines',()=>{const p={id:'p',piecesPerUnit:12,purchasePrice:120,quantity:100};const initial=[{productId:'p',branchId:'main',quantity:60,updatedAt:'seed'},{productId:'p',branchId:'other',quantity:40,updatedAt:'seed'}];const next=branchStocksAfterSale(initial,'main',[{productId:'p',quantity:1,isRetailUnit:true}], 'now', [p]);expect(next[0].quantity*12+((next[0] as {looseQuantity?:number}).looseQuantity??0)).toBe(719);expect(next[1]).toEqual(initial[1]);});
it('PFPOST-H03 completes the original cash 1/card 2 partial return with exact method amounts',async()=>{const f=fresh(),inv=await sale(f,10,0.3,1);await act(async()=>{await f.h.result.current.recordSalesReceipt(inv.id,2,'card');});act(()=>f.h.result.current.addSalesReturn({date:inv.date,originalInvoiceId:inv.id,originalInvoiceNumber:inv.invoiceNumber,customerId:f.c.id,customerName:f.c.name,lines:[{...inv.lines[0],id:'return',sourceLineId:'line',quantity:1,subtotal:0.3}],total:0.3,refundCash:true}));expect(f.h.result.current.salesReturns[0].refundPayments).toEqual([{paymentMethod:'cash',amount:0.1},{paymentMethod:'card',amount:0.2}]);expect(f.h.result.current.products.find(p=>p.id===f.p.id)?.quantity).toBe(991);expect(f.h.result.current.salesInvoices[0]).toMatchObject({amountReceived:2.7,remaining:0});});

it('PFPOST-H01 rejected negative edit stays unchanged after the save debounce and restart',async()=>{const f=fresh(),inv=await sale(f);expect(()=>act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[{...inv.lines[0],costPrice:-50}],amountReceived:100,discount:0}))).toThrow();await act(async()=>{await new Promise(r=>setTimeout(r,2200));});f.h.unmount();const restart=renderHook(useApp,{wrapper});expect(restart.result.current.salesInvoices[0].lines[0].costPrice).toBe(0.05);expect(restart.result.current.products.find(p=>p.id===f.p.id)?.quantity).toBe(999);expect(restart.result.current.cashEntries.filter(e=>e.referenceId===inv.id)).toHaveLength(1);});

it('PFPOST-H03 repeated partial refunds return all stock and the original method totals',async()=>{const f=fresh(),inv=await sale(f,10,0.3,1);await act(async()=>{await f.h.result.current.recordSalesReceipt(inv.id,2,'card');});for(let i=0;i<10;i++){act(()=>f.h.result.current.addSalesReturn({date:inv.date,originalInvoiceId:inv.id,originalInvoiceNumber:inv.invoiceNumber,customerId:f.c.id,customerName:f.c.name,lines:[{...inv.lines[0],id:'return-'+i,sourceLineId:'line',quantity:1,subtotal:0.3}],total:0.3,refundCash:true}));expect(f.h.result.current.salesReturns[0].refundPayments).toEqual([{paymentMethod:'cash',amount:0.1},{paymentMethod:'card',amount:0.2}]);}expect(f.h.result.current.products.find(p=>p.id===f.p.id)?.quantity).toBe(1000);expect(f.h.result.current.salesInvoices[0]).toMatchObject({amountReceived:0,remaining:0});expect(f.h.result.current.cashEntries.filter(e=>e.amount===-0.1&&e.paymentMethod==='cash')).toHaveLength(10);expect(f.h.result.current.cashEntries.filter(e=>e.amount===-0.2&&e.paymentMethod==='card')).toHaveLength(10);});
it('PFPOST-H03 discounted partial return preserves exact collection-method proportions',async()=>{
 const f=fresh();let inv!:SalesInvoice;
 await act(async()=>{inv=await f.h.result.current.addSalesInvoice({invoiceNumber:'DISCOUNT',date:'2026-10-15',customerId:f.c.id,customerName:f.c.name,lines:[{id:'line',productId:f.p.id,productName:f.p.name,unit:'unit',quantity:10,price:0.3,subtotal:3}],discount:0.3,total:2.7,amountReceived:0.9,paymentType:'account',paymentMethod:'cash',priceType:'wholesale'});});
 await act(async()=>{await f.h.result.current.recordSalesReceipt(inv.id,1.8,'card');});
 act(()=>f.h.result.current.addSalesReturn({date:inv.date,originalInvoiceId:inv.id,originalInvoiceNumber:inv.invoiceNumber,customerId:f.c.id,customerName:f.c.name,lines:[{...inv.lines[0],id:'r',sourceLineId:'line',quantity:1,price:0.27,subtotal:0.27}],total:0.27,refundCash:true}));
 expect(f.h.result.current.salesReturns[0].refundPayments).toEqual([{paymentMethod:'cash',amount:0.09},{paymentMethod:'card',amount:0.18}]);expect(f.h.result.current.salesInvoices[0]).toMatchObject({amountReceived:2.43,remaining:0});expect(f.h.result.current.products.find(p=>p.id===f.p.id)?.quantity).toBe(991);
});

it('PFPOST-H02 keeps mixed-unit edits, returns and cancellation in their original source branch',async()=>{
 const f=fresh();act(()=>f.h.result.current.updateProduct(f.p.id,{unit:'box',quantity:100,piecesPerUnit:12,looseQuantity:0,purchasePrice:120,avgCost:120}));
 lsSet('branches',[{id:'main',name:'Main',isMain:true,active:true},{id:'other',name:'Other',active:true}]);lsSet('branchStocks',[{branchId:'main',productId:f.p.id,quantity:60},{branchId:'other',productId:f.p.id,quantity:40}]);act(()=>window.dispatchEvent(new Event('autoparts:pro-data-restored')));
 const line:InvoiceLine={id:'piece',productId:f.p.id,productName:f.p.name,unit:'piece',quantity:1,price:240,subtotal:240,isRetailUnit:true,priceType:'retail'};let inv!:SalesInvoice;
 await act(async()=>{inv=await f.h.result.current.addSalesInvoice({invoiceNumber:'PIECE',date:'2026-10-15',customerId:f.c.id,customerName:f.c.name,branchId:'main',lines:[line],total:240,amountReceived:0,paymentType:'account',priceType:'retail'});});
 const base=(branch:string)=>{const row=lsGet<Array<{branchId:string;quantity:number;looseQuantity?:number}>>('branchStocks',[]).find(r=>r.branchId===branch)!;return row.quantity*12+(row.looseQuantity??0);};
 expect(base('main')).toBe(719);expect(base('other')).toBe(480);expect(f.h.result.current.salesInvoices[0].lines[0].costPrice).toBe(10);
 act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[{...line,quantity:2,subtotal:480}],amountReceived:0,discount:0}));expect(base('main')).toBe(718);
 act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[{...line,isRetailUnit:false,unit:'box',quantity:1,subtotal:240}],amountReceived:0,discount:0}));expect(base('main')).toBe(708);expect(f.h.result.current.salesInvoices[0].lines[0].costPrice).toBe(120);
 act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,date:inv.date,lines:[line],amountReceived:0,discount:0}));expect(base('main')).toBe(719);
 act(()=>f.h.result.current.addSalesReturn({date:inv.date,originalInvoiceId:inv.id,originalInvoiceNumber:inv.invoiceNumber,customerId:f.c.id,customerName:f.c.name,lines:[{...line,id:'r',sourceLineId:'piece'}],total:240,refundCash:true}));expect(base('main')).toBe(720);expect(base('other')).toBe(480);
 expect(()=>act(()=>f.h.result.current.updateSalesInvoice(inv.id,{...inv,lines:[{...line,isRetailUnit:false,unit:'box'}],amountReceived:0}))).toThrow();
 expect(base('main')).toBe(720);expect(base('other')).toBe(480);
 act(()=>f.h.result.current.cancelSalesInvoice(inv.id,'cash'));expect(base('main')).toBe(720);expect(f.h.result.current.products.find(p=>p.id===f.p.id)).toMatchObject({quantity:100,looseQuantity:0});
});

it('PFPOST-H02 loads legacy whole-box rows without redistributing historical missing pieces',()=>{
 const rows=[{branchId:'main',productId:'p',quantity:59,updatedAt:'historical'},{branchId:'other',productId:'p',quantity:40,updatedAt:'historical'}];
 expect(reconcileBranchStocks(rows,[{id:'p',quantity:99,looseQuantity:11,piecesPerUnit:12}],[{id:'main',isMain:true},{id:'other'}])).toEqual(rows);
});

it.each([
  { collected: 100, remaining: 100, credit: 0 },
  { collected: 250, remaining: 0, credit: 50 },
])("applies a sales return to debt first with $collected collected", async ({ collected, remaining, credit }) => {
  const fixture = fresh();
  const app = () => fixture.h.result.current;
  act(() => app().updateProduct(fixture.p.id, { quantity: 10 }));
  const invoice = await sale(fixture, 3, 100, 0);
  await act(async () => { await app().recordSalesReceipt(invoice.id, collected, "cash"); });
  act(() => app().addSalesReturn({
    date: invoice.date, originalInvoiceId: invoice.id, originalInvoiceNumber: invoice.invoiceNumber,
    customerId: invoice.customerId, customerName: invoice.customerName, total: 100, refundCash: false,
    lines: [{ ...invoice.lines[0], id: "ret-1", sourceLineId: invoice.lines[0].id, quantity: 1, subtotal: 100 }],
  }));
  const settled = app().salesInvoices.find(row => row.id === invoice.id)!;
  expect([app().products.find(row => row.id === fixture.p.id)?.quantity,
    settled.remaining, settled.overpayment ?? 0,
    app().cashEntries.reduce((sum, entry) => sum + entry.amount, 0)])
    .toEqual([8, remaining, credit, collected]);
  expect(app().salesReturns[0]).toMatchObject({ refundCash: false, refundAmount: 0, refundPayments: [] });
});

it("preserves a positive inventory value when an expensive purchase return exceeds the mixed cost pool", async () => {
  const fixture = fresh();
  const app = () => fixture.h.result.current;
  let supplier!: ReturnType<ReturnType<typeof useApp>["addSupplier"]>;
  act(() => {
    app().updateProduct(fixture.p.id, { quantity: 0, purchasePrice: 40, avgCost: 40 });
    supplier = app().addSupplier({ name: "Mixed cost supplier" });
  });
  const purchase = (price: number) => {
    let invoice!: ReturnType<ReturnType<typeof useApp>["addPurchaseInvoice"]>;
    act(() => {
      invoice = app().addPurchaseInvoice({
        invoiceNumber: `P-${price}`, date: "2026-10-15",
        supplierId: supplier.id, supplierName: supplier.name, amountPaid: 0,
        lines: [{ id: "purchase-line", productId: fixture.p.id, productName: fixture.p.name,
          unit: "unit", quantity: 10, price, subtotal: 10 * price }],
        total: 10 * price,
      });
    });
    return invoice;
  };
  purchase(40);
  const expensive = purchase(80);
  await sale(fixture, 14, 100, 1400);
  expect(app().products.find(row => row.id === fixture.p.id)).toMatchObject({ quantity: 6, avgCost: 60 });

  act(() => app().addPurchaseReturn({
    originalInvoiceId: expensive.id, originalInvoiceNumber: expensive.invoiceNumber,
    supplierId: supplier.id, supplierName: supplier.name, date: expensive.date, total: 400,
    lines: [{ ...expensive.lines[0], id: "purchase-return", sourceLineId: "purchase-line", quantity: 5, subtotal: 400 }],
  }));
  expect(app().products.find(row => row.id === fixture.p.id)).toMatchObject({ quantity: 1, avgCost: 60 });
  expect(app().purchaseInvoices.find(row => row.id === expensive.id)?.remaining).toBe(400);
  const finalSale = await sale(fixture);
  expect(finalSale.lines[0].costPrice).toBe(60);
});

it("locks the financial fields of a sale linked to a return and allows note changes", async () => {
  const fixture = fresh();
  const app = () => fixture.h.result.current;
  const invoice = await sale(fixture, 3, 100, 0);
  act(() => app().addSalesReturn({
    date: invoice.date, originalInvoiceId: invoice.id, originalInvoiceNumber: invoice.invoiceNumber,
    customerId: invoice.customerId, customerName: invoice.customerName, total: 100, refundCash: false,
    lines: [{ ...invoice.lines[0], id: "ret-1", sourceLineId: invoice.lines[0].id, quantity: 1, subtotal: 100 }],
  }));
  const settled = app().salesInvoices.find(row => row.id === invoice.id)!;
  const before = financial(app());
  expect(() => act(() => app().updateSalesInvoice(invoice.id, {
    ...settled, lines: [{ ...settled.lines[0], price: 120, subtotal: 360 }],
  }))).toThrow(/linked_invoice_edit_locked/);
  expect(financial(app())).toEqual(before);
  act(() => app().updateSalesInvoice(invoice.id, { ...settled, notes: "Reviewed linked sale" }));
  expect(app().salesInvoices[0]).toEqual({ ...settled, notes: "Reviewed linked sale" });
  expect(app().cashEntries).toEqual(before.cash);
  expect(app().products).toEqual(before.products);
});

it("locks a sale after a same-day receipt and preserves the payment when notes change", async () => {
  const fixture = fresh();
  const app = () => fixture.h.result.current;
  const invoice = await sale(fixture, 3, 100, 0);
  await act(async () => { await app().recordSalesReceipt(invoice.id, 40, "cash"); });
  const paid = app().salesInvoices.find(row => row.id === invoice.id)!;
  expect(paid.amountReceived).toBe(40);
  const before = financial(app());
  expect(() => act(() => app().updateSalesInvoice(invoice.id, {
    ...paid, lines: [{ ...paid.lines[0], price: 120, subtotal: 360 }],
  }))).toThrow(/linked_invoice_edit_locked:payment/);
  expect(financial(app())).toEqual(before);
  act(() => app().updateSalesInvoice(invoice.id, { ...paid, notes: "Receipt reviewed" }));
  expect(app().salesInvoices.find(row => row.id === invoice.id)).toEqual({ ...paid, notes: "Receipt reviewed" });
  expect(app().cashEntries).toEqual(before.cash);
  expect(app().products).toEqual(before.products);
});

it("locks purchase valuation after a sale consumed a line item and allows note changes", async () => {
  const fixture = fresh();
  const app = () => fixture.h.result.current;
  let invoice!: ReturnType<ReturnType<typeof useApp>["addPurchaseInvoice"]>;
  act(() => {
    const supplier = app().addSupplier({ name: "Linked purchase supplier" });
    invoice = app().addPurchaseInvoice({
      invoiceNumber: "P-LINKED", date: "2026-10-14", supplierId: supplier.id,
      supplierName: supplier.name, total: 400, amountPaid: 0,
      lines: [{ id: "purchase-line", productId: fixture.p.id, productName: fixture.p.name,
        unit: "unit", quantity: 10, price: 40, subtotal: 400 }],
    });
  });
  await sale(fixture, 3, 100, 0);
  const before = financial(app());
  expect(() => act(() => app().updatePurchaseInvoice(invoice.id, {
    date: invoice.date, lines: [{ ...invoice.lines[0], price: 90, subtotal: 900 }],
  }))).toThrow(/linked_invoice_edit_locked/);
  expect(financial(app())).toEqual(before);
  act(() => app().updatePurchaseInvoice(invoice.id, { date: invoice.date, lines: invoice.lines, notes: "Reviewed linked purchase" }));
  expect(app().purchaseInvoices[0]).toEqual({ ...invoice, notes: "Reviewed linked purchase" });
  expect(app().products).toEqual(before.products);
  expect(app().cashEntries).toEqual(before.cash);
});
