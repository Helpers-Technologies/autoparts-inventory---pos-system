import { createRequire } from "node:module";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const taxMath = require("../../../../electron/einvoicing/tax-math.cjs");
const secp256k1 = require("../../../../electron/einvoicing/crypto/secp256k1.cjs");
const ubl = require("../../../../electron/einvoicing/zatca/ubl-builder.cjs");
const xmldsig = require("../../../../electron/einvoicing/zatca/xmldsig.cjs");
const tlv = require("../../../../electron/einvoicing/zatca/tlv.cjs");
const { validateXmlWithSaxes } = require("../../../../electron/einvoicing/zatca/xml-canonical.cjs");
const { serializeEtaInvoiceForSigning, computeEtaReceiptUuid } = require("../../../../electron/einvoicing/eta/eta-serializer.cjs");
const { createEtaProvider } = require("../../../../electron/einvoicing/eta-eg-provider.cjs");
const { assertLoopbackUrl } = require("../../../../electron/einvoicing/eta/eta-signer.cjs");
const { ZATCA_GENESIS_PIH } = require("../../../../electron/einvoicing/einvoicing-store.cjs");

describe("BigInt tax-math built on decimal-money.cjs", () => {
  it("extracts 15% ZATCA VAT accurately from tax-inclusive prices without float drift", () => {
    const breakdown = taxMath.calculateInvoiceTaxBreakdown(
      {
        total: 115,
        lines: [{ id: "l1", productId: "p1", productName: "Oil Filter", quantity: 1, price: 115 }],
      },
      { vatRate: 15, taxInclusive: true },
    );
    expect(breakdown.taxExclusiveAmountText).toBe("100.00");
    expect(breakdown.taxAmountText).toBe("15.00");
    expect(breakdown.payableAmountText).toBe("115.00");
  });

  it("extracts 14% ETA VAT with invoice discount and shipping fee accurately", () => {
    const breakdown = taxMath.calculateInvoiceTaxBreakdown(
      {
        total: 228,
        discount: 22.8,
        shippingFee: 22.8,
        lines: [{ id: "l1", productId: "p1", productName: "Spark Plug", quantity: 2, price: 114 }],
      },
      { vatRate: 14, taxInclusive: true },
    );
    expect(breakdown.taxExclusiveAmountText).toBe("200.00");
    expect(breakdown.taxAmountText).toBe("28.00");
    expect(breakdown.payableAmountText).toBe("228.00");
  });

  it("always maintains exact identity taxExclusive + taxAmount === payableAmount across arbitrary decimals", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            quantity: fc.integer({ min: 1, max: 50 }),
            priceCents: fc.integer({ min: 100, max: 500_000 }),
          }),
          { minLength: 1, maxLength: 6 },
        ),
        fc.constantFrom(0, 5, 14, 15),
        fc.boolean(),
        (rawLines, vatRate, taxInclusive) => {
          const lines = rawLines.map((l, idx) => ({
            id: `l_${idx}`,
            productId: `p_${idx}`,
            productName: `Part ${idx}`,
            quantity: l.quantity,
            price: l.priceCents / 100,
          }));
          const res = taxMath.calculateInvoiceTaxBreakdown({ lines }, { vatRate, taxInclusive });
          const ex = Math.round(Number(res.taxExclusiveAmountText) * 100);
          const tax = Math.round(Number(res.taxAmountText) * 100);
          const total = Math.round(Number(res.payableAmountText) * 100);
          expect(ex + tax).toBe(total);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("ZATCA UBL 2.1 XML & XMLDSig / XAdES signing", () => {
  const zatcaConfig = {
    sellerName: "مؤسسة قطع الغيار الحديثة",
    vatNumber: "300000000000003",
    crNumber: "1010123456",
    vatRate: 15,
    taxInclusive: true,
    currency: "SAR",
    address: {
      country: "SA",
      city: "Riyadh",
      district: "Al Olaya",
      street: "King Fahd Rd",
      buildingNumber: "1234",
      postalCode: "12211",
    },
  };

  it("builds valid B2C Simplified UBL 2.1 XML, signs with XMLDSig, and verifies cryptographically", () => {
    const kp = secp256k1.generateKeyPair();
    const cert = secp256k1.createSelfSignedCertificate({
      privateKeyBytes: kp.privateKeyBytes,
      commonName: "PartFlow-EGS",
      organization: zatcaConfig.sellerName,
    });

    const built = ubl.buildZatcaUblXml({
      source: {
        id: "inv_1",
        invoiceNumber: "INV-1001",
        date: "2026-12-02",
        createdAt: "2026-12-02T09:15:00Z",
        paymentMethod: "cash",
        paymentType: "cash",
        total: 230,
        lines: [{ id: "l1", productId: "p1", productName: "Brake Disc", quantity: 2, price: 115 }],
      },
      customer: { name: "Ahmed" },
      config: zatcaConfig,
      docType: "invoice",
      docSubtype: "simplified",
      icv: 1,
      pih: ZATCA_GENESIS_PIH,
    });

    expect(built.xml).toContain('name="0200000">388</cbc:InvoiceTypeCode>');
    expect(validateXmlWithSaxes(built.xml).ok).toBe(true);

    const signed = xmldsig.signZatcaUblXml({
      ublXml: built.xml,
      privateKeyPem: kp.privateKeyPem,
      certificatePemOrBase64: cert.pem,
      sellerName: zatcaConfig.sellerName,
      vatNumber: zatcaConfig.vatNumber,
      qrTimestamp: built.qrTimestamp,
      invoiceTotal: built.tax.payableAmountText,
      vatTotal: built.tax.taxAmountText,
      docSubtype: "simplified",
    });

    const verified = xmldsig.verifySignedZatcaXml(signed.signedXml);
    expect(verified.valid).toBe(true);
    expect(verified.invoiceHash).toBe(signed.invoiceHash);

    const qrDecoded = tlv.decodeZatcaTlvBase64(signed.qrBase64);
    expect(qrDecoded.phase).toBe(2);
    expect(qrDecoded.invoiceHash).toBe(signed.invoiceHash);
    expect(qrDecoded.certificateSignature).toBeDefined();

    const tampered = signed.signedXml.replace("230.00", "231.00");
    expect(xmldsig.verifySignedZatcaXml(tampered).valid).toBe(false);
  });

  it("builds Credit Note (381) with BillingReference and Standard B2B (0100000) with Delivery", () => {
    const built = ubl.buildZatcaUblXml({
      source: {
        id: "ret_1",
        returnNumber: "RET-101",
        originalInvoiceNumber: "INV-1001",
        date: "2026-12-02",
        total: 115,
        notes: "Defective part returned",
        lines: [{ id: "r1", productId: "p1", productName: "Brake Disc", quantity: 1, price: 115 }],
      },
      customer: { name: "Fleet Corp", taxId: "310122393500003", crNumber: "2050111222" },
      config: zatcaConfig,
      docType: "credit_note",
      docSubtype: "standard",
      icv: 2,
      pih: ZATCA_GENESIS_PIH,
    });

    expect(built.xml).toContain('name="0100000">381</cbc:InvoiceTypeCode>');
    expect(built.xml).toContain("<cac:BillingReference>");
    expect(built.xml).toContain("<cbc:ID>INV-1001</cbc:ID>");
    expect(built.xml).toContain("<cac:Delivery>");
    expect(built.xml).toContain("<cbc:CompanyID>310122393500003</cbc:CompanyID>");
  });
});

describe("Egypt ETA JSON v1.0, e-Receipt, canonical serializer, and signer security", () => {
  const etaConfig = {
    issuerName: "PartFlow Egypt Auto Parts",
    taxRegistrationNumber: "123456789",
    branchCode: "0",
    taxpayerActivityCode: "4530",
    vatRate: 14,
    taxInclusive: true,
    currency: "EGP",
    clientId: "eta_client_1",
    defaultItemType: "EGS",
    taxType: "T1",
    taxSubType: "V009",
    documentVersion: "1.0",
    signerMode: "mock",
    address: { country: "EG", governorate: "Cairo", city: "Nasr City", street: "Abbas El Akkad", buildingNumber: "12" },
  };

  it("maps SalesInvoice to ETA JSON v1.0 with GS1/EGS codes and exact decimal-money totals", () => {
    const provider = createEtaProvider();
    const built = provider.buildDocument({
      source: {
        id: "inv_eg_1",
        invoiceNumber: "INV-2001",
        date: "2026-12-02",
        createdAt: "2026-12-02T12:00:00Z",
        total: 1140,
        lines: [
          { id: "l1", productId: "p1", productName: "Bosch Alternator", quantity: 1, price: 1140 },
        ],
      },
      customer: { name: "El-Amal Garage", taxId: "987654321" },
      productsById: {
        p1: { id: "p1", code: "ALT-01", einvoicingItemType: "GS1", einvoicingItemCode: "6221234567890" },
      },
      config: etaConfig,
      docType: "invoice",
      docSubtype: "invoice",
      scope: { environment: "sandbox" },
    });

    expect(built.kind).toBe("einvoice");
    expect(built.payload.documentType).toBe("I");
    expect(built.payload.documentTypeVersion).toBe("1.0");
    expect(built.payload.issuer.id).toBe("123456789");
    expect(built.payload.receiver.type).toBe("B");
    expect(built.payload.receiver.id).toBe("987654321");
    expect(built.payload.invoiceLines[0].itemType).toBe("GS1");
    expect(built.payload.invoiceLines[0].itemCode).toBe("6221234567890");
    expect(built.payload.netAmount).toBe(1000);
    expect(built.payload.taxTotals[0].amount).toBe(140);
    expect(built.payload.totalAmount).toBe(1140);

    const serialized = serializeEtaInvoiceForSigning(built.payload);
    expect(serialized).toContain('"ISSUER"');
    expect(serialized).toContain('"INVOICELINES"');
    expect(serialized).not.toContain('"SIGNATURES"');
  });

  it("builds e-Receipt v1.2 with deterministic SHA-256 UUID and verification QR URL", () => {
    const provider = createEtaProvider();
    const built = provider.buildDocument({
      source: {
        id: "inv_rcp_1",
        invoiceNumber: "INV-2002",
        date: "2026-12-02",
        createdAt: "2026-12-02T12:00:00Z",
        paymentMethod: "cash",
        total: 114,
        lines: [{ id: "l1", productId: "p2", productName: "Wiper Blade", quantity: 1, price: 114 }],
      },
      customer: { name: "Walk-in" },
      productsById: {},
      config: { ...etaConfig, enableEReceipt: true, posSerial: "POS-001" },
      docType: "invoice",
      docSubtype: "receipt",
      scope: { environment: "sandbox" },
    });

    expect(built.kind).toBe("ereceipt");
    expect(built.uuid).toMatch(/^[a-f0-9]{64}$/);
    expect(built.uuid).toBe(computeEtaReceiptUuid(built.payload));
    expect(built.verificationUrl).toContain(`/receipts/search/${built.uuid}/share/`);
  });

  it("restricts local-signer-service strictly to loopback hosts", () => {
    expect(assertLoopbackUrl("http://127.0.0.1:18085/sign")).toBe("http://127.0.0.1:18085/sign");
    expect(assertLoopbackUrl("http://localhost:18085/sign")).toBe("http://localhost:18085/sign");
    expect(() => assertLoopbackUrl("https://evil.example.com/sign")).toThrow("eta_signer_must_be_loopback");
    expect(() => assertLoopbackUrl("http://192.168.1.50:18085/sign")).toThrow("eta_signer_must_be_loopback");
  });
});
