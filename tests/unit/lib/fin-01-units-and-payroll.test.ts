import {describe,expect,it} from 'vitest';
import {saleLineCost,inventoryValue,stockAdjustment} from '@partflow/inventory-units';
import {employeeMonthlyCommission} from '../../../src/store/_pure';
const product={quantity:99,looseQuantity:11,piecesPerUnit:12,purchasePrice:120,avgCost:120,wholesalePrice:240,retailPrice:240};
describe('FIN01 sold-unit snapshots and held stock',()=>{
  it('values loose stock at average cost, wholesale per box and retail per piece',()=>{
    expect(inventoryValue(product)).toEqual({purchase:11990,wholesale:23980,retail:287760});
    expect(inventoryValue({...product,quantity:0})).toEqual({purchase:110,wholesale:220,retail:2640});
    expect(inventoryValue({...product,avgCost:60}).purchase).toBe(5995);
  });
  it('derives piece and box costs once and preserves explicitly supplied sold-unit snapshots',()=>{
    expect(saleLineCost(product,{quantity:1,isRetailUnit:true})).toBe(10);
    expect(saleLineCost(product,{quantity:1})).toBe(120);
    expect(saleLineCost({...product,avgCost:240},{quantity:1,isRetailUnit:true,costPrice:10})).toBe(10);
    expect(saleLineCost(product,{quantity:1,costPrice:0})).toBe(0);
  });
  it.each([0,-12,1.5,NaN,Infinity])('rejects invalid piece metadata %s',piecesPerUnit=>{
    expect(()=>saleLineCost({...product,piecesPerUnit},{quantity:1,isRetailUnit:true})).toThrow();
  });
  it.each([-50,NaN,Infinity,null,'50'])('rejects explicit malformed or negative cost %s',costPrice=>{
    expect(()=>saleLineCost(product,{quantity:1,costPrice:costPrice as number})).toThrow();
  });
  it('borrows from whole stock when loose pieces are deducted and preserves both movement units',()=>{
    const plan=stockAdjustment({...product,quantity:1,looseQuantity:0},0,-1);
    expect(plan.product).toMatchObject({quantity:0,looseQuantity:11});
    expect(plan.quantity*12+plan.looseDelta).toBe(-1);
    expect(()=>stockAdjustment(plan.product,0,-12)).toThrow(/insufficient_stock/);
    expect(stockAdjustment(plan.product,0,-11).product).toMatchObject({quantity:0,looseQuantity:0});
  });
});
describe('FIN01 approved collection-based commission',()=>{
  const employee={id:'seller',salesCommissionPct:10,monthlyConfigs:{'2026-11':{commissionPct:20}}};
  const invoices=[{id:'sale',createdByUserId:'seller'},{id:'other',createdByUserId:'another'},{id:'cancelled',createdByUserId:'seller',cancelled:true}];
  const returns=[{id:'return',originalInvoiceId:'sale'}];
  const cash=[{referenceId:'sale',date:'2026-10-15',type:'sales-receipt' as const,amount:40},{referenceId:'other',date:'2026-10-15',type:'sales-receipt' as const,amount:100},{referenceId:'cancelled',date:'2026-10-15',type:'sales-receipt' as const,amount:100},{referenceId:'sale',date:'2026-11-01',type:'sales-receipt' as const,amount:160},{referenceId:'return',date:'2026-11-03',type:'adjustment' as const,amount:-20}];
  it('earns 4 from 40 actually collected rather than 20 from a 200 invoice',()=>{
    expect(employeeMonthlyCommission(employee,'2026-10',invoices,returns,cash)).toEqual({collected:40,commission:4});
  });
  it('uses receipt/refund dates, original seller attribution and the monthly rate',()=>{
    expect(employeeMonthlyCommission(employee,'2026-11',invoices,returns,cash)).toEqual({collected:140,commission:28});
    expect(employeeMonthlyCommission(employee,'2026-12',invoices,returns,cash)).toEqual({collected:0,commission:0});
  });
});
