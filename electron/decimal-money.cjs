"use strict";

// Operate on the decimal value accepted by the Number-based model. No currency
// scale is imposed. Persisted arithmetic must round-trip to the same decimal value.
function decimal(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("invalid_money:decimal");
  const [mantissa, exponent = "0"] = String(value).toLowerCase().split("e");
  const fraction = (mantissa.split(".")[1] || "").length;
  const scale = fraction - Number(exponent);
  const coefficient = BigInt(mantissa.replace(".", ""));
  return scale < 0 ? [coefficient * 10n ** BigInt(-scale), 0] : [coefficient, scale];
}
function number(coefficient, scale, exact = true) {
  const result = Number(`${coefficient}e-${scale}`);
  if (!Number.isFinite(result)) throw new Error("invalid_money:derived_overflow");
  if (result === 0 && coefficient !== 0n) throw new Error("invalid_money:derived_underflow");
  if (exact) {
    const [stored, places] = decimal(result);
    const common = Math.max(scale, places);
    if (stored * 10n ** BigInt(common - places) !== coefficient * 10n ** BigInt(common - scale)) throw new Error("invalid_money:precision_loss");
  }
  return result;
}
function moneySum(values) {
  const parts = values.map(decimal);
  const scale = parts.reduce((max, part) => Math.max(max, part[1]), 0);
  return number(parts.reduce((sum, [coefficient, places]) => sum + coefficient * 10n ** BigInt(scale - places), 0n), scale);
}
const moneyAdd = (a, b) => moneySum([a, b]);
const moneySubtract = (a, b) => {
  decimal(b);
  return moneySum([a, -b]);
};
function moneyMultiply(a, b) {
  const [left, leftScale] = decimal(a);
  const [right, rightScale] = decimal(b);
  return number(left * right, leftScale + rightScale);
}
/** Proportional unit-price allocation: simplify decimal inputs before the existing Number quotient policy. */
function moneyProportion(value, numerator, denominator, nonterminatingPolicy) {
  const [a,sa]=decimal(value),[b,sb]=decimal(numerator),[c,sc]=decimal(denominator);
  if (c===0n) throw new Error("invalid_money:division_by_zero");
  let n=a*b*10n**BigInt(sc), d=c*10n**BigInt(sa+sb);
  if(d<0n){n=-n;d=-d;}
  let x=n<0n?-n:n,y=d;
  while(y){const r=x%y;x=y;y=r;}
  n/=x||1n;d/=x||1n;
  let twos=0,fives=0,remainder=d;
  while(remainder%2n===0n){remainder/=2n;twos++;}
  while(remainder%5n===0n){remainder/=5n;fives++;}
  if(remainder===1n){const scale=Math.max(twos,fives);return number(n*2n**BigInt(scale-twos)*5n**BigInt(scale-fives),scale);}
  if (nonterminatingPolicy === "return-allocation") {
    // Keep fractional currency for recurring shares. Reserve significand
    // digits for later subtraction of the residual and settlement of tender.
    const places = Math.max(0, 12 - Math.floor(Math.log10(Math.abs(value))) - 1);
    const scaled = n * 10n ** BigInt(places);
    const quotient = scaled / d;
    const residue = scaled % d;
    return number(quotient + ((residue < 0n ? -residue : residue) * 2n >= d ? (n < 0n ? -1n : 1n) : 0n), places);
  }
  // Refunds historically approximate genuinely nonterminating channel shares
  // using this Number product, with an exact-decimal residual in the last
  // channel. Preserve that policy only after proving the exact ratio does not
  // terminate; finite decimal shares above never pass through binary division.
  if(nonterminatingPolicy==='legacy-product'){
    const result=value*(numerator/denominator);
    if(!Number.isFinite(result))throw new Error('invalid_money:derived_overflow');
    if(result===0&&n!==0n)throw new Error('invalid_money:derived_underflow');
    return result;
  }
  // Nonterminating proportional prices already use Number division in this model.
  // This is a derived unit price; later paid/due/credit arithmetic must still round-trip.
  // Round the rational directly to the Number significand, including subnormals.
  // Truncating decimal heads first would add a second, avoidable rounding step.
  const negative=n<0n;
  const magnitude=negative?-n:n;
  let exponent=magnitude.toString(2).length-d.toString(2).length;
  if(exponent>=0 ? magnitude<(d<<BigInt(exponent)) : (magnitude<<BigInt(-exponent))<d) exponent--;
  const shift=exponent>=-1022 ? 52-exponent : 1074;
  const dividend=shift>=0 ? magnitude<<BigInt(shift) : magnitude;
  const divisor=shift>=0 ? d : d<<BigInt(-shift);
  let significand=dividend/divisor;
  const binaryRemainder=dividend%divisor;
  if(binaryRemainder*2n>divisor || (binaryRemainder*2n===divisor && significand%2n!==0n))significand++;
  const result=(negative?-1:1)*Number(significand)*2**(-shift);
  if(!Number.isFinite(result))throw new Error("invalid_money:derived_overflow");
  if(result===0 && n!==0n)throw new Error("invalid_money:derived_underflow");
  return result;
}
function splitSalesTender(total, received, credit = 0, cod = false) {
  if (cod) return { paid: 0, overpayment: 0, collected: 0, remaining: total };
  if (received < 0 || credit < 0) throw new Error("invalid_money:negative_tender");
  const collected = moneyAdd(received, credit);
  const paid = Math.min(total, collected);
  return { paid, overpayment: Math.max(0, moneySubtract(collected, paid)), collected, remaining: Math.max(0, moneySubtract(total, paid)) };
}
function storedDecimal(value) {
  if (typeof value === "number") return decimal(value);
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error("invalid_money:stored_decimal");
  return [BigInt(value.replace(".", "")), (value.split(".")[1] || "").length];
}
function decimalText(coefficient, scale) {
  if (coefficient === 0n) return "0";
  while (scale > 0 && coefficient % 10n === 0n) { coefficient /= 10n; scale -= 1; }
  const sign = coefficient < 0n ? "-" : "";
  const digits = String(coefficient < 0n ? -coefficient : coefficient).padStart(scale + 1, "0");
  return sign + (scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits);
}
/** Exact, serializable running total. No Number conversion or scale rounding. */
function createDecimalMoneyAccumulator(initial = "0") {
  let [coefficient, scale] = storedDecimal(initial);
  return {
    add(value, direction = 1) {
      if (direction !== 1 && direction !== -1) throw new Error("invalid_money:direction");
      const [next, places] = storedDecimal(value);
      if (places > scale) { coefficient *= 10n ** BigInt(places - scale); scale = places; }
      coefficient += BigInt(direction) * next * 10n ** BigInt(scale - places);
    },
    value() { return decimalText(coefficient, scale); },
  };
}
function decimalMoneyProduct(a, b) {
  const [left, leftScale] = decimal(a);
  const [right, rightScale] = decimal(b);
  return decimalText(left * right, leftScale + rightScale);
}
function decimalMoneySum(values) {
  const accumulator = createDecimalMoneyAccumulator();
  for (const value of values) accumulator.add(value);
  return accumulator.value();
}
function decimalMoneyNumber(value) {
  const [coefficient, scale] = storedDecimal(value);
  // Read-only display of an exact text aggregate; never persist this approximate
  // view as a new invoice/payment. Arithmetic above requires round-trip equality.
  return number(coefficient, scale, false);
}
module.exports = { moneyProportion, decimalMoneyProduct, moneyAdd, moneySubtract, moneyMultiply, moneySum, splitSalesTender, createDecimalMoneyAccumulator, decimalMoneySum, decimalMoneyNumber };
