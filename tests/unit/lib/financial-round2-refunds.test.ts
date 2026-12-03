import {expect,it} from 'vitest';
import {getSalesRefundPayments} from '../../../src/lib/salesRefund';
import type {SalesInvoice} from '../../../src/types';
it.each([{cash:1,card:3,request:1,expected:[0.25,0.75]},{cash:0.1,card:0.2,request:0.09,expected:[0.03,0.06]},{cash:1,card:2,request:5,expected:[1,2]}])('refund ratios preserve original methods and collection limits: $cash / $card',({cash,card,request,expected})=>{
 const invoice:SalesInvoice={id:'s',invoiceNumber:'S',date:'2026-10-15',createdAt:'2026-10-15',customerId:'c',customerName:'Customer',lines:[],total:10,amountReceived:cash+card,remaining:10-cash-card,status:'partial',paymentType:'account',priceType:'wholesale',paymentLog:[{id:'cash',date:'2026-10-15',amount:cash,paymentMethod:'cash'},{id:'card',date:'2026-10-15',amount:card,paymentMethod:'card'}]};
 // Exact expected tender from original operands, not a binary sum from this test.
 invoice.amountReceived=cash===0.1?0.3:cash===1&&card===3?4:3;
 expect(getSalesRefundPayments(invoice,request)).toEqual([{paymentMethod:'cash',amount:expected[0]},{paymentMethod:'card',amount:expected[1]}]);
});
