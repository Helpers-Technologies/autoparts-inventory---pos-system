import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@partflow/customer-phone': fileURLToPath(new URL('./electron/customer-phone.cjs', import.meta.url)),
      '@partflow/decimal-money': fileURLToPath(new URL('./electron/decimal-money.cjs', import.meta.url)),
      '@partflow/print-template': fileURLToPath(new URL('./electron/print-template.cjs', import.meta.url)),
      '@partflow/inventory-units': fileURLToPath(new URL('./electron/inventory-units.cjs', import.meta.url)),
      '@partflow/invoice-edit-protection': fileURLToPath(new URL('./electron/invoice-edit-protection.cjs', import.meta.url)),
      '@partflow/pos-walk-in': fileURLToPath(new URL('./electron/pos-walk-in.cjs', import.meta.url)),
      '@partflow/sales-return-settlement': fileURLToPath(new URL('./electron/sales-return-settlement.cjs', import.meta.url)),
      '@partflow/sales-totals': fileURLToPath(new URL('./electron/sales-totals.cjs', import.meta.url)),
      '@partflow/delivery-settlement': fileURLToPath(new URL('./electron/delivery-settlement.cjs', import.meta.url)),
    },
  },
  // This browser-safe module is shared with Electron's CommonJS storage
  // policy. Dev serves source modules as ESM, so pre-bundle it just as the
  // production build does; otherwise named imports abort before React mounts.
  optimizeDeps: {
    entries: ['./index.html'],
    include: ['@partflow/print-template', '@partflow/customer-phone', '@partflow/decimal-money', '@partflow/inventory-units', '@partflow/delivery-settlement', '@partflow/sales-return-settlement', '@partflow/invoice-edit-protection', '@partflow/pos-walk-in', '@partflow/sales-totals'],
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    // SECURITY: Minify and mangle all variable/function names
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,    // Remove ALL console.log/warn/error from production
        drop_debugger: true,   // Remove debugger statements
        passes: 2,
      },
      mangle: {
        toplevel: true,        // Mangle top-level names
      },
      format: {
        comments: false,       // Remove all comments
      },
    },
    // Reduce source-map exposure in production
    sourcemap: false,
  },
})
