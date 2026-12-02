"use strict";

// ZATCA Phase 1 & Phase 2 UBL 2.1 XML Invoice / Credit Note / Debit Note builder.
// Uses PartFlow's BigInt tax-math module so every monetary value is exact and
// satisfies ZATCA BR-KSA / BR-CO-10..16 arithmetic equations.

const crypto = require("node:crypto");
const { calculateInvoiceTaxBreakdown, toFixedMoney } = require("../tax-math.cjs");
const { escapeXml, validateXmlWithSaxes } = require("./xml-canonical.cjs");

const UBL_INVOICE_NS = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const UBL_CAC_NS = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const UBL_CBC_NS = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const UBL_EXT_NS = "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2";

const PAYMENT_MEANS_CODE = {
  cash: "10",
  card: "48",
  bank: "42",
  instapay: "42",
  vodafone: "42",
  account: "30",
};

function resolveInvoiceTypeCode(docType) {
  if (docType === "credit_note") return "381";
  if (docType === "debit_note") return "383";
  return "388";
}

function resolveSubtypeName(docSubtype) {
  // 0100000 = Standard Tax Invoice (B2B), 0200000 = Simplified Tax Invoice (B2C)
  return docSubtype === "standard" ? "0100000" : "0200000";
}

function formatIssueDateTime(source) {
  const rawIso = source.createdAt || (source.date ? `${source.date}T12:00:00Z` : new Date().toISOString());
  const d = new Date(rawIso);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const iso = safe.toISOString();
  const issueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(source.date || ""))
    ? String(source.date)
    : iso.slice(0, 10);
  const issueTime = iso.slice(11, 19);
  const qrTimestamp = `${issueDate}T${issueTime}Z`;
  return { issueDate, issueTime, qrTimestamp };
}

function buildPostalAddressXml(address = {}, defaultCountry = "SA") {
  const street = escapeXml(address.street || address.addressLine || "Main Street");
  const building = escapeXml(address.buildingNumber || "0000");
  const district = escapeXml(address.district || address.city || "Central");
  const city = escapeXml(address.city || address.governorate || "Riyadh");
  const postal = escapeXml(address.postalCode || "11111");
  const country = escapeXml((address.country || defaultCountry || "SA").toUpperCase().slice(0, 2));
  const extra = address.additionalNumber
    ? `\n                <cbc:PlotIdentification>${escapeXml(address.additionalNumber)}</cbc:PlotIdentification>`
    : "";
  return `            <cac:PostalAddress>
                <cbc:StreetName>${street}</cbc:StreetName>
                <cbc:BuildingNumber>${building}</cbc:BuildingNumber>${extra}
                <cbc:CitySubdivisionName>${district}</cbc:CitySubdivisionName>
                <cbc:CityName>${city}</cbc:CityName>
                <cbc:PostalZone>${postal}</cbc:PostalZone>
                <cac:Country>
                    <cbc:IdentificationCode>${country}</cbc:IdentificationCode>
                </cac:Country>
            </cac:PostalAddress>`;
}

function buildCustomerPartyXml(customer = {}, docSubtype = "simplified") {
  const hasTaxId = Boolean(customer.taxId && String(customer.taxId).trim());
  const addr = customer.taxAddress || customer.addresses?.[0] || {};
  const partyIdBlock = customer.crNumber
    ? `            <cac:PartyIdentification>
                <cbc:ID schemeID="CRN">${escapeXml(customer.crNumber)}</cbc:ID>
            </cac:PartyIdentification>\n`
    : "";

  const addressBlock = (docSubtype === "standard" || addr.city || addr.street)
    ? `${buildPostalAddressXml(addr, "SA")}\n`
    : "";

  const taxSchemeBlock = hasTaxId
    ? `            <cac:PartyTaxScheme>
                <cbc:CompanyID>${escapeXml(String(customer.taxId).trim())}</cbc:CompanyID>
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:PartyTaxScheme>\n`
    : `            <cac:PartyTaxScheme>
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:PartyTaxScheme>\n`;

  const name = escapeXml(customer.name || "Walk-in Customer");
  return `    <cac:AccountingCustomerParty>
        <cac:Party>
${partyIdBlock}${addressBlock}${taxSchemeBlock}            <cac:PartyLegalEntity>
                <cbc:RegistrationName>${name}</cbc:RegistrationName>
            </cac:PartyLegalEntity>
        </cac:Party>
    </cac:AccountingCustomerParty>`;
}

/**
 * Build an unsigned ZATCA UBL 2.1 XML document with deterministic structure.
 */
