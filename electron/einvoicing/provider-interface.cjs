"use strict";

// Unified E-Invoicing Provider contract.
// Every tax authority provider (ZATCA, ETA, and any future country) MUST implement
// these seven methods so the service, queue, and IPC layer remain platform-agnostic.

const REQUIRED_METHODS = [
  "validateConfig",
  "testConnection",
  "buildDocument",
  "signDocument",
  "submitDocument",
  "checkStatus",
  "cancelOrCreditNote",
];

function defineProvider(platform, implementation) {
  if (!platform || typeof platform !== "string") {
    throw new Error("provider_platform_required");
  }
  if (!implementation || typeof implementation !== "object") {
    throw new Error(`provider_implementation_required:${platform}`);
  }
  for (const method of REQUIRED_METHODS) {
    if (typeof implementation[method] !== "function") {
      throw new Error(`provider_missing_method:${platform}:${method}`);
    }
  }
  return Object.freeze({
    platform,
    ...implementation,
  });
}

module.exports = { REQUIRED_METHODS, defineProvider };
