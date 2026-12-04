import { expect, it } from "vitest";
import { resolveInvoicePrintTemplate, snapshotPrintTemplates } from "../../../src/lib/invoicePrintTemplate";

it("retains legacy paper sizes and resolves independently customized documents", () => {
  expect(resolveInvoicePrintTemplate({ printPaperSize: "A5" }, "invoice")).toMatchObject({ paper: "A5", widthMm: 148, heightMm: 210 });
  expect(resolveInvoicePrintTemplate({ printPaperSize: "A4" }, "receipt")).toMatchObject({ paper: "80mm", widthMm: 80 });
  const settings = { printPaperSize: "A4", printTemplates: {
    invoice: { version: 1, paper: "dotMatrix", fields: ["notes", "logo"], columns: ["total", "product", "quantity", "price"] },
    receipt: { version: 1, paper: "57mm", fields: ["partNumber"], columns: ["quantity", "product", "price", "total"] },
  } } as const;
  expect(resolveInvoicePrintTemplate(settings, "invoice")).toMatchObject({ widthMm: 210, heightMm: 279.4, paper: "dotMatrix" });
  expect(resolveInvoicePrintTemplate(settings, "receipt")).toMatchObject({ widthMm: 57, paper: "57mm", fields: ["partNumber"], columns: ["quantity", "product", "price", "total"] });
  const captured = snapshotPrintTemplates(settings);
  expect(resolveInvoicePrintTemplate({ printPaperSize: "A4" }, "receipt", captured)).toMatchObject({ widthMm: 57 });
});

it("requires every financial column and falls back from unknown formats and schema versions", () => {
  expect(resolveInvoicePrintTemplate({ printPaperSize: "A4", printTemplates: {
    invoice: { version: 99, paper: "unexpected" },
    receipt: { version: 1, paper: "57mm", fields: ["notes", "notes", "foreign"], columns: ["product", "total"] },
  } }, "invoice")).toMatchObject({ paper: "A4" });
  expect(resolveInvoicePrintTemplate({ printTemplates: { receipt: {
    version: 1, paper: "57mm", fields: ["notes", "notes", "foreign"], columns: ["product", "total"],
  } } }, "receipt")).toMatchObject({ paper: "57mm", fields: ["notes"], columns: ["product", "quantity", "price", "total"] });
});
