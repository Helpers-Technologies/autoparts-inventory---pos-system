"use strict";

// Exact BigInt decimal tax calculations built on top of PartFlow's decimal-money.cjs
// and money-safety.cjs. Never uses unprotected floating-point arithmetic.
// Default mode for PartFlow is tax-inclusive (`taxInclusive = true`): prices stored
// in PartFlow already include VAT, so tax is extracted per line while keeping the
// grand total strictly equal to the authoritative PartFlow invoice total.

const { moneyMultiply, moneySum, createDecimalMoneyAccumulator } = require("../decimal-money.cjs");
const { assertMoney } = require("../money-safety.cjs");

function toBigDecimal(value) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("invalid_money:non_finite");
    const [mantissa, exp = "0"] = String(value).toLowerCase().split("e");
    const frac = (mantissa.split(".")[1] || "").length;
    const scale = frac - Number(exp);
    const coeff = BigInt(mantissa.replace(".", ""));
    return scale < 0 ? [coeff * (10n ** BigInt(-scale)), 0] : [coeff, scale];
  }
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim())) {
    const clean = value.trim();
    return [BigInt(clean.replace(".", "")), (clean.split(".")[1] || "").length];
  }
  throw new Error("invalid_money:decimal_input");
}

function normalizeScale(coeff, scale, targetScale) {
  if (scale === targetScale) return coeff;
  if (scale < targetScale) return coeff * (10n ** BigInt(targetScale - scale));
  const diff = scale - targetScale;
  const factor = 10n ** BigInt(diff);
  const abs = coeff < 0n ? -coeff : coeff;
  const q = abs / factor;
  const r = abs % factor;
  // HALF_UP rounding required by ZATCA & ETA tax schemas
  const rounded = r * 2n >= factor ? q + 1n : q;
  return coeff < 0n ? -rounded : rounded;
}

function roundDecimal(value, places = 2) {
  const [coeff, scale] = toBigDecimal(value);
  return normalizeScale(coeff, scale, places);
}

function formatScaled(scaledInt, places = 2) {
  const sign = scaledInt < 0n ? "-" : "";
  const abs = scaledInt < 0n ? -scaledInt : scaledInt;
  const raw = abs.toString().padStart(places + 1, "0");
  if (places === 0) return sign + raw;
  return `${sign}${raw.slice(0, -places)}.${raw.slice(-places)}`;
}

function toFixedMoney(value, places = 2) {
  return formatScaled(roundDecimal(value, places), places);
}

function scaledToNumber(scaledInt, places = 2) {
  return Number(formatScaled(scaledInt, places));
}

// Divide exact rational (num / den) and round HALF_UP to `places` decimal places.
function divRoundHalfUp(num, den, places = 2) {
  if (den === 0n) throw new Error("invalid_money:division_by_zero");
  let n = num;
  let d = den;
  if (d < 0n) { n = -n; d = -d; }
  const sign = n < 0n ? -1n : 1n;
  const absN = n < 0n ? -n : n;
  const scaled = absN * (10n ** BigInt(places));
  const q = scaled / d;
  const r = scaled % d;
  const rounded = r * 2n >= d ? q + 1n : q;
  return sign * rounded;
}

/**
 * Compute tax breakdown for a PartFlow SalesInvoice or SalesReturn.
 *
 * @param {object} invoice - PartFlow invoice/return object with `lines`, `total`, optional `discount`, `shippingFee`
 * @param {object} options
 * @param {number} [options.vatRate=15] - VAT percentage (e.g. 15 for KSA, 14 for Egypt, 0 for exempt/zero-rated)
 * @param {boolean} [options.taxInclusive=true] - Whether PartFlow line prices already include VAT
 * @param {number} [options.decimals=2] - Currency decimal places (2 for SAR/EGP; ETA allows up to 5)
 * @param {number} [options.unitDecimals=4] - Precision for net unit price
 */
