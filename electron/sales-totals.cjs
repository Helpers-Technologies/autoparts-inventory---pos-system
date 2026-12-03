"use strict";

const { moneyAdd, moneyMultiply, moneySubtract, moneySum } = require("./decimal-money.cjs");
const { calculateInvoiceTaxBreakdown, divRoundHalfUp, formatScaled, roundDecimal, toBigDecimal } = require("./einvoicing/tax-math.cjs");

function calculateSalesTotals(lines, discount = 0, shipping = 0, vat) {
  const gross = moneySum(lines.map(line => moneyMultiply(line.quantity, line.price)));
  const itemsNet = Math.max(0, moneySubtract(gross, discount));
  if (vat === undefined) return { gross, itemsNet, invoiceNet: moneyAdd(itemsNet, shipping) };
  if (!vat || !["inclusive", "exclusive"].includes(vat.mode) ||
      !Number.isFinite(vat.rate) || vat.rate < 0 || vat.rate > 100) {
    throw new Error("invalid_sales_vat");
  }
  if (!lines.length) return { gross, itemsNet, invoiceNet: moneyAdd(itemsNet, shipping) };
  if (new Set(lines.map((line, index) => line.id || `line_${index + 1}`)).size !== lines.length) {
    throw new Error("invalid_sales_vat");
  }

  const tax = calculateInvoiceTaxBreakdown({ lines, discount, shippingFee: shipping }, {
    vatRate: vat.rate, taxInclusive: vat.mode === "inclusive",
  });
  return {
    gross, itemsNet: moneySubtract(tax.payableAmount, tax.shippingGross), invoiceNet: tax.payableAmount,
    vat: {
      mode: vat.mode, rate: vat.rate, taxableBase: tax.taxExclusiveAmount, amount: tax.taxAmount,
      shippingBase: tax.shippingNet, shippingTax: tax.shippingTax,
      lines: tax.lines.map(line => ({ lineId: line.id, taxableBase: line.taxableAmount, amount: line.taxAmount })),
    },
  };
}

function salesReturnVatAmounts(source, line, quantity, returnedQuantity) {
  const [lineQty, lineScale] = toBigDecimal(line.quantity);
  const prorate = (value, qty) => {
    const [coeff, scale] = toBigDecimal(qty);
    return divRoundHalfUp(roundDecimal(value) * coeff * 10n ** BigInt(lineScale), lineQty * 10n ** BigInt(scale), 0);
  };
  const cumulative = moneyAdd(returnedQuantity, quantity);
  const portion = (value) => Number(formatScaled(prorate(value, cumulative) - prorate(value, returnedQuantity)));
  const vatAmount = portion(source.amount);
  return { subtotal: moneyAdd(portion(source.taxableBase), vatAmount), vatAmount };
}

module.exports = { calculateSalesTotals, salesReturnVatAmounts };
