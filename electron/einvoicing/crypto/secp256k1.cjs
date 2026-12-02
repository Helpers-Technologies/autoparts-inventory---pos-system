"use strict";

// Pure-JS BigInt secp256k1 ECDSA + RFC 6979 deterministic k + SEC1/SPKI/X.509 helpers.
// Needed because Electron's bundled BoringSSL omits secp256k1 (UNKNOWN_GROUP),
// while ZATCA Phase 2 strictly requires ECDSA on secp256k1 (OID 1.3.132.0.10).
// Uses only Node's built-in `node:crypto` for SHA-256, HMAC-SHA256, and CSPRNG.

const crypto = require("node:crypto");
const asn1 = require("./asn1.cjs");

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const HALF_N = N >> 1n;
const Gx = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const Gy = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

const OID_EC_PUBLIC_KEY = "1.2.840.10045.2.1";
const OID_SECP256K1 = "1.3.132.0.10";
const OID_ECDSA_SHA256 = "1.2.840.10045.4.3.2";

function mod(a, m = P) {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modInv(a, m = P) {
  let lm = 1n;
  let hm = 0n;
  let low = mod(a, m);
  let high = m;
  if (low === 0n) throw new Error("secp256k1_zero_inverse");
  while (low > 1n) {
    const q = high / low;
    const nm = hm - lm * q;
    const nw = high - low * q;
    hm = lm;
    high = low;
    lm = nm;
    low = nw;
  }
  return mod(lm, m);
}

// Jacobian coordinates (X, Y, Z) with affine (X/Z^2, Y/Z^3) for fast constant-formula math.
function pointDouble(p) {
  if (!p) return null;
  const [x1, y1, z1] = p;
  if (y1 === 0n || z1 === 0n) return null;
  const a = mod(x1 * x1);
  const b = mod(y1 * y1);
  const c = mod(b * b);
  const d = mod(2n * (mod((x1 + b) * (x1 + b)) - a - c));
  const e = mod(3n * a);
  const f = mod(e * e);
  const x3 = mod(f - 2n * d);
  const y3 = mod(e * (d - x3) - 8n * c);
  const z3 = mod(2n * y1 * z1);
  return [x3, y3, z3];
}

function pointAdd(p1, p2) {
  if (!p1) return p2;
  if (!p2) return p1;
  const [x1, y1, z1] = p1;
  const [x2, y2, z2] = p2;
  const z1z1 = mod(z1 * z1);
  const z2z2 = mod(z2 * z2);
  const u1 = mod(x1 * z2z2);
  const u2 = mod(x2 * z1z1);
  const s1 = mod(y1 * z2 * z2z2);
  const s2 = mod(y2 * z1 * z1z1);
  const h = mod(u2 - u1);
  const r = mod(s2 - s1);
  if (h === 0n) {
    if (r === 0n) return pointDouble(p1);
    return null;
  }
  const hh = mod(h * h);
  const hhh = mod(h * hh);
  const v = mod(u1 * hh);
  const x3 = mod(r * r - hhh - 2n * v);
  const y3 = mod(r * (v - x3) - s1 * hhh);
  const z3 = mod(h * z1 * z2);
  return [x3, y3, z3];
}

function toAffine(p) {
  if (!p) return null;
  const [x, y, z] = p;
  if (z === 0n) return null;
  const zInv = modInv(z, P);
  const zInv2 = mod(zInv * zInv);
  const zInv3 = mod(zInv2 * zInv);
  return [mod(x * zInv2), mod(y * zInv3)];
}

function scalarMult(k, base = [Gx, Gy]) {
  let scalar = mod(k, N);
  if (scalar === 0n) return null;
  let result = null;
  let addend = [base[0], base[1], 1n];
  while (scalar > 0n) {
    if (scalar & 1n) result = pointAdd(result, addend);
    addend = pointDouble(addend);
    scalar >>= 1n;
  }
  return toAffine(result);
}

function bigIntToBytes32(value) {
  const hex = value.toString(16).padStart(64, "0");
  return Buffer.from(hex, "hex");
}

function bytesToBigInt(buf) {
  return BigInt("0x" + (Buffer.from(buf).toString("hex") || "0"));
}

function isValidPrivateKey(d) {
  return typeof d === "bigint" && d >= 1n && d < N;
}

function isOnCurve(x, y) {
  if (x <= 0n || x >= P || y <= 0n || y >= P) return false;
  return mod(y * y) === mod(x * x * x + 7n);
}

function generatePrivateKeyBytes() {
  for (let i = 0; i < 64; i += 1) {
    const raw = crypto.randomBytes(32);
    const d = bytesToBigInt(raw);
    if (isValidPrivateKey(d)) return raw;
  }
  throw new Error("secp256k1_keygen_failed");
}

function publicKeyFromPrivate(privateKeyBytes) {
  const d = bytesToBigInt(privateKeyBytes);
  if (!isValidPrivateKey(d)) throw new Error("secp256k1_invalid_private_key");
  const pt = scalarMult(d);
  if (!pt) throw new Error("secp256k1_invalid_point");
  return Buffer.concat([Buffer.from([0x04]), bigIntToBytes32(pt[0]), bigIntToBytes32(pt[1])]);
}

function decodeUncompressedPublicKey(pubBytes) {
  const buf = Buffer.from(pubBytes);
  if (buf.length !== 65 || buf[0] !== 0x04) throw new Error("secp256k1_invalid_public_key");
  const x = bytesToBigInt(buf.subarray(1, 33));
  const y = bytesToBigInt(buf.subarray(33, 65));
  if (!isOnCurve(x, y)) throw new Error("secp256k1_point_not_on_curve");
  return [x, y];
}

// RFC 6979 deterministic k generation with HMAC-SHA256
function rfc6979Nonce(privBytes32, hash32) {
  const x = Buffer.from(privBytes32);
  let h1Int = bytesToBigInt(hash32);
  if (h1Int >= N) h1Int -= N;
  const h1 = bigIntToBytes32(h1Int);

  let V = Buffer.alloc(32, 0x01);
  let K = Buffer.alloc(32, 0x00);

  const hmac = (key, ...chunks) => {
    const h = crypto.createHmac("sha256", key);
    for (const chunk of chunks) h.update(chunk);
    return h.digest();
  };

  K = hmac(K, V, Buffer.from([0x00]), x, h1);
  V = hmac(K, V);
  K = hmac(K, V, Buffer.from([0x01]), x, h1);
  V = hmac(K, V);

  for (let i = 0; i < 1000; i += 1) {
    V = hmac(K, V);
    const k = bytesToBigInt(V);
    if (k >= 1n && k < N) return k;
    K = hmac(K, V, Buffer.from([0x00]));
    V = hmac(K, V);
  }
  throw new Error("secp256k1_rfc6979_failed");
}

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest();
}

