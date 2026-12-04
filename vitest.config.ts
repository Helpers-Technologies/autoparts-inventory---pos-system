import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@partflow/customer-phone": fileURLToPath(new URL("./electron/customer-phone.cjs", import.meta.url)),
      "@partflow/decimal-money": fileURLToPath(new URL("./electron/decimal-money.cjs", import.meta.url)),
      "@partflow/print-template": fileURLToPath(new URL("./electron/print-template.cjs", import.meta.url)),
      "@partflow/inventory-units": fileURLToPath(new URL("./electron/inventory-units.cjs", import.meta.url)),
      "@partflow/invoice-edit-protection": fileURLToPath(new URL("./electron/invoice-edit-protection.cjs", import.meta.url)),
      "@partflow/pos-walk-in": fileURLToPath(new URL("./electron/pos-walk-in.cjs", import.meta.url)),
      "@partflow/sales-return-settlement": fileURLToPath(new URL("./electron/sales-return-settlement.cjs", import.meta.url)),
      "@partflow/sales-totals": fileURLToPath(new URL("./electron/sales-totals.cjs", import.meta.url)),
      "@partflow/delivery-settlement": fileURLToPath(new URL("./electron/delivery-settlement.cjs", import.meta.url)),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    // Keep jsdom component tests responsive on high-core CI/developer hosts.
    // Unbounded workers starve user-event timers and can trip the real 5s
    // interaction timeout even though the same tests complete in ~3s alone.
    maxWorkers: 4,
    include: ["tests/{unit,component,integration}/**/*.test.{ts,tsx}"],
    environment: "node",
    globals: false,
    setupFiles: ["tests/helpers/setup.ts"],
    reporters: process.env.CI ? ["default", "junit"] : ["default"],
    outputFile: { junit: "reports/vitest-junit.xml" },
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      reportsDirectory: "coverage",
      // Previously scoped to src/lib + _pure.ts only — every page and store
      // context was silently excluded from the coverage report entirely, so
      // "80% coverage" never reflected the actual UI layer. Widened to the
      // whole app; thresholds are lowered accordingly below since the pages/
      // components layer starts from near-zero and can't jump to 80% at once.
      include: ["src/lib/**", "src/store/**", "src/pages/**", "src/components/**", "src/features/**"],
      exclude: ["**/*.d.ts", "src/lib/print.ts"],
      // Measured after widening `include` to the whole app (was 80% against
      // src/lib + _pure.ts only): ~23% lines/statements, ~17% functions,
      // ~17% branches. Set a bit below that real number so CI passes today —
      // raise these as more page/component tests land, not before.
      thresholds: {
        lines: 20,
        functions: 15,
        branches: 15,
        statements: 20,
      },
    },
  },
});
