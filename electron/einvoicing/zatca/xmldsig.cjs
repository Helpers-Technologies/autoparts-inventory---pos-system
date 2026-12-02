"use strict";

// ZATCA Phase 2 XMLDSig / XAdES-EPES enveloped signature + Phase 2 TLV QR injection.
// Uses pure-JS secp256k1 (ECDSA-SHA256) + node:crypto SHA-256 + saxes validation.

const crypto = require("node:crypto");
const secp256k1 = require("../crypto/secp256k1.cjs");
const { encodeZatcaTlvBase64 } = require("./tlv.cjs");
const { escapeXml, stripZatcaExcludedNodes, canonicalizeXml, validateXmlWithSaxes } = require("./xml-canonical.cjs");

function sha256Buffer(textOrBuf) {
  return crypto.createHash("sha256").update(textOrBuf).digest();
}

function computeZatcaInvoiceHash(ublXml) {
  const canonical = stripZatcaExcludedNodes(ublXml);
  const digest = sha256Buffer(Buffer.from(canonical, "utf8"));
  return {
    canonicalXml: canonical,
    hashBuffer: digest,
    hashHex: digest.toString("hex"),
    hashBase64: digest.toString("base64"),
  };
}

function buildSignedPropertiesXml({ signingTime, certHashBase64, issuerName, serialNumberDecimal }) {
  return `<xades:SignedProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Id="xadesSignedProperties">
                                    <xades:SignedSignatureProperties>
                                        <xades:SigningTime>${escapeXml(signingTime)}</xades:SigningTime>
                                        <xades:SigningCertificate>
                                            <xades:Cert>
                                                <xades:CertDigest>
                                                    <ds:DigestMethod xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod>
                                                    <ds:DigestValue xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${escapeXml(certHashBase64)}</ds:DigestValue>
                                                </xades:CertDigest>
                                                <xades:IssuerSerial>
                                                    <ds:X509IssuerName xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${escapeXml(issuerName)}</ds:X509IssuerName>
                                                    <ds:X509SerialNumber xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${escapeXml(serialNumberDecimal)}</ds:X509SerialNumber>
                                                </xades:IssuerSerial>
                                            </xades:Cert>
                                        </xades:SigningCertificate>
                                    </xades:SignedSignatureProperties>
                                </xades:SignedProperties>`;
}

function buildUblExtensionsXml({
  invoiceHashBase64,
  signedPropsHashBase64,
  signatureBase64,
  certBase64,
  signedPropertiesXml,
}) {
  return `    <ext:UBLExtensions>
        <ext:UBLExtension>
            <ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>
            <ext:ExtensionContent>
                <sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2">
                    <sac:SignatureInformation>
                        <cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>
                        <sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>
                        <ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="signature">
                            <ds:SignedInfo>
                                <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"></ds:CanonicalizationMethod>
                                <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"></ds:SignatureMethod>
                                <ds:Reference Id="invoiceSignedData" URI="">
                                    <ds:Transforms>
                                        <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                            <ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath>
                                        </ds:Transform>
                                        <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                            <ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath>
                                        </ds:Transform>
                                        <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                            <ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath>
                                        </ds:Transform>
                                        <ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></ds:Transform>
                                    </ds:Transforms>
                                    <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod>
                                    <ds:DigestValue>${escapeXml(invoiceHashBase64)}</ds:DigestValue>
                                </ds:Reference>
                                <ds:Reference Type="http://www.signedproperties.org/xmldsig#xades" URI="#xadesSignedProperties">
                                    <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod>
                                    <ds:DigestValue>${escapeXml(signedPropsHashBase64)}</ds:DigestValue>
                                </ds:Reference>
                            </ds:SignedInfo>
                            <ds:SignatureValue>${escapeXml(signatureBase64)}</ds:SignatureValue>
                            <ds:KeyInfo>
                                <ds:X509Data>
                                    <ds:X509Certificate>${escapeXml(certBase64)}</ds:X509Certificate>
                                </ds:X509Data>
                            </ds:KeyInfo>
                            <ds:Object>
                                <xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="signature">
                                ${signedPropertiesXml}
                                </xades:QualifyingProperties>
                            </ds:Object>
                        </ds:Signature>
                    </sac:SignatureInformation>
                </sig:UBLDocumentSignatures>
            </ext:ExtensionContent>
        </ext:UBLExtension>
    </ext:UBLExtensions>`;
}

function buildQrReferenceXml(qrBase64) {
  return `    <cac:AdditionalDocumentReference>
        <cbc:ID>QR</cbc:ID>
        <cac:Attachment>
            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${escapeXml(qrBase64)}</cbc:EmbeddedDocumentBinaryObject>
        </cac:Attachment>
    </cac:AdditionalDocumentReference>`;
}

function buildUblSignatureRefXml() {
  return `    <cac:Signature>
        <cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>
        <cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod>
    </cac:Signature>`;
}

