export function moneyAdd(a: number, b: number): number;
export function moneySubtract(a: number, b: number): number;
export function moneyMultiply(a: number, b: number): number;
export function moneySum(values: number[]): number;
export function splitSalesTender(total: number, received: number, credit?: number, cod?: boolean): { paid: number; overpayment: number; collected: number; remaining: number };
export function createDecimalMoneyAccumulator(initial?: number | string): { add(value: number | string, direction?: 1 | -1): void; value(): string };
export function decimalMoneySum(values: (number | string)[]): string;
export function decimalMoneyNumber(value: number | string): number;

export function decimalMoneyProduct(a: number,b: number):string;

export function moneyProportion(value:number,numerator:number,denominator:number,nonterminatingPolicy?:"legacy-product" | "return-allocation"):number;
