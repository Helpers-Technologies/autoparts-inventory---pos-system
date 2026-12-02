import {moneyAdd,moneyMultiply,moneySubtract,moneySum} from '@partflow/decimal-money';
import {financialErrorMessage} from './moneySafety';

/** Calculate from entered decimal operands; never feed a binary subtotal back into money arithmetic. */
export function salesTotalsView(lines:Array<{quantity:number;price:number}>,discount=0,shipping=0){
  try{
    const gross=moneySum(lines.map(line=>moneyMultiply(line.quantity,line.price)));
    const itemsNet=Math.max(0,moneySubtract(gross,discount));
    return {gross,itemsNet,invoiceNet:moneyAdd(itemsNet,shipping),error:undefined as string|undefined};
  }catch(error){return {gross:0,itemsNet:0,invoiceNet:0,error:financialErrorMessage(error)||'invalid_money'};}
}
