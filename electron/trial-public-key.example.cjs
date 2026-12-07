// SETUP (once per machine / CI):
//   Run `node scripts/generate-trial-keypair.cjs` (or copy this file to
//   `electron/trial-public-key.cjs` and paste your Trial Ed25519 public key).
//
// SECURITY: This key is ONLY for `APTRL.` Trial tokens issued by
// `try-partflow.dartecheg.com`. It is completely isolated from the production
// `APLIC.` license signing keypair (`electron/license-public-key.cjs`).

const TRIAL_PUBLIC_KEY_PEM = null;
const TRIAL_API_BASE_URL = "https://try-partflow.dartecheg.com/api/trial";

Object.freeze(
  (module.exports = {
    TRIAL_PUBLIC_KEY_PEM,
    TRIAL_API_BASE_URL,
  }),
);
