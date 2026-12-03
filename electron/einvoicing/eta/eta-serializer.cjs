"use strict";

// Official Egypt ETA (Tax Authority) canonical document serialization algorithm.
// Used both to produce the exact UTF-8 string signed via CAdES-BES for e-Invoice v1.0
// and to compute the deterministic SHA-256 UUID of e-Receipt documents.

const crypto = require("node:crypto");

function serializeEtaValue(value, arrayParentKey = null) {
  if (value === null || value === undefined) return '""';
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return `"${String(value)}"`;
  }
  if (Array.isArray(value)) {
    let out = "";
    for (const item of value) {
      if (arrayParentKey) {
        out += `"${String(arrayParentKey).toUpperCase()}"`;
      }
      out += serializeEtaValue(item, null);
    }
    return out;
  }
  if (typeof value === "object") {
    let out = "";
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) continue;
      if (Array.isArray(val)) {
        out += `"${key.toUpperCase()}"`;
        out += serializeEtaValue(val, key);
      } else {
        out += `"${key.toUpperCase()}"`;
        out += serializeEtaValue(val, null);
      }
    }
    return out;
  }
  return `"${String(value)}"`;
}

function serializeEtaInvoiceForSigning(document) {
  const clone = { ...document };
  delete clone.signatures;
  return serializeEtaValue(clone);
}

function computeEtaReceiptUuid(receipt) {
  const clone = JSON.parse(JSON.stringify(receipt));
  if (clone.header) {
    clone.header.uuid = "";
  }
  const canonical = serializeEtaValue(clone);
  return crypto.createHash("sha256").update(Buffer.from(canonical, "utf8")).digest("hex");
}

module.exports = {
  serializeEtaValue,
  serializeEtaInvoiceForSigning,
  computeEtaReceiptUuid,
};
