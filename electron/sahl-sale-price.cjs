"use strict";

function assertSahlPriceTier(line, product) {
  const tier = line.sahlPriceTier;
  if (tier === undefined) return;
  if ((tier !== "sahlPrice3" && tier !== "sahlPrice4") ||
      line.priceType !== "wholesale" || line.isRetailUnit ||
      !Number.isFinite(product?.[tier]) || product[tier] < 0) {
    throw new Error("invalid_sahl_price_tier");
  }
}

module.exports = { assertSahlPriceTier };