function signHashDer(hash32, privateKeyBytes) {
  const d = bytesToBigInt(privateKeyBytes);
  if (!isValidPrivateKey(d)) throw new Error("secp256k1_invalid_private_key");
  const z = mod(bytesToBigInt(hash32), N);
  const k = rfc6979Nonce(bigIntToBytes32(d), hash32);
  const pt = scalarMult(k);
  if (!pt) throw new Error("secp256k1_sign_failed");
  const r = mod(pt[0], N);
  if (r === 0n) throw new Error("secp256k1_zero_r");
  let s = mod(modInv(k, N) * (z + r * d), N);
  if (s === 0n) throw new Error("secp256k1_zero_s");
  // Low-S canonical form (BIP-62 / standard ECDSA hygiene)
  if (s > HALF_N) s = N - s;
  return asn1.sequence(asn1.integer(r), asn1.integer(s));
}

function signMessageDer(message, privateKeyBytes) {
  return signHashDer(sha256(message), privateKeyBytes);
}

function decodeDerSignature(derSig) {
  const root = asn1.decode(Buffer.from(derSig));
  if (root.tag !== 0x30 || root.children.length !== 2) throw new Error("secp256k1_invalid_der_sig");
  const [rNode, sNode] = root.children;
  if (rNode.tag !== 0x02 || sNode.tag !== 0x02) throw new Error("secp256k1_invalid_der_sig");
  return [bytesToBigInt(rNode.content), bytesToBigInt(sNode.content)];
}

function verifyHashDer(hash32, derSig, uncompressedPubKey) {
  try {
    const [r, s] = decodeDerSignature(derSig);
    if (r < 1n || r >= N || s < 1n || s >= N) return false;
    const Q = decodeUncompressedPublicKey(uncompressedPubKey);
    const z = mod(bytesToBigInt(hash32), N);
    const w = modInv(s, N);
    const u1 = mod(z * w, N);
    const u2 = mod(r * w, N);
    const p1 = scalarMult(u1, [Gx, Gy]);
    const p2 = scalarMult(u2, Q);
    const sum = toAffine(pointAdd(p1 ? [p1[0], p1[1], 1n] : null, p2 ? [p2[0], p2[1], 1n] : null));
    if (!sum) return false;
    return mod(sum[0], N) === r;
  } catch {
    return false;
  }
}

