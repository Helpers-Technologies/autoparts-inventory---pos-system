"use strict";

// Minimal DER encoder/decoder used by the ZATCA CSR builder, SEC1/SPKI key
// encoding and X.509 certificate inspection. Pure JS: Electron's BoringSSL
// does not understand secp256k1 keys, so we cannot lean on node:crypto here.

function encodeLength(length) {
  if (length < 0x80) return Buffer.from([length]);
  const bytes = [];
  let value = length;
  while (value > 0) { bytes.unshift(value & 0xff); value >>= 8; }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv(tag, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return Buffer.concat([Buffer.from([tag]), encodeLength(body.length), body]);
}

const sequence = (...items) => tlv(0x30, Buffer.concat(items));
const set = (...items) => tlv(0x31, Buffer.concat(items));
const octetString = (bytes) => tlv(0x04, bytes);
const nullValue = () => Buffer.from([0x05, 0x00]);
const utf8String = (text) => tlv(0x0c, Buffer.from(String(text), "utf8"));
const printableString = (text) => tlv(0x13, Buffer.from(String(text), "ascii"));
const ia5String = (text) => tlv(0x16, Buffer.from(String(text), "ascii"));
const bitString = (bytes, unused = 0) => tlv(0x03, Buffer.concat([Buffer.from([unused]), bytes]));
const contextExplicit = (number, content) => tlv(0xa0 | number, content);
const contextImplicitConstructed = (number, content) => tlv(0xa0 | number, content);

function integer(value) {
  let big = typeof value === "bigint" ? value : BigInt(value);
  if (big < 0n) throw new Error("asn1_negative_integer_unsupported");
  let hex = big.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  let bytes = Buffer.from(hex, "hex");
  if (bytes[0] & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
  return tlv(0x02, bytes);
}

function oid(dotted) {
  const parts = String(dotted).split(".").map((part) => BigInt(part));
  if (parts.length < 2) throw new Error("asn1_invalid_oid");
  const bytes = [Number(parts[0] * 40n + parts[1])];
  for (const part of parts.slice(2)) {
    const chunk = [];
    let value = part;
    chunk.unshift(Number(value & 0x7fn));
    value >>= 7n;
    while (value > 0n) { chunk.unshift(Number((value & 0x7fn) | 0x80n)); value >>= 7n; }
    bytes.push(...chunk);
  }
  return tlv(0x06, Buffer.from(bytes));
}

function decodeOid(bytes) {
  const first = bytes[0];
  const parts = [Math.floor(first / 40), first % 40];
  let value = 0n;
  for (const byte of bytes.subarray(1)) {
    value = (value << 7n) | BigInt(byte & 0x7f);
    if (!(byte & 0x80)) { parts.push(value.toString()); value = 0n; }
  }
  return parts.join(".");
}

/** Parse one DER element at `offset`. Returns a node with raw/content slices. */
function decode(buffer, offset = 0) {
  if (offset + 2 > buffer.length) throw new Error("asn1_truncated");
  const tag = buffer[offset];
  let length = buffer[offset + 1];
  let headerLength = 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4) throw new Error("asn1_unsupported_length");
    length = 0;
    for (let index = 0; index < count; index += 1) length = (length * 256) + buffer[offset + 2 + index];
    headerLength += count;
  }
  const start = offset + headerLength;
  const end = start + length;
  if (end > buffer.length) throw new Error("asn1_truncated");
  const node = {
    tag,
    constructed: Boolean(tag & 0x20),
    raw: buffer.subarray(offset, end),
    content: buffer.subarray(start, end),
    end,
    children: [],
  };
  if (node.constructed) {
    let cursor = start;
    while (cursor < end) {
      const child = decode(buffer, cursor);
      node.children.push(child);
      cursor = child.end;
    }
  }
  return node;
}

function toPem(label, der) {
  const body = Buffer.from(der).toString("base64").match(/.{1,64}/g).join("\n");
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
}

function fromPem(text) {
  const clean = String(text).replace(/-----(BEGIN|END)[^-]+-----/g, "").replace(/\s+/g, "");
  return Buffer.from(clean, "base64");
}

module.exports = {
  tlv, sequence, set, integer, oid, octetString, nullValue, utf8String, printableString, ia5String,
  bitString, contextExplicit, contextImplicitConstructed, decode, decodeOid, toPem, fromPem,
};