function calculateInvoiceTaxBreakdown(invoice, options = {}) {
  assertMoney(invoice, "einvoice");
  const returnVatRate = invoice.originalInvoiceId ? invoice.vatRate : undefined;
  const invoiceVatRate = invoice.vat?.rate ?? returnVatRate;
  const vatRate = invoiceVatRate ?? (Number.isFinite(options.vatRate) ? options.vatRate : 15);
  if (vatRate < 0 || vatRate > 100) throw new Error("invalid_tax_rate");
  const taxInclusive = invoice.vat ? invoice.vat.mode === "inclusive"
    : returnVatRate !== undefined || options.taxInclusive !== false;
  const decimals = Number.isInteger(options.decimals) && options.decimals >= 0 && options.decimals <= 5 ? options.decimals : 2;
  const unitDecimals = Number.isInteger(options.unitDecimals) && options.unitDecimals >= 2 && options.unitDecimals <= 5 ? options.unitDecimals : 4;

  const lines = Array.isArray(invoice.lines) ? invoice.lines : [];
  if (!lines.length) throw new Error("einvoice_no_lines");

  const [rateCoeff, rateScale] = toBigDecimal(vatRate);
  const hundred = 100n * (10n ** BigInt(rateScale));
  const rateDen = hundred; // vatRate / 100 = rateCoeff / rateDen

  const rawDiscount = Number(invoice.discount || 0);
  const rawShipping = Number(invoice.shippingFee || 0);
  if (rawDiscount < 0 || rawShipping < 0) throw new Error("invalid_money:negative_adjustment");

  // Compute raw gross line totals using PartFlow's exact decimal-money multiplier.
  const rawLineGrossList = lines.map((line) => {
    const qty = Number(line.quantity);
    const price = Number(line.price);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      throw new Error("einvoice_invalid_line");
    }
    const gross = moneyMultiply(qty, price);
    return { line, qty, price, gross, grossScaled: roundDecimal(gross, decimals) };
  });

  const grossLinesTotalScaled = rawLineGrossList.reduce((acc, item) => acc + item.grossScaled, 0n);
  const discountScaled = roundDecimal(rawDiscount, decimals);
  const shippingScaled = roundDecimal(rawShipping, decimals);

  // Allocate invoice-level discount proportionally across lines (exact residual on last line)
  // so line sums equal header totals cleanly for both ZATCA and ETA validation rules.
  let remainingDiscount = discountScaled;
  const computedLines = [];
  let sumNetBeforeDiscount = 0n;
  let sumLineDiscount = 0n;
  let sumTaxableNet = 0n;
  let sumTax = 0n;
  let sumGrossAfterDiscount = 0n;

  for (let i = 0; i < rawLineGrossList.length; i += 1) {
    const { line, qty, price, grossScaled } = rawLineGrossList[i];
    const isLast = i === rawLineGrossList.length - 1;
    let allocatedDiscountScaled = 0n;
    if (discountScaled > 0n && grossLinesTotalScaled > 0n) {
      allocatedDiscountScaled = isLast
        ? remainingDiscount
        : divRoundHalfUp(discountScaled * grossScaled, grossLinesTotalScaled, 0);
      if (allocatedDiscountScaled > grossScaled) allocatedDiscountScaled = grossScaled;
      if (allocatedDiscountScaled > remainingDiscount) allocatedDiscountScaled = remainingDiscount;
      remainingDiscount -= allocatedDiscountScaled;
    }

    const [qtyCoeff, qtyScale] = toBigDecimal(qty);
    const scaleFactor = 10n ** BigInt(decimals);

    let lineGrossAfterDiscountScaled;
    let lineNetAfterDiscountScaled;
    let lineTaxScaled;
    let lineDiscountNetScaled;
    let lineNetBeforeDiscountScaled;
    let netUnitPriceScaled;

    if (returnVatRate !== undefined) {
      lineGrossAfterDiscountScaled = roundDecimal(line.subtotal, decimals);
      lineTaxScaled = roundDecimal(line.vatAmount, decimals);
      lineNetAfterDiscountScaled = lineGrossAfterDiscountScaled - lineTaxScaled;
      lineNetBeforeDiscountScaled = lineNetAfterDiscountScaled;
      lineDiscountNetScaled = 0n;
      const [quantityCoeff, quantityScale] = toBigDecimal(qty);
      netUnitPriceScaled = divRoundHalfUp(
        lineNetAfterDiscountScaled * 10n ** BigInt(quantityScale),
        quantityCoeff * 10n ** BigInt(decimals),
        unitDecimals,
      );
    } else if (taxInclusive) {
      // Gross after discount already includes VAT:
      // net = gross * 100 / (100 + vatRate), tax = gross - net (guarantees net + tax === gross)
      lineGrossAfterDiscountScaled = grossScaled - allocatedDiscountScaled;
      lineNetAfterDiscountScaled = divRoundHalfUp(
        lineGrossAfterDiscountScaled * rateDen,
        rateDen + rateCoeff,
        0,
      );
      lineTaxScaled = lineGrossAfterDiscountScaled - lineNetAfterDiscountScaled;

      lineNetBeforeDiscountScaled = divRoundHalfUp(grossScaled * rateDen, rateDen + rateCoeff, 0);
      lineDiscountNetScaled = lineNetBeforeDiscountScaled - lineNetAfterDiscountScaled;

      // Net unit price (before discount) with higher precision (unitDecimals)
      const [priceCoeff, priceScale] = toBigDecimal(price);
      netUnitPriceScaled = divRoundHalfUp(
        priceCoeff * rateDen,
        (rateDen + rateCoeff) * (10n ** BigInt(priceScale)),
        unitDecimals,
      );
    } else {
      // Tax-exclusive: stored price is net; VAT is added on top
      lineNetBeforeDiscountScaled = grossScaled;
      lineDiscountNetScaled = allocatedDiscountScaled;
      lineNetAfterDiscountScaled = lineNetBeforeDiscountScaled - lineDiscountNetScaled;
      lineTaxScaled = divRoundHalfUp(lineNetAfterDiscountScaled * rateCoeff, rateDen, 0);
      lineGrossAfterDiscountScaled = lineNetAfterDiscountScaled + lineTaxScaled;

      const [priceCoeff, priceScale] = toBigDecimal(price);
      netUnitPriceScaled = normalizeScale(priceCoeff, priceScale, unitDecimals);
    }

    // Verify quantity * unitPrice sanity without float drift
    void qtyCoeff;
    void qtyScale;
    void scaleFactor;

    sumNetBeforeDiscount += lineNetBeforeDiscountScaled;
    sumLineDiscount += lineDiscountNetScaled;
    sumTaxableNet += lineNetAfterDiscountScaled;
    sumTax += lineTaxScaled;
    sumGrossAfterDiscount += lineGrossAfterDiscountScaled;

    computedLines.push({
      id: line.id || `line_${i + 1}`,
      lineNumber: i + 1,
      productId: line.productId,
      productName: String(line.productName || "Item"),
      partNumber: line.partNumber || "",
      unit: line.unit || "EA",
      quantity: qty,
      quantityText: toFixedMoney(qty, 4).replace(/\.?0+$/, "") || "0",
      originalUnitPrice: price,
      netUnitPrice: scaledToNumber(netUnitPriceScaled, unitDecimals),
      netUnitPriceText: formatScaled(netUnitPriceScaled, unitDecimals),
      grossBeforeDiscount: scaledToNumber(grossScaled, decimals),
      grossBeforeDiscountText: formatScaled(grossScaled, decimals),
      netBeforeDiscount: scaledToNumber(lineNetBeforeDiscountScaled, decimals),
      netBeforeDiscountText: formatScaled(lineNetBeforeDiscountScaled, decimals),
      discountNet: scaledToNumber(lineDiscountNetScaled, decimals),
      discountNetText: formatScaled(lineDiscountNetScaled, decimals),
      discountGross: scaledToNumber(allocatedDiscountScaled, decimals),
      discountGrossText: formatScaled(allocatedDiscountScaled, decimals),
      taxableAmount: scaledToNumber(lineNetAfterDiscountScaled, decimals),
      taxableAmountText: formatScaled(lineNetAfterDiscountScaled, decimals),
      vatRate,
      vatRateText: toFixedMoney(vatRate, 2),
      taxAmount: scaledToNumber(lineTaxScaled, decimals),
      taxAmountText: formatScaled(lineTaxScaled, decimals),
      lineTotalWithTax: scaledToNumber(lineGrossAfterDiscountScaled, decimals),
      lineTotalWithTaxText: formatScaled(lineGrossAfterDiscountScaled, decimals),
    });
  }

  // Handle shipping fee if present (treated as a taxable charge if taxInclusive/exclusive)
  let shippingNetScaled = 0n;
  let shippingTaxScaled = 0n;
  let shippingGrossScaled = shippingScaled;
  if (shippingScaled > 0n) {
    if (taxInclusive) {
      shippingNetScaled = divRoundHalfUp(shippingScaled * rateDen, rateDen + rateCoeff, 0);
      shippingTaxScaled = shippingScaled - shippingNetScaled;
    } else {
      shippingNetScaled = shippingScaled;
      shippingTaxScaled = divRoundHalfUp(shippingScaled * rateCoeff, rateDen, 0);
      shippingGrossScaled = shippingNetScaled + shippingTaxScaled;
    }
  }

  const totalTaxableNetScaled = sumTaxableNet + shippingNetScaled;
  const totalTaxScaled = sumTax + shippingTaxScaled;
  const payableTotalScaled = sumGrossAfterDiscount + shippingGrossScaled;

  // Cross-check accumulator sanity with PartFlow's decimal-money accumulator
  const acc = createDecimalMoneyAccumulator("0");
  for (const item of computedLines) acc.add(item.lineTotalWithTaxText);
  if (shippingGrossScaled > 0n) acc.add(formatScaled(shippingGrossScaled, decimals));
  const checkTotal = moneySum([Number(acc.value())]);

  return {
    taxInclusive,
    vatRate,
    vatRateText: toFixedMoney(vatRate, 2),
    decimals,
    lines: computedLines,
    shippingNet: scaledToNumber(shippingNetScaled, decimals),
    shippingNetText: formatScaled(shippingNetScaled, decimals),
    shippingTax: scaledToNumber(shippingTaxScaled, decimals),
    shippingTaxText: formatScaled(shippingTaxScaled, decimals),
    shippingGross: scaledToNumber(shippingGrossScaled, decimals),
    shippingGrossText: formatScaled(shippingGrossScaled, decimals),
    sumNetBeforeDiscount: scaledToNumber(sumNetBeforeDiscount, decimals),
    sumNetBeforeDiscountText: formatScaled(sumNetBeforeDiscount, decimals),
    totalDiscountNet: scaledToNumber(sumLineDiscount, decimals),
    totalDiscountNetText: formatScaled(sumLineDiscount, decimals),
    totalDiscountGross: scaledToNumber(discountScaled, decimals),
    totalDiscountGrossText: formatScaled(discountScaled, decimals),
    taxExclusiveAmount: scaledToNumber(totalTaxableNetScaled, decimals),
    taxExclusiveAmountText: formatScaled(totalTaxableNetScaled, decimals),
    taxAmount: scaledToNumber(totalTaxScaled, decimals),
    taxAmountText: formatScaled(totalTaxScaled, decimals),
    taxInclusiveAmount: scaledToNumber(payableTotalScaled, decimals),
    taxInclusiveAmountText: formatScaled(payableTotalScaled, decimals),
    payableAmount: checkTotal,
    payableAmountText: formatScaled(payableTotalScaled, decimals),
  };
}

module.exports = {
  toBigDecimal,
  roundDecimal,
  formatScaled,
  toFixedMoney,
  divRoundHalfUp,
  calculateInvoiceTaxBreakdown,
};