function verifyMessageDer(message, derSig, uncompressedPubKey) {
  return verifyHashDer(sha256(message), derSig, uncompressedPubKey);
}

// Encode SEC1 ECPrivateKey PEM (RFC 5915) — standard format for ZATCA private keys
function encodePrivateKeyPem(privateKeyBytes) {
  const priv = bigIntToBytes32(bytesToBigInt(privateKeyBytes));
  const pub = publicKeyFromPrivate(priv);
  const der = asn1.sequence(
    asn1.integer(1),
    asn1.octetString(priv),
    asn1.contextExplicit(0, asn1.oid(OID_SECP256K1)),
    asn1.contextExplicit(1, asn1.bitString(pub)),
  );
  return asn1.toPem("EC PRIVATE KEY", der);
}

// Decode either SEC1 ("EC PRIVATE KEY") or PKCS#8 ("PRIVATE KEY") PEM to raw 32-byte scalar
function decodePrivateKeyPem(pem) {
  const der = asn1.fromPem(pem);
  const root = asn1.decode(der);
  if (root.tag !== 0x30) throw new Error("secp256k1_invalid_private_pem");
  // SEC1: SEQUENCE { INTEGER(1), OCTET STRING (32 bytes), ... }
  if (root.children.length >= 2 && root.children[1].tag === 0x04) {
    return bigIntToBytes32(bytesToBigInt(root.children[1].content));
  }
  // PKCS#8: SEQUENCE { INTEGER(0), AlgorithmIdentifier, OCTET STRING (inner SEC1) }
  if (root.children.length >= 3 && root.children[2].tag === 0x04) {
    const inner = asn1.decode(root.children[2].content);
    if (inner.tag === 0x30 && inner.children.length >= 2 && inner.children[1].tag === 0x04) {
      return bigIntToBytes32(bytesToBigInt(inner.children[1].content));
    }
  }
  throw new Error("secp256k1_unsupported_private_pem");
}

function encodeSpkiDer(uncompressedPubKey) {
  return asn1.sequence(
    asn1.sequence(asn1.oid(OID_EC_PUBLIC_KEY), asn1.oid(OID_SECP256K1)),
    asn1.bitString(uncompressedPubKey),
  );
}

function encodePublicKeyPem(uncompressedPubKey) {
  return asn1.toPem("PUBLIC KEY", encodeSpkiDer(uncompressedPubKey));
}

function decodeSpkiDer(spkiDer) {
  const root = asn1.decode(Buffer.from(spkiDer));
  if (root.tag !== 0x30 || root.children.length < 2) throw new Error("secp256k1_invalid_spki");
  const bits = root.children[1];
  if (bits.tag !== 0x03 || bits.content.length < 66) throw new Error("secp256k1_invalid_spki_bits");
  return Buffer.from(bits.content.subarray(1));
}

function generateKeyPair() {
  const privateKeyBytes = generatePrivateKeyBytes();
  const publicKeyBytes = publicKeyFromPrivate(privateKeyBytes);
  return {
    privateKeyBytes,
    publicKeyBytes,
    privateKeyPem: encodePrivateKeyPem(privateKeyBytes),
    publicKeyPem: encodePublicKeyPem(publicKeyBytes),
    spkiDer: encodeSpkiDer(publicKeyBytes),
  };
}

// Parse X.509 DER certificate (used to extract issuer DN, serial number,
// SPKI public key bytes, and certificate signature for ZATCA Phase 2 XAdES & TLV tags 8-9).
const OID_ATTR_NAMES = {
  "2.5.4.3": "CN",
  "2.5.4.6": "C",
  "2.5.4.7": "L",
  "2.5.4.8": "ST",
  "2.5.4.10": "O",
  "2.5.4.11": "OU",
  "0.9.2342.19200300.100.1.25": "DC",
  "2.5.4.5": "SERIALNUMBER",
};

function formatDnRfc2253(nameNode) {
  // RFC 2253 reverses RDN order relative to X.509 SEQUENCE order.
  const rdns = [];
  for (const setNode of nameNode.children) {
    const parts = [];
    for (const atv of setNode.children) {
      if (atv.children.length < 2) continue;
      const attrOid = asn1.decodeOid(atv.children[0].content);
      const key = OID_ATTR_NAMES[attrOid] || attrOid;
      const val = atv.children[1].content.toString("utf8");
      parts.push(`${key}=${val}`);
    }
    if (parts.length) rdns.push(parts.join("+"));
  }
  return rdns.reverse().join(", ");
}