/**
 * Sign a ZATCA UBL 2.1 XML document with ECDSA secp256k1 + XAdES and inject
 * the Phase 2 TLV QR code (Tags 1-9).
 */
function signZatcaUblXml({
  ublXml,
  privateKeyPem,
  certificatePemOrBase64,
  sellerName,
  vatNumber,
  qrTimestamp,
  invoiceTotal,
  vatTotal,
  docSubtype = "simplified",
  signingTime = new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
}) {
  const { hashBuffer, hashBase64, hashHex } = computeZatcaInvoiceHash(ublXml);
  const privateKeyBytes = secp256k1.decodePrivateKeyPem(privateKeyPem);
  const cert = secp256k1.parseX509Certificate(certificatePemOrBase64);

  // ZATCA signs the SHA-256 invoice hash with ECDSA secp256k1
  const signatureDer = secp256k1.signHashDer(hashBuffer, privateKeyBytes);
  const signatureBase64 = signatureDer.toString("base64");

  const signedPropertiesXml = buildSignedPropertiesXml({
    signingTime,
    certHashBase64: cert.certHashBase64,
    issuerName: cert.issuerName,
    serialNumberDecimal: cert.serialNumberDecimal,
  });

  // ZATCA SignedProperties digest = Base64(hex(SHA-256(canonicalSignedProperties)))
  const signedPropsHex = sha256Buffer(Buffer.from(canonicalizeXml(signedPropertiesXml), "utf8")).toString("hex");
  const signedPropsHashBase64 = Buffer.from(signedPropsHex, "utf8").toString("base64");

  const qrBase64 = encodeZatcaTlvBase64({
    sellerName,
    vatNumber,
    timestamp: qrTimestamp,
    invoiceTotal,
    vatTotal,
    invoiceHash: hashBase64,
    ecdsaSignature: signatureBase64,
    publicKeyDer: cert.publicKeyDer,
    certificateSignature: docSubtype === "simplified" ? cert.signatureBytes : undefined,
  });

  const ublExtensionsXml = buildUblExtensionsXml({
    invoiceHashBase64: hashBase64,
    signedPropsHashBase64,
    signatureBase64,
    certBase64: cert.certBase64,
    signedPropertiesXml,
  });

  // Inject UBLExtensions right after <Invoice ...>\n, and QR + Signature right before <cac:AccountingSupplierParty>
  let signedXml = ublXml.replace(
    /(<Invoice\b[^>]*>\r?\n)/,
    `$1${ublExtensionsXml}\n`,
  );
  signedXml = signedXml.replace(
    /(\r?\n[ \t]*<cac:AccountingSupplierParty>)/,
    `\n${buildQrReferenceXml(qrBase64)}\n${buildUblSignatureRefXml()}$1`,
  );

  validateXmlWithSaxes(signedXml);

  return {
    signedXml,
    invoiceHash: hashBase64,
    invoiceHashHex: hashHex,
    signatureBase64,
    qrBase64,
    signingTime,
  };
}

/**
 * Cryptographically verify a signed ZATCA UBL XML document:
 * recomputes the invoice hash, checks the embedded DigestValue, extracts the
 * embedded X.509 certificate, and verifies the ECDSA secp256k1 signature.
 */
function verifySignedZatcaXml(signedXml) {
  validateXmlWithSaxes(signedXml);
  const { hashBuffer, hashBase64 } = computeZatcaInvoiceHash(signedXml);
  const digestMatch = signedXml.match(/<ds:Reference Id="invoiceSignedData"[\s\S]*?<ds:DigestValue>([^<]+)<\/ds:DigestValue>/);
  const sigMatch = signedXml.match(/<ds:SignatureValue>([^<]+)<\/ds:SignatureValue>/);
  const certMatch = signedXml.match(/<ds:X509Certificate>([^<]+)<\/ds:X509Certificate>/);
  if (!digestMatch || !sigMatch || !certMatch) {
    return { valid: false, reason: "missing_signature_elements" };
  }
  const embeddedHash = digestMatch[1].trim();
  if (embeddedHash !== hashBase64) {
    return { valid: false, reason: "invoice_hash_mismatch", expected: hashBase64, actual: embeddedHash };
  }
  const cert = secp256k1.parseX509Certificate(certMatch[1].trim());
  const sigDer = Buffer.from(sigMatch[1].trim(), "base64");
  const sigValid = secp256k1.verifyHashDer(hashBuffer, sigDer, cert.rawPublicKey);
  return {
    valid: sigValid,
    invoiceHash: hashBase64,
    issuerName: cert.issuerName,
    serialNumber: cert.serialNumberDecimal,
  };
}

module.exports = {
  computeZatcaInvoiceHash,
  signZatcaUblXml,
  verifySignedZatcaXml,
};
