"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Minimal pure-Node ASN.1 DER encoder for self-signed ECDSA P-256 X.509 v3 TLS
// certificates so PartFlow LAN Host works completely offline on Windows/Linux
// without requiring an external openssl binary.

function encodeLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), encodeLength(buf.length), buf]);
}

function derSeq(items) {
  return derTag(0x30, items);
}

function derSet(items) {
  return derTag(0x31, items);
}

function derInt(value) {
  let buf;
  if (Buffer.isBuffer(value)) {
    buf = value;
  } else if (typeof value === "number") {
    if (value === 0) return derTag(0x02, Buffer.from([0]));
    const arr = [];
    let n = value;
    while (n > 0) {
      arr.unshift(n & 0xff);
      n >>= 8;
    }
    buf = Buffer.from(arr);
  } else {
    throw new Error("Unsupported DER integer input");
  }
  // Trim redundant leading zeros while keeping positive sign bit clear
  let start = 0;
  while (start < buf.length - 1 && buf[start] === 0) start++;
  buf = buf.subarray(start);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0x00]), buf]);
  return derTag(0x02, buf);
}

function derOid(oidStr) {
  const parts = oidStr.split(".").map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    const stack = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      stack.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...stack);
  }
  return derTag(0x06, Buffer.from(out));
}

function derBitString(content) {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), content]));
}

function derOctetString(content) {
  return derTag(0x04, content);
}

function derUtf8String(text) {
  return derTag(0x0c, Buffer.from(String(text), "utf8"));
}

function derGeneralizedTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const str =
    String(date.getUTCFullYear()).padStart(4, "0") +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z";
  return derTag(0x18, Buffer.from(str, "ascii"));
}

function derContext(tagNum, content, constructed = true) {
  const tag = (constructed ? 0xa0 : 0x80) | tagNum;
  return derTag(tag, content);
}

function ipv4ToBytes(ip) {
  const parts = String(ip).split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return Buffer.from(parts);
}

function listLocalIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = new Set(["127.0.0.1"]);
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry && entry.family === "IPv4" && entry.address) {
        ips.add(entry.address);
      }
    }
  }
  return [...ips];
}

function buildSanExtension(ips) {
  const names = [derContext(2, Buffer.from("localhost", "ascii"), false)];
  const seen = new Set();
  for (const ip of ips) {
    if (seen.has(ip)) continue;
    const raw = ipv4ToBytes(ip);
    if (!raw) continue;
    seen.add(ip);
    names.push(derContext(7, raw, false));
  }
  // subjectAltName OID = 2.5.29.17
  return derSeq([derOid("2.5.29.17"), derOctetString(derSeq(names))]);
}

function buildBasicConstraintsExtension() {
  // basicConstraints OID = 2.5.29.19, critical = true, cA = false
  return derSeq([
    derOid("2.5.29.19"),
    derTag(0x01, Buffer.from([0xff])),
    derOctetString(derSeq([])),
  ]);
}

function buildExtKeyUsageExtension() {
  // extKeyUsage OID = 2.5.29.37, id-kp-serverAuth = 1.3.6.1.5.5.7.3.1
  return derSeq([
    derOid("2.5.29.37"),
    derOctetString(derSeq([derOid("1.3.6.1.5.5.7.3.1")])),
  ]);
}

function derToPem(derBuffer, label) {
  const b64 = derBuffer.toString("base64");
  const lines = [];
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(b64.slice(i, i + 64));
  }
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

function normalizeFingerprint(raw) {
  return String(raw || "").replace(/[^0-9a-f]/gi, "").toLowerCase();
}

function certFingerprintFromPem(certPem) {
  const x509 = new crypto.X509Certificate(certPem);
  return normalizeFingerprint(x509.fingerprint256);
}

/**
 * Generates a self-signed ECDSA P-256 X.509 v3 certificate valid for 10 years.
 */
function generateSelfSignedLanCert(options = {}) {
  const commonName = String(options.commonName || "PartFlow LAN Host").slice(0, 64);
  const ips = Array.isArray(options.ips) && options.ips.length > 0 ? options.ips : listLocalIpv4Addresses();

  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });

  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" });

  // ecdsa-with-SHA256 OID = 1.2.840.10045.4.3.2
  const sigAlg = derSeq([derOid("1.2.840.10045.4.3.2")]);
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  // Subject / Issuer: CN=<commonName>, O=PartFlow
  const name = derSeq([
    derSet([derSeq([derOid("2.5.4.10"), derUtf8String("PartFlow")])]),
    derSet([derSeq([derOid("2.5.4.3"), derUtf8String(commonName)])]),
  ]);

  const now = new Date();
  const notBefore = new Date(now.getTime() - 5 * 60 * 1000);
  const notAfter = new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000);
  const validity = derSeq([derGeneralizedTime(notBefore), derGeneralizedTime(notAfter)]);

  const extensions = derContext(
    3,
    derSeq([
      buildBasicConstraintsExtension(),
      buildExtKeyUsageExtension(),
      buildSanExtension(ips),
    ]),
  );

  const tbsCertificate = derSeq([
    derContext(0, derInt(2)), // X.509 v3 (value 2)
    derInt(serial),
    sigAlg,
    name,
    validity,
    name,
    spkiDer,
    extensions,
  ]);

  const signature = crypto.sign("sha256", tbsCertificate, privateKey);
  const certDer = derSeq([tbsCertificate, sigAlg, derBitString(signature)]);
  const certPem = derToPem(certDer, "CERTIFICATE");
  const fingerprintSha256 = certFingerprintFromPem(certPem);

  return {
    keyPem,
    certPem,
    fingerprintSha256,
    createdAt: now.toISOString(),
  };
}

/**
 * Loads an existing persisted LAN host TLS certificate or generates & saves one.
 */
function loadOrCreateLanHostCert(certPath, options = {}) {
  const safeStorage = options.safeStorage || null;
  if (safeStorage && !safeStorage.isEncryptionAvailable()) throw new Error("lan_cert_safe_storage_unavailable");
  try {
    if (fs.existsSync(certPath)) {
      const stored = JSON.parse(fs.readFileSync(certPath, "utf8"));
      if (stored && typeof stored.certPem === "string" && typeof stored.keyData === "string") {
        let keyPem = stored.keyData;
        if (stored.encrypted) {
          if (!safeStorage?.isEncryptionAvailable()) {
            throw new Error("lan_cert_safe_storage_unavailable");
          }
          keyPem = safeStorage.decryptString(Buffer.from(stored.keyData, "base64"));
        }
        const fingerprintSha256 = certFingerprintFromPem(stored.certPem);
        return { keyPem, certPem: stored.certPem, fingerprintSha256, createdAt: stored.createdAt || null };
      }
    }
  } catch {
    // Regenerate if unreadable or corrupted
  }

  const generated = generateSelfSignedLanCert(options);
  const encrypted = Boolean(safeStorage?.isEncryptionAvailable());
  const payload = {
    version: 1,
    encrypted,
    certPem: generated.certPem,
    keyData: encrypted
      ? safeStorage.encryptString(generated.keyPem).toString("base64")
      : generated.keyPem,
    fingerprintSha256: generated.fingerprintSha256,
    createdAt: generated.createdAt,
  };
  fs.mkdirSync(path.dirname(certPath), { recursive: true });
  const tmp = `${certPath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, certPath);
  return generated;
}

module.exports = {
  generateSelfSignedLanCert,
  loadOrCreateLanHostCert,
  certFingerprintFromPem,
  normalizeFingerprint,
  listLocalIpv4Addresses,
};