function parseX509Certificate(certPemOrBase64) {
  const trimmed = String(certPemOrBase64 || "").trim();
  let der;
  if (trimmed.includes("-----BEGIN")) {
    der = asn1.fromPem(trimmed);
  } else {
    // ZATCA binarySecurityToken is base64 of either PEM text or raw DER bytes.
    const decoded = Buffer.from(trimmed, "base64");
    const asText = decoded.toString("utf8");
    der = asText.includes("-----BEGIN") ? asn1.fromPem(asText) : decoded;
  }
  const cert = asn1.decode(der);
  if (cert.tag !== 0x30 || cert.children.length < 3) throw new Error("x509_invalid_certificate");
  const tbs = cert.children[0];
  const sigBitString = cert.children[2];
  let cursor = 0;
  // Optional version [0] EXPLICIT
  if (tbs.children[0]?.tag === 0xa0) cursor = 1;
  const serialNode = tbs.children[cursor];
  const issuerNode = tbs.children[cursor + 2];
  const spkiNode = tbs.children[cursor + 5];
  if (!serialNode || !issuerNode || !spkiNode) throw new Error("x509_missing_tbs_fields");

  const serialNumberDecimal = bytesToBigInt(serialNode.content).toString(10);
  const issuerName = formatDnRfc2253(issuerNode);
  const publicKeyDer = Buffer.from(spkiNode.raw);
  const rawPublicKey = decodeSpkiDer(publicKeyDer);
  const signatureBytes = Buffer.from(sigBitString.content.subarray(1));
  const pem = asn1.toPem("CERTIFICATE", der);
  const certBase64 = der.toString("base64");
  // ZATCA XAdES CertDigest is SHA-256 of the base64-encoded certificate body (UTF-8), hex-encoded, then base64-encoded.
  const certHashHex = sha256(Buffer.from(certBase64, "utf8")).toString("hex");
  const certHashBase64 = Buffer.from(certHashHex, "utf8").toString("base64");

  return {
    der,
    pem,
    certBase64,
    certHashHex,
    certHashBase64,
    serialNumberDecimal,
    issuerName,
    publicKeyDer,
    rawPublicKey,
    signatureBytes,
  };
}

// Build a self-signed X.509 v3 certificate (secp256k1) for local tests and sandbox simulation.
function createSelfSignedCertificate({ privateKeyBytes, commonName = "PartFlow-Sandbox", organization = "PartFlow", country = "SA", serialNumber = 1001n }) {
  const pub = publicKeyFromPrivate(privateKeyBytes);
  const rdn = (oidStr, val) => asn1.set(asn1.sequence(asn1.oid(oidStr), asn1.utf8String(val)));
  const dn = asn1.sequence(
    rdn("2.5.4.6", country),
    rdn("2.5.4.10", organization),
    rdn("2.5.4.3", commonName),
  );
  const utcTime = (str) => asn1.tlv(0x17, Buffer.from(str, "ascii"));
  const validity = asn1.sequence(utcTime("250101000000Z"), utcTime("350101000000Z"));
  const sigAlg = asn1.sequence(asn1.oid(OID_ECDSA_SHA256));
  const tbs = asn1.sequence(
    asn1.contextExplicit(0, asn1.integer(2)), // v3
    asn1.integer(serialNumber),
    sigAlg,
    dn,
    validity,
    dn,
    encodeSpkiDer(pub),
  );
  const sig = signMessageDer(tbs, privateKeyBytes);
  const certDer = asn1.sequence(tbs, sigAlg, asn1.bitString(sig));
  return {
    der: certDer,
    pem: asn1.toPem("CERTIFICATE", certDer),
    base64: certDer.toString("base64"),
  };
}

module.exports = {
  OID_EC_PUBLIC_KEY,
  OID_SECP256K1,
  OID_ECDSA_SHA256,
  generateKeyPair,
  generatePrivateKeyBytes,
  publicKeyFromPrivate,
  decodeUncompressedPublicKey,
  signHashDer,
  signMessageDer,
  verifyHashDer,
  verifyMessageDer,
  encodePrivateKeyPem,
  decodePrivateKeyPem,
  encodeSpkiDer,
  encodePublicKeyPem,
  decodeSpkiDer,
  parseX509Certificate,
  createSelfSignedCertificate,
};