function buildZatcaUblXml({
  source,
  customer = {},
  config,
  docType = "invoice",
  docSubtype = "simplified",
  icv = 1,
  pih,
  uuid,
  originalInvoiceNumber = "",
  instructionNote = "",
}) {
  if (!source) throw new Error("zatca_missing_source_document");
  if (!config?.sellerName || !config?.vatNumber) throw new Error("zatca_missing_seller_config");
  if (!pih) throw new Error("zatca_missing_pih");

  const docUuid = uuid || crypto.randomUUID();
  const currency = escapeXml((config.currency || "SAR").toUpperCase());
  const typeCode = resolveInvoiceTypeCode(docType);
  const subtypeName = resolveSubtypeName(docSubtype);
  const { issueDate, issueTime, qrTimestamp } = formatIssueDateTime(source);

  const tax = calculateInvoiceTaxBreakdown(source, {
    vatRate: Number.isFinite(config.vatRate) ? config.vatRate : 15,
    taxInclusive: config.taxInclusive !== false,
    decimals: 2,
    unitDecimals: 4,
  });

  const taxCategoryId = tax.vatRate > 0 ? "S" : "Z";
  const taxExemptionBlock = tax.vatRate === 0
    ? `\n                <cbc:TaxExemptionReasonCode>VATEX-SA-34-1</cbc:TaxExemptionReasonCode>\n                <cbc:TaxExemptionReason>Zero rated supply</cbc:TaxExemptionReason>`
    : "";

  const invoiceNumber = escapeXml(source.invoiceNumber || source.returnNumber || source.id);

  const billingReferenceXml = (docType === "credit_note" || docType === "debit_note")
    ? `    <cac:BillingReference>
        <cac:InvoiceDocumentReference>
            <cbc:ID>${escapeXml(originalInvoiceNumber || source.originalInvoiceNumber || "ORIGINAL")}</cbc:ID>
        </cac:InvoiceDocumentReference>
    </cac:BillingReference>\n`
    : "";

  const deliveryXml = docSubtype === "standard"
    ? `    <cac:Delivery>
        <cbc:ActualDeliveryDate>${issueDate}</cbc:ActualDeliveryDate>
    </cac:Delivery>\n`
    : "";

  const paymentCode = source.paymentType === "account"
    ? "30"
    : (PAYMENT_MEANS_CODE[source.paymentMethod || "cash"] || "10");
  const noteXml = (docType === "credit_note" || docType === "debit_note")
    ? `\n        <cbc:InstructionNote>${escapeXml(instructionNote || source.notes || "Sales return / credit adjustment")}</cbc:InstructionNote>`
    : "";

  const shippingChargeXml = tax.shippingNet > 0
    ? `    <cac:AllowanceCharge>
        <cbc:ChargeIndicator>true</cbc:ChargeIndicator>
        <cbc:AllowanceChargeReason>Shipping</cbc:AllowanceChargeReason>
        <cbc:Amount currencyID="${currency}">${tax.shippingNetText}</cbc:Amount>
        <cac:TaxCategory>
            <cbc:ID>${taxCategoryId}</cbc:ID>
            <cbc:Percent>${tax.vatRateText}</cbc:Percent>
            <cac:TaxScheme>
                <cbc:ID>VAT</cbc:ID>
            </cac:TaxScheme>
        </cac:TaxCategory>
    </cac:AllowanceCharge>\n`
    : "";

  const linesXml = tax.lines.map((line) => {
    const lineDiscountXml = line.discountNet > 0
      ? `\n            <cac:AllowanceCharge>
                <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
                <cbc:AllowanceChargeReason>Discount</cbc:AllowanceChargeReason>
                <cbc:Amount currencyID="${currency}">${line.discountNetText}</cbc:Amount>
            </cac:AllowanceCharge>`
      : "";
    return `    <cac:InvoiceLine>
        <cbc:ID>${line.lineNumber}</cbc:ID>
        <cbc:InvoicedQuantity unitCode="PCE">${toFixedMoney(line.quantity, 4)}</cbc:InvoicedQuantity>
        <cbc:LineExtensionAmount currencyID="${currency}">${line.taxableAmountText}</cbc:LineExtensionAmount>
        <cac:TaxTotal>
            <cbc:TaxAmount currencyID="${currency}">${line.taxAmountText}</cbc:TaxAmount>
            <cbc:RoundingAmount currencyID="${currency}">${line.lineTotalWithTaxText}</cbc:RoundingAmount>
        </cac:TaxTotal>
        <cac:Item>
            <cbc:Name>${escapeXml(line.productName)}</cbc:Name>
            <cac:ClassifiedTaxCategory>
                <cbc:ID>${taxCategoryId}</cbc:ID>
                <cbc:Percent>${line.vatRateText}</cbc:Percent>
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:ClassifiedTaxCategory>
        </cac:Item>
        <cac:Price>
            <cbc:PriceAmount currencyID="${currency}">${line.netUnitPriceText}</cbc:PriceAmount>${lineDiscountXml}
        </cac:Price>
    </cac:InvoiceLine>`;
  }).join("\n");

  const supplierCrnXml = config.crNumber
    ? `            <cac:PartyIdentification>
                <cbc:ID schemeID="CRN">${escapeXml(config.crNumber)}</cbc:ID>
            </cac:PartyIdentification>\n`
    : "";

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="${UBL_INVOICE_NS}" xmlns:cac="${UBL_CAC_NS}" xmlns:cbc="${UBL_CBC_NS}" xmlns:ext="${UBL_EXT_NS}">
    <cbc:ProfileID>reporting:1.0</cbc:ProfileID>
    <cbc:ID>${invoiceNumber}</cbc:ID>
    <cbc:UUID>${escapeXml(docUuid)}</cbc:UUID>
    <cbc:IssueDate>${issueDate}</cbc:IssueDate>
    <cbc:IssueTime>${issueTime}</cbc:IssueTime>
    <cbc:InvoiceTypeCode name="${subtypeName}">${typeCode}</cbc:InvoiceTypeCode>
    <cbc:DocumentCurrencyCode>${currency}</cbc:DocumentCurrencyCode>
    <cbc:TaxCurrencyCode>${currency}</cbc:TaxCurrencyCode>
${billingReferenceXml}    <cac:AdditionalDocumentReference>
        <cbc:ID>ICV</cbc:ID>
        <cbc:UUID>${icv}</cbc:UUID>
    </cac:AdditionalDocumentReference>
    <cac:AdditionalDocumentReference>
        <cbc:ID>PIH</cbc:ID>
        <cac:Attachment>
            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${escapeXml(pih)}</cbc:EmbeddedDocumentBinaryObject>
        </cac:Attachment>
    </cac:AdditionalDocumentReference>
    <cac:AccountingSupplierParty>
        <cac:Party>
${supplierCrnXml}${buildPostalAddressXml(config.address, "SA")}
            <cac:PartyTaxScheme>
                <cbc:CompanyID>${escapeXml(config.vatNumber)}</cbc:CompanyID>
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:PartyTaxScheme>
            <cac:PartyLegalEntity>
                <cbc:RegistrationName>${escapeXml(config.sellerName)}</cbc:RegistrationName>
            </cac:PartyLegalEntity>
        </cac:Party>
    </cac:AccountingSupplierParty>
${buildCustomerPartyXml(customer, docSubtype)}
${deliveryXml}    <cac:PaymentMeans>
        <cbc:PaymentMeansCode>${paymentCode}</cbc:PaymentMeansCode>${noteXml}
    </cac:PaymentMeans>
${shippingChargeXml}    <cac:TaxTotal>
        <cbc:TaxAmount currencyID="${currency}">${tax.taxAmountText}</cbc:TaxAmount>
    </cac:TaxTotal>
    <cac:TaxTotal>
        <cbc:TaxAmount currencyID="${currency}">${tax.taxAmountText}</cbc:TaxAmount>
        <cac:TaxSubtotal>
            <cbc:TaxableAmount currencyID="${currency}">${tax.taxExclusiveAmountText}</cbc:TaxableAmount>
            <cbc:TaxAmount currencyID="${currency}">${tax.taxAmountText}</cbc:TaxAmount>
            <cac:TaxCategory>
                <cbc:ID>${taxCategoryId}</cbc:ID>
                <cbc:Percent>${tax.vatRateText}</cbc:Percent>${taxExemptionBlock}
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:TaxCategory>
        </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:LegalMonetaryTotal>
        <cbc:LineExtensionAmount currencyID="${currency}">${tax.taxExclusiveAmountText}</cbc:LineExtensionAmount>
        <cbc:TaxExclusiveAmount currencyID="${currency}">${tax.taxExclusiveAmountText}</cbc:TaxExclusiveAmount>
        <cbc:TaxInclusiveAmount currencyID="${currency}">${tax.taxInclusiveAmountText}</cbc:TaxInclusiveAmount>
        <cbc:AllowanceTotalAmount currencyID="${currency}">0.00</cbc:AllowanceTotalAmount>
        <cbc:ChargeTotalAmount currencyID="${currency}">${tax.shippingNetText}</cbc:ChargeTotalAmount>
        <cbc:PayableAmount currencyID="${currency}">${tax.payableAmountText}</cbc:PayableAmount>
    </cac:LegalMonetaryTotal>
${linesXml}
</Invoice>`;

  // Structural check with saxes guarantees valid well-formed UBL 2.1 XML
  validateXmlWithSaxes(xml);

  return {
    xml,
    uuid: docUuid,
    icv,
    pih,
    issueDate,
    issueTime,
    qrTimestamp,
    typeCode,
    subtypeName,
    tax,
  };
}

module.exports = {
  buildZatcaUblXml,
  resolveInvoiceTypeCode,
  resolveSubtypeName,
};
