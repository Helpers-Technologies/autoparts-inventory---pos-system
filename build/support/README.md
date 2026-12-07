# PartFlow Bundled Support Tools (`build/support/`)

Place the **official untouched digitally signed portable executables** here before running `npm run dist:win` (or run `node scripts/fetch-support-tools.cjs`):

- `AnyDesk.exe` — Official AnyDesk portable client (~5 MB)
- `rustdesk.exe` — Official RustDesk portable client (~18 MB)
- `TeamViewerQS.exe` — Official TeamViewer QuickSupport (~20 MB)

> **Security & SmartScreen Note:** Never modify, pack, or re-sign these binaries; keep their original vendor Authenticode signatures intact so Windows Defender / SmartScreen recognizes them as official remote support tools. Test the final signed `PartFlow-Setup.exe` on VirusTotal before launching paid ad campaigns.
