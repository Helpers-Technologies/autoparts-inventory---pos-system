import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const tlv = require("../../../../electron/einvoicing/zatca/tlv.cjs");
const secp256k1 = require("../../../../electron/einvoicing/crypto/secp256k1.cjs");
const csr = require("../../../../electron/einvoicing/zatca/csr.cjs");

describe("ZATCA TLV QR encoding/decoding (Phase 1 & Phase 2)", () => {
  it("encodes and decodes Phase 1 TLV (5 tags) with Arabic UTF-8 seller name", () => {
    const encoded = tlv.encodeZatcaTlvBase64({
      sellerName: "شركة النور لقطع غيار السيارات",
      vatNumber: "300000000000003",
      timestamp: "2026-12-02T10:30:00Z",
      invoiceTotal: "1150.00",
      vatTotal: "150.00",
    });

    const decoded = tlv.decodeZatcaTlvBase64(encoded);
    expect(decoded.phase).toBe(1);
    expect(decoded.sellerName).toBe("شركة النور لقطع غيار السيارات");
    expect(decoded.vatNumber).toBe("300000000000003");
    expect(decoded.timestamp).toBe("2026-12-02T10:30:00Z");
    expect(decoded.invoiceTotal).toBe("1150.00");
    expect(decoded.vatTotal).toBe("150.00");
    expect(decoded.invoiceHash).toBeUndefined();
  });

  it("encodes and decodes Phase 2 TLV (9 tags) including binary SPKI public key and certificate signature", () => {
    const kp = secp256k1.generateKeyPair();
    const cert = secp256k1.createSelfSignedCertificate({
      privateKeyBytes: kp.privateKeyBytes,
      commonName: "PartFlow-Test",
      organization: "PartFlow Auto Parts",
    });
    const parsedCert = secp256k1.parseX509Certificate(cert.pem);
    const sig = secp256k1.signMessageDer(Buffer.from("invoice-hash-payload"), kp.privateKeyBytes);

    const encoded = tlv.encodeZatcaTlvBase64({
      sellerName: "PartFlow Auto Parts",
      vatNumber: "310122393500003",
      timestamp: "2026-12-02T11:00:00Z",
      invoiceTotal: "575.00",
      vatTotal: "75.00",
      invoiceHash: "abc123hashBase64==",
      ecdsaSignature: sig.toString("base64"),
      publicKeyDer: parsedCert.publicKeyDer,
      certificateSignature: parsedCert.signatureBytes,
    });

    const decoded = tlv.decodeZatcaTlvBase64(encoded);
    expect(decoded.phase).toBe(2);
    expect(decoded.invoiceHash).toBe("abc123hashBase64==");
    expect(decoded.ecdsaSignature).toBe(sig.toString("base64"));
    expect(Buffer.compare(decoded.publicKeyDer, parsedCert.publicKeyDer)).toBe(0);
    expect(Buffer.compare(decoded.certificateSignature, parsedCert.signatureBytes)).toBe(0);
  });
});

describe("Pure-JS secp256k1 ECDSA and ZATCA PKCS#10 CSR", () => {
  it("generates secp256k1 keypair, round-trips SEC1 PEM, and verifies deterministic RFC 6979 signatures", () => {
    const kp = secp256k1.generateKeyPair();
    const recoveredPriv = secp256k1.decodePrivateKeyPem(kp.privateKeyPem);
    expect(Buffer.compare(recoveredPriv, kp.privateKeyBytes)).toBe(0);

    const msg = Buffer.from("ZATCA Phase 2 UBL Canonical Payload");
    const sig1 = secp256k1.signMessageDer(msg, kp.privateKeyBytes);
    const sig2 = secp256k1.signMessageDer(msg, kp.privateKeyBytes);
    expect(Buffer.compare(sig1, sig2)).toBe(0);
    expect(secp256k1.verifyMessageDer(msg, sig1, kp.publicKeyBytes)).toBe(true);
    expect(secp256k1.verifyMessageDer(Buffer.from("tampered"), sig1, kp.publicKeyBytes)).toBe(false);
  });

  it("builds a cryptographically valid ZATCA CSR with environment-specific certificate template", () => {
    const sandboxCsr = csr.generateZatcaCsr({
      environment: "sandbox",
      commonName: "PartFlow-Main-Sandbox",
      organizationName: "PartFlow Auto Parts LLC",
      organizationUnitName: "Riyadh Main",
      country: "SA",
      egsSerialNumber: "1-PartFlow|2-EGS01|3-550e8400-e29b-41d4-a716-446655440000",
      vatNumber: "300000000000003",
      invoiceType: "1100",
      registeredAddress: "Riyadh",
      businessCategory: "Auto Parts",
    });

    expect(sandboxCsr.templateName).toBe("TSTZATCA-Code-Signing");
    expect(sandboxCsr.csrPem).toContain("-----BEGIN CERTIFICATE REQUEST-----");
    expect(sandboxCsr.csrDer.toString("ascii")).toContain("TSTZATCA-Code-Signing");

    const verified = csr.verifyZatcaCsr(sandboxCsr.csrPem);
    expect(verified.valid).toBe(true);
    expect(verified.sigAlgOid).toBe(secp256k1.OID_ECDSA_SHA256);

    const prodCsr = csr.generateZatcaCsr({
      environment: "production",
      commonName: "PartFlow-Prod",
      organizationName: "PartFlow Auto Parts LLC",
      egsSerialNumber: "1-PartFlow|2-EGS01|3-prod",
      vatNumber: "300000000000003",
    });
    expect(prodCsr.templateName).toBe("ZATCA-Code-Signing");
    expect(csr.verifyZatcaCsr(prodCsr.csrPem).valid).toBe(true);
  });
});
