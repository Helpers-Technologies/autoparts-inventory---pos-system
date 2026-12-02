"use strict";

const { z } = require("zod");

const platformSchema = z.enum(["zatca", "eta"]);
const environmentSchema = z.enum(["sandbox", "simulation", "production"]);
const branchIdSchema = z.string().trim().min(1).max(120);

const addressSchema = z.object({
  country: z.string().trim().min(2).max(2).default("SA"),
  governorate: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  district: z.string().trim().max(120).optional().default(""),
  street: z.string().trim().max(240).optional().default(""),
  buildingNumber: z.string().trim().max(40).optional().default(""),
  postalCode: z.string().trim().max(20).optional().default(""),
  additionalNumber: z.string().trim().max(20).optional().default(""),
  floor: z.string().trim().max(20).optional().default(""),
  room: z.string().trim().max(20).optional().default(""),
  landmark: z.string().trim().max(160).optional().default(""),
});

const zatcaConfigSchema = z.object({
  enabled: z.boolean().default(false),
  autoEnqueue: z.boolean().default(true),
  autoSubmit: z.boolean().default(false),
  taxInclusive: z.boolean().default(true),
  vatRate: z.number().min(0).max(100).default(15),
  currency: z.string().trim().length(3).default("SAR"),
  sellerName: z.string().trim().max(240).default(""),
  vatNumber: z.string().trim().max(30).default(""), // 15-digit starts & ends with 3
  crNumber: z.string().trim().max(40).default(""),
  organizationUnitName: z.string().trim().max(120).default("Main Branch"),
  commonName: z.string().trim().max(120).default(""),
  egsSerialNumber: z.string().trim().max(160).default(""), // 1-PartFlow|2-EGS|3-UUID
  invoiceType: z.enum(["1100", "1000", "0100"]).default("1100"),
  businessCategory: z.string().trim().max(120).default("Auto Parts Retail"),
  phase: z.enum(["phase1", "phase2"]).default("phase2"),
  address: addressSchema.default({
    country: "SA", governorate: "", city: "", district: "", street: "",
    buildingNumber: "", postalCode: "", additionalNumber: "", floor: "", room: "", landmark: "",
  }),
  // Non-secret onboarding status metadata
  csrGeneratedAt: z.string().optional(),
  complianceRequestId: z.string().optional(),
  complianceOnboardedAt: z.string().optional(),
  complianceChecksPassedAt: z.string().optional(),
  productionRequestId: z.string().optional(),
  productionOnboardedAt: z.string().optional(),
  lastTestedAt: z.string().optional(),
  lastTestOk: z.boolean().optional(),
});

const etaConfigSchema = z.object({
  enabled: z.boolean().default(false),
  autoEnqueue: z.boolean().default(true),
  autoSubmit: z.boolean().default(false),
  taxInclusive: z.boolean().default(true),
  vatRate: z.number().min(0).max(100).default(14),
  currency: z.string().trim().length(3).default("EGP"),
  issuerType: z.enum(["B", "P", "F"]).default("B"),
  issuerName: z.string().trim().max(240).default(""),
  taxRegistrationNumber: z.string().trim().max(30).default(""), // 9-digit Egyptian RIN
  branchCode: z.string().trim().max(20).default("0"),
  taxpayerActivityCode: z.string().trim().max(20).default("4530"), // Wholesale/retail motor vehicle parts
  defaultItemType: z.enum(["GS1", "EGS"]).default("EGS"),
  defaultItemCodePrefix: z.string().trim().max(40).default(""),
  taxType: z.string().trim().max(10).default("T1"),
  taxSubType: z.string().trim().max(10).default("V009"),
  documentVersion: z.enum(["0.9", "1.0"]).default("1.0"),
  enableEReceipt: z.boolean().default(false),
  posSerial: z.string().trim().max(80).default(""),
  posOsVersion: z.string().trim().max(80).default("Windows"),
  signerMode: z.enum(["mock", "local-signer-service"]).default("mock"),
  signerUrl: z.string().trim().max(300).default("http://127.0.0.1:18085/sign"),
  signerTokenPinLabel: z.string().trim().max(80).default(""),
  clientId: z.string().trim().max(200).default(""),
  address: addressSchema.default({
    country: "EG", governorate: "", city: "", district: "", street: "",
    buildingNumber: "", postalCode: "", additionalNumber: "", floor: "", room: "", landmark: "",
  }),
  lastTestedAt: z.string().optional(),
  lastTestOk: z.boolean().optional(),
});

const saveConfigInputSchema = z.object({
  branchId: branchIdSchema,
  platform: platformSchema,
  environment: environmentSchema,
  productionConfirmed: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()),
  secrets: z.object({
    clientSecret: z.string().max(4096).optional(),
    usbPin: z.string().max(512).optional(),
    signerSharedSecret: z.string().max(4096).optional(),
  }).optional(),
});

const listDocumentsInputSchema = z.object({
  branchId: z.string().trim().max(120).optional(),
  platform: platformSchema.optional(),
  environment: environmentSchema.optional(),
  status: z.string().trim().max(40).optional(),
  dateFrom: z.string().trim().max(32).optional(),
  dateTo: z.string().trim().max(32).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
});

const submitInputSchema = z.object({
  sourceType: z.enum(["salesInvoice", "salesReturn"]).default("salesInvoice"),
  sourceId: z.string().trim().min(1).max(200),
  platform: platformSchema.optional(),
  environment: environmentSchema.optional(),
  docMode: z.enum(["auto", "invoice", "receipt", "b2b", "b2c"]).default("auto"),
});

const cancelInputSchema = z.object({
  documentId: z.string().trim().min(1).max(200),
  reason: z.string().trim().min(2).max(500),
});

const zatcaOtpSchema = z.object({
  branchId: branchIdSchema,
  environment: environmentSchema,
  otp: z.string().trim().regex(/^\d{6}$/, "invalid_otp_6_digits"),
});

module.exports = {
  platformSchema,
  environmentSchema,
  branchIdSchema,
  addressSchema,
  zatcaConfigSchema,
  etaConfigSchema,
  saveConfigInputSchema,
  listDocumentsInputSchema,
  submitInputSchema,
  cancelInputSchema,
  zatcaOtpSchema,
};
