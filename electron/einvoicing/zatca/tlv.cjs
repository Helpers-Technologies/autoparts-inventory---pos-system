"use strict";

// ZATCA QR Code TLV (Tag-Length-Value) encoder & decoder.
// Phase 1: Tags 1-5 (Seller Name, VAT Number, Timestamp, Invoice Total, VAT Total)
// Phase 2: Tags 1-9 (+ XML Invoice Hash, ECDSA Signature, ECDSA Public Key DER, Certificate Signature)

function encodeTag(tag, value) {
  if (!Number.isInteger(tag) || tag < 1 || tag > 255) {
    throw new Error(`zatca_tlv_invalid_tag:${tag}`);
  }
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(String(value ?? ""), "utf8");
  if (bytes.length > 255) {
    throw new Error(`zatca_tlv_value_too_long:tag_${tag}:${bytes.length}`);
  }
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

/**
 * Encode ZATCA Phase 1 (5 tags) or Phase 2 (8 or 9 tags) TLV QR payload as Base64.
 */
function encodeZatcaTlvBase64({
  sellerName,
  vatNumber,
  timestamp,
  invoiceTotal,
  vatTotal,
  invoiceHash,
  ecdsaSignature,
  publicKeyDer,
  certificateSignature,
}) {
  if (!sellerName || !vatNumber || !timestamp) {
    throw new Error("zatca_tlv_missing_required_fields");
  }
  const parts = [
    encodeTag(1, String(sellerName)),
    encodeTag(2, String(vatNumber)),
    encodeTag(3, String(timestamp)),
    encodeTag(4, String(invoiceTotal)),
    encodeTag(5, String(vatTotal)),
  ];

  if (invoiceHash !== undefined && invoiceHash !== null && invoiceHash !== "") {
    parts.push(encodeTag(6, Buffer.isBuffer(invoiceHash) ? invoiceHash : String(invoiceHash)));
  }
  if (ecdsaSignature !== undefined && ecdsaSignature !== null && ecdsaSignature !== "") {
    parts.push(encodeTag(7, Buffer.isBuffer(ecdsaSignature) ? ecdsaSignature : String(ecdsaSignature)));
  }
  if (publicKeyDer !== undefined && publicKeyDer !== null && publicKeyDer.length) {
    const pubBuf = Buffer.isBuffer(publicKeyDer)
      ? publicKeyDer
      : Buffer.from(String(publicKeyDer), "base64");
    parts.push(encodeTag(8, pubBuf));
  }
  if (certificateSignature !== undefined && certificateSignature !== null && certificateSignature.length) {
    const sigBuf = Buffer.isBuffer(certificateSignature)
      ? certificateSignature
      : Buffer.from(String(certificateSignature), "base64");
    parts.push(encodeTag(9, sigBuf));
  }

  return Buffer.concat(parts).toString("base64");
}

/**
 * Decode a Base64 ZATCA TLV QR payload back into structured fields + raw tag map.
 */
function decodeZatcaTlvBase64(base64) {
  const buf = Buffer.from(String(base64 || "").trim(), "base64");
  if (!buf.length) throw new Error("zatca_tlv_empty");

  const tags = {};
  let offset = 0;
  while (offset < buf.length) {
    if (offset + 2 > buf.length) throw new Error("zatca_tlv_truncated_header");
    const tag = buf[offset];
    const len = buf[offset + 1];
    offset += 2;
    if (offset + len > buf.length) throw new Error(`zatca_tlv_truncated_value:tag_${tag}`);
    const val = buf.subarray(offset, offset + len);
    tags[tag] = Buffer.from(val);
    offset += len;
  }

  return {
    phase: tags[6] || tags[7] || tags[8] ? 2 : 1,
    sellerName: tags[1]?.toString("utf8") || "",
    vatNumber: tags[2]?.toString("utf8") || "",
    timestamp: tags[3]?.toString("utf8") || "",
    invoiceTotal: tags[4]?.toString("utf8") || "",
    vatTotal: tags[5]?.toString("utf8") || "",
    invoiceHash: tags[6]?.toString("utf8") || undefined,
    ecdsaSignature: tags[7]?.toString("utf8") || undefined,
    publicKeyDer: tags[8] || undefined,
    publicKeyBase64: tags[8]?.toString("base64") || undefined,
    certificateSignature: tags[9] || undefined,
    certificateSignatureBase64: tags[9]?.toString("base64") || undefined,
    tags,
  };
}

module.exports = {
  encodeTag,
  encodeZatcaTlvBase64,
  decodeZatcaTlvBase64,
};
