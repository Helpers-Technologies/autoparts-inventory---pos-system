"use strict";

const { redactText } = require("./secrets.cjs");

const DEFAULT_TIMEOUT_MS = 25_000;

/**
 * HTTP JSON client with AbortSignal timeout, injectable `fetchImpl` for tests,
 * structured error classification (`network`, `auth`, `rejected`, `server`),
 * and automatic redaction of secrets from any error message or diagnostic payload.
 */
function createHttpClient({ fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  async function requestJson(url, options = {}) {
    const {
      method = "GET",
      headers = {},
      body,
      timeout = timeoutMs,
      knownSecrets = [],
    } = options;

    if (typeof fetchImpl !== "function") {
      return { ok: false, kind: "network", status: 0, error: "fetch_unavailable", data: null };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
      const rawText = await response.text();
      let data = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { raw: redactText(rawText.slice(0, 2000), knownSecrets) };
        }
      }

      if (response.ok) {
        return { ok: true, kind: "ok", status: response.status, data };
      }

      let kind = "rejected";
      if (response.status === 401 || response.status === 403) kind = "auth";
      else if (response.status === 429 || response.status >= 500) kind = "server";

      const message = redactText(
        data?.message || data?.error_description || data?.error?.message || data?.error || `http_${response.status}`,
        knownSecrets,
      );
      return {
        ok: false,
        kind,
        status: response.status,
        error: message,
        data,
      };
    } catch (err) {
      const isTimeout = err && (err.name === "AbortError" || /abort|timeout/i.test(String(err.message || "")));
      return {
        ok: false,
        kind: "network",
        status: 0,
        error: isTimeout ? "request_timeout" : redactText(err?.message || "network_error", knownSecrets),
        data: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { requestJson };
}

module.exports = { createHttpClient, DEFAULT_TIMEOUT_MS };
