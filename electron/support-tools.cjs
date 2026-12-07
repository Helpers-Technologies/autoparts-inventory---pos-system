"use strict";
/**
 * Remote Support Tools launcher for PartFlow 11.0.
 *
 * Looks for the official untouched signed portable executables bundled by NSIS
 * inside `$INSTDIR/support/` (or `process.resourcesPath/support/`):
 *   - AnyDesk.exe
 *   - rustdesk.exe
 *   - TeamViewerQS.exe
 *
 * Also supports one-click WhatsApp support launch pre-filled with the machine code.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const SUPPORT_TOOLS = Object.freeze([
  {
    id: "anydesk",
    label: "التحكم عن بعد AnyDesk",
    fileName: "AnyDesk.exe",
    downloadUrl: "https://anydesk.com/en/downloads/windows",
  },
  {
    id: "rustdesk",
    label: "التحكم عن بعد RustDesk",
    fileName: "rustdesk.exe",
    downloadUrl: "https://rustdesk.com/download",
  },
  {
    id: "teamviewer",
    label: "التحكم عن بعد TeamViewer",
    fileName: "TeamViewerQS.exe",
    downloadUrl: "https://www.teamviewer.com/en/download/windows/",
  },
]);

const WHATSAPP_SUPPORT_NUMBER = "201118445625";

function resolveSupportDir() {
  const candidates = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, "support"));
    candidates.push(path.join(path.dirname(process.resourcesPath), "support"));
  }
  candidates.push(path.join(__dirname, "..", "build", "support"));
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

function listSupportTools() {
  const dir = resolveSupportDir();
  return SUPPORT_TOOLS.map((tool) => {
    const fullPath = path.join(dir, tool.fileName);
    return {
      id: tool.id,
      label: tool.label,
      installed: fs.existsSync(fullPath),
    };
  });
}

function launchSupportTool(toolId, openExternal) {
  const tool = SUPPORT_TOOLS.find((t) => t.id === toolId);
  if (!tool) return { ok: false, error: "unknown_tool" };
  const fullPath = path.join(resolveSupportDir(), tool.fileName);
  if (fs.existsSync(fullPath)) {
    try {
      const child = spawn(fullPath, [], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
      child.unref();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "launch_failed" };
    }
  }
  if (typeof openExternal === "function") {
    void openExternal(tool.downloadUrl);
    return { ok: true };
  }
  return { ok: false, error: "not_installed" };
}

function openWhatsappSupport(openExternal, machineCode, extraNote) {
  const lines = [
    "السلام عليكم — طلب دعم فني لنظام PartFlow 11.0 (DarTech)",
    machineCode ? `كود الجهاز: ${machineCode}` : null,
    extraNote ? String(extraNote) : null,
  ].filter(Boolean);
  const url = `https://wa.me/${WHATSAPP_SUPPORT_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`;
  if (typeof openExternal === "function") {
    void openExternal(url);
    return { ok: true };
  }
  return { ok: false };
}

module.exports = {
  SUPPORT_TOOLS,
  resolveSupportDir,
  listSupportTools,
  launchSupportTool,
  openWhatsappSupport,
};
