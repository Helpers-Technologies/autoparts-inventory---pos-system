"use strict";
/**
 * Downloads the official untouched signed portable support executables into
 * `build/support/` prior to `npm run dist:win`.
 *
 * Usage: node scripts/fetch-support-tools.cjs
 */
const fs = require("node:fs");
const path = require("node:path");

const outDir = path.resolve(__dirname, "..", "build", "support");
fs.mkdirSync(outDir, { recursive: true });

const SOURCES = [
  {
    name: "AnyDesk.exe",
    url: "https://download.anydesk.com/AnyDesk.exe",
  },
  {
    name: "TeamViewerQS.exe",
    url: "https://download.teamviewer.com/download/TeamViewerQS_x64.exe",
  },
  {
    name: "rustdesk.exe",
    url: "https://github.com/rustdesk/rustdesk/releases/latest/download/rustdesk-1.3.8-x86_64.exe",
  },
];

async function downloadFile(url, dest) {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100_000) throw new Error(`Unexpectedly small file (${buf.length} bytes) from ${url}`);
  fs.writeFileSync(dest, buf);
  return buf.length;
}

(async () => {
  for (const item of SOURCES) {
    const dest = path.join(outDir, item.name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 100_000) {
      console.log(`✓ ${item.name} already present (${(fs.statSync(dest).size / 1024 / 1024).toFixed(1)} MB)`);
      continue;
    }
    try {
      console.log(`Downloading ${item.name}...`);
      const bytes = await downloadFile(item.url, dest);
      console.log(`✓ Downloaded ${item.name} (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
    } catch (err) {
      console.warn(`! Could not auto-download ${item.name}: ${err.message}`);
      console.warn(`  Place the official signed ${item.name} manually in build/support/${item.name}`);
    }
  }
})();
