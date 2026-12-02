"use strict";

// PKCS#10 Certificate Signing Request (CSR) builder for ZATCA Phase 2.
// Uses our pure-JS ASN.1 & secp256k1 implementation so it works identically
// in Electron (BoringSSL) and Node.js without any native addon.

const asn1 = require("../crypto/asn1.cjs");
const secp256k1 = require("../crypto/secp256k1.cjs");

const OID_EXTENSION_REQUEST = "1.2.840.113549.1.9.14";
const OID_CERT_TEMPLATE_NAME = "1.3.6.1.4.1.311.20.2";
const OID_SUBJECT_ALT_NAME = "2.5.29.17";

const TEMPLATE_BY_ENV = {
  sandbox: "TSTZATCA-Code-Signing",
  simulation: "PREZATCA-Code-Signing",
  production: "ZATCA-Code-Signing",
};

function rdn(oidStr, value, usePrintable = false) {
  const encodedVal = usePrintable ? asn1.printableString(value) : asn1.utf8String(value);
  return asn1.set(asn1.sequence(asn1.oid(oidStr), encodedVal));
}

function buildExtension(extOid, valueDer) {
  return asn1.sequence(asn1.oid(extOid), asn1.octetString(valueDer));
}

/**
 * Generate a new secp256k1 keypair and ZATCA-compliant PKCS#10 CSR.
 */
function generateZatcaCsr({
  environment = "sandbox",
  commonName,
  organizationName,
  organizationUnitName = "Main Branch",
  country = "SA",
  egsSerialNumber,
  vatNumber,
  invoiceType = "1100",
  registeredAddress,
  businessCategory = "Auto Parts",
  keyPair,
}) {
  if (!commonName || !organizationName || !vatNumber || !egsSerialNumber) {
    throw new Error("zatca_csr_missing_required_fields");
  }
  if (!/^3\d{13}3$/.test(String(vatNumber).trim())) {
    throw new Error("zatca_invalid_vat_number_15_digits");
  }

  const kp = keyPair || secp256k1.generateKeyPair();
  const templateName = TEMPLATE_BY_ENV[environment] || TEMPLATE_BY_ENV.sandbox;

  // Subject Name: C, OU, O, CN
  const subject = asn1.sequence(
    rdn("2.5.4.6", String(country).toUpperCase().slice(0, 2), true),
    rdn("2.5.4.11", String(organizationUnitName).trim()),
    rdn("2.5.4.10", String(organizationName).trim()),
    rdn("2.5.4.3", String(commonName).trim()),
  );

  // Extension 1: Certificate Template Name (1.3.6.1.4.1.311.20.2)
  const certTemplateExt = buildExtension(
    OID_CERT_TEMPLATE_NAME,
    asn1.printableString(templateName),
  );

  // Extension 2: Subject Alternative Name (2.5.29.17) -> directoryName [4] EXPLICIT Name
  const dirName = asn1.sequence(
    rdn("2.5.4.4", String(egsSerialNumber).trim()), // SN
    rdn("0.9.2342.19200300.100.1.1", String(vatNumber).trim()), // UID
    rdn("2.5.4.12", String(invoiceType).trim()), // title (1100 / 1000 / 0100)
    rdn("2.5.4.26", String(registeredAddress || "Riyadh").trim()), // registeredAddress
    rdn("2.5.4.15", String(businessCategory).trim()), // businessCategory
  );
  const generalNames = asn1.sequence(asn1.contextExplicit(4, dirName));
  const sanExt = buildExtension(OID_SUBJECT_ALT_NAME, generalNames);

  const extensionsSeq = asn1.sequence(certTemplateExt, sanExt);
  const extReqAttr = asn1.sequence(
    asn1.oid(OID_EXTENSION_REQUEST),
    asn1.set(extensionsSeq),
  );
  // Attributes [0] IMPLICIT SET OF Attribute -> tag 0xa0
  const attributes = asn1.contextImplicitConstructed(0, extReqAttr);

  const certificationRequestInfo = asn1.sequence(
    asn1.integer(0), // version v1(0)
    subject,
    kp.spkiDer,
    attributes,
  );

  const sigAlg = asn1.sequence(asn1.oid(secp256k1.OID_ECDSA_SHA256));
  const signature = secp256k1.signMessageDer(certificationRequestInfo, kp.privateKeyBytes);
  const csrDer = asn1.sequence(certificationRequestInfo, sigAlg, asn1.bitString(signature));
  const csrPem = asn1.toPem("CERTIFICATE REQUEST", csrDer);
  // ZATCA Compliance API expects Base64 of the PEM text (or DER; official SDK sends base64(csrPem)).
  const csrBase64 = Buffer.from(csrPem, "utf8").toString("base64");

  return {
    csrDer,
    csrPem,
    csrBase64,
    privateKeyPem: kp.privateKeyPem,
    publicKeyPem: kp.publicKeyPem,
    templateName,
  };
}

/**
 * Decode and cryptographically verify a PKCS#10 CSR's self-signature.
 */
function verifyZatcaCsr(csrPem) {
  const der = asn1.fromPem(csrPem);
  const root = asn1.decode(der);
  if (root.tag !== 0x30 || root.children.length !== 3) {
    return { valid: false, reason: "invalid_csr_structure" };
  }
  const [criNode, sigAlgNode, sigBitsNode] = root.children;
  if (criNode.children.length < 3) return { valid: false, reason: "missing_cri_fields" };
  const spkiNode = criNode.children[2];
  const rawPubKey = secp256k1.decodeSpkiDer(spkiNode.raw);
  const sigAlgOid = sigAlgNode.children[0] ? asn1.decodeOid(sigAlgNode.children[0].content) : "";
  if (sigAlgOid !== secp256k1.OID_ECDSA_SHA256) {
    return { valid: false, reason: `unexpected_sig_alg:${sigAlgOid}` };
  }
  const sigBytes = sigBitsNode.content.subarray(1);
  const ok = secp256k1.verifyMessageDer(criNode.raw, sigBytes, rawPubKey);
  return {
    valid: ok,
    sigAlgOid,
    publicKeyHex: rawPubKey.toString("hex"),
  };
}

module.exports = {
  TEMPLATE_BY_ENV,
  generateZatcaCsr,
  verifyZatcaCsr,
};
