// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { CashierShift } from '../../../src/types';
import { AppProvider, useApp } from '../../../src/store/AppContext';
import { lsClearAll } from '../../../src/lib/storage';
import { seedSettings } from '../../../src/data/seed';
const prefix='autoparts_inventory_v1::';
const owner={id:'owner',username:'owner',name:'Owner',role:'owner',passwordHash:'test'};
const shift={id:'shift',shiftNumber:1,cashierId:'owner',cashierName:'Owner',cashierUsername:'owner',status:'open',openedAt:'2026-10-14T00:00:00Z',openingCash:100,expectedCash:100,totalSalesCount:0,totalSalesAmount:0,totalCashSales:0,totalVisaSales:0,totalCreditSales:0,totalRefunds:0,totalExpenses:0,salesInvoiceIds:[]};
const invoice=(id:string,total:number)=>({id,invoiceNumber:id,date:'2026-10-14',createdAt:'2026-10-14T09:00:00Z',shiftId:'shift',customerId:'c',customerName:'Customer',lines:[],total,amountReceived:0,remaining:0,status:'paid',priceType:'retail',paymentType:'cash'});
const entry=(id:string,amount:number,referenceId:string)=>({id,date:'2026-10-14',createdAt:'2026-10-14T09:00:00Z',shiftId:'shift',type:amount<0?'adjustment':'sales-receipt',amount,description:amount<0?'رد فاتورة مبيعات':'receipt',referenceId,paymentMethod:'cash'});
const wrapper=({children}:{children:ReactNode})=><AppProvider>{children}</AppProvider>;
beforeEach(()=>{localStorage.clear();lsClearAll();});
afterEach(()=>{cleanup();delete window.desktopAPI;});
async function mount(options:{empty?:boolean;fail?:boolean;defer?:boolean;writeFail?:boolean}={}){
 const rows:Record<string,string>=Object.fromEntries(Object.entries({settings:seedSettings,users:[owner],products:[],customers:[],suppliers:[],shifts:[shift],purchaseInvoices:[],purchaseReturns:[],quotations:[],stockMovements:[],salesInvoices:options.empty?[]:[invoice('A',180),invoice('B',100)],cashEntries:options.empty?[]:[entry('p1',40,'A'),entry('p2',60,'A'),entry('r',-100,'R')],salesReturns:options.empty?[]:[{id:'R',originalInvoiceId:'A',createdAt:'2026-10-14T09:00:00Z',total:180,lines:[]}]}).map(([k,v])=>[prefix+k,JSON.stringify(v)]));
 let release!:()=>void;const pending=new Promise<void>(resolve=>{release=resolve;});
 const getCollection=vi.fn(async (key:string)=>{if(options.defer)await pending;if(options.fail)throw new Error('injected_read_failure');return {[prefix+key]:rows[prefix+key]!};});
 const writes=vi.fn(async (values:Record<string,string>)=>{if(options.writeFail)return false;Object.assign(rows,values);return true;});
 window.desktopAPI={storage:{get:(key:string)=>rows[key]??null,getBatch:async()=>rows,getCollection,setBatch:writes,remove:vi.fn(()=>true),set:vi.fn(()=>true)},auth:{getSession:async()=>({ok:true,user:owner}),login:async()=>({ok:true,user:owner})}} as unknown as NonNullable<typeof window.desktopAPI>;
 const h=renderHook(useApp,{wrapper});await act(async()=>{expect((await h.result.current.login('owner','secret123')).ok).toBe(true);});
 return {...h,release,rows,writes,getCollection};
}
describe('authoritative shift closure hydration',()=>{
 it('waits for delayed collections then saves complete 2/280/100/100 activity',async()=>{const f=await mount({defer:true});let result:CashierShift | undefined,closing!:Promise<CashierShift>;act(()=>{closing=f.result.current.closeShift('shift',100);});expect(f.result.current.shifts[0]?.status).toBe('open');expect(f.writes).not.toHaveBeenCalled();await act(async()=>{f.release();result=await closing;});expect(result).toMatchObject({totalSalesCount:2,totalSalesAmount:280,totalCashSales:100,totalRefunds:100,expectedCash:100,status:'closed'});expect(JSON.parse(f.rows[prefix+'shifts#0000']!)[0]).toMatchObject({totalSalesCount:2,totalSalesAmount:280,totalCashSales:100,totalRefunds:100});});
 it('read failure leaves the shift open without publishing an empty summary',async()=>{const f=await mount({fail:true});await act(async()=>{await expect(f.result.current.closeShift('shift',100)).rejects.toThrow('shift_financial_records_unavailable');});expect(f.result.current.shifts[0]?.status).toBe('open');expect(JSON.parse(f.rows[prefix+'shifts']!)[0].status).toBe('open');expect(f.writes).not.toHaveBeenCalled();});
 it('a genuinely empty hydrated shift closes with zero financial activity',async()=>{const f=await mount({empty:true});await act(async()=>{expect(await f.result.current.closeShift('shift',100)).toMatchObject({totalSalesCount:0,totalCashSales:0,totalRefunds:0,expectedCash:100});});});
 it('failed durable write leaves the shift open',async()=>{const f=await mount({writeFail:true});await act(async()=>{await expect(f.result.current.closeShift('shift',100)).rejects.toThrow('shift_close_persistence_failed');});expect(f.result.current.shifts[0]?.status).toBe('open');expect(JSON.parse(f.rows[prefix+'shifts']!)[0].status).toBe('open');});
 it('duplicate close while hydration is pending cannot publish a second closure',async()=>{const f=await mount({defer:true});let first!:Promise<CashierShift>;act(()=>{first=f.result.current.closeShift('shift',100);});await expect(f.result.current.closeShift('shift',100)).rejects.toThrow('shift_close_in_progress');await act(async()=>{f.release();await first;});expect(f.writes).toHaveBeenCalledOnce();});
});
