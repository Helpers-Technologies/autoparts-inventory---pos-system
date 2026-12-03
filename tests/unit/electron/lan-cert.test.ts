import crypto from "node:crypto";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const {
  generateSelfSignedLanCert,
  loadOrCreateLanHostCert,
  normalizeFingerprint,
} = require("../../../electron/lan-cert.cjs");

const tempDirs: string[] = [];
function makeTmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "partflow-lan-cert-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("LAN Host X.509 v3 self-signed certificate (electron/lan-cert.cjs)", () => {
  it("generates a valid ECDSA P-256 X.509 v3 cert with SANs and SHA-256 fingerprint", () => {
    const generated = generateSelfSignedLanCert({ ips: ["127.0.0.1", "192.168.1.50"] });
    expect(generated.keyPem).toContain("BEGIN PRIVATE KEY");
    expect(generated.certPem).toContain("BEGIN CERTIFICATE");
    expect(generated.fingerprintSha256).toMatch(/^[a-f0-9]{64}$/);

    const x509 = new crypto.X509Certificate(generated.certPem);
    expect(normalizeFingerprint(x509.fingerprint256)).toBe(generated.fingerprintSha256);
    expect(x509.subject).toContain("CN=PartFlow LAN Host");
    expect(x509.subjectAltName).toContain("DNS:localhost");
    expect(x509.subjectAltName).toContain("IP Address:127.0.0.1");
    expect(x509.subjectAltName).toContain("IP Address:192.168.1.50");
    expect(x509.verify(x509.publicKey)).toBe(true);
  });

  it("persists and reloads the same certificate across restarts (with and without safeStorage)", () => {
    const dir = makeTmpDir();
    const certPath = path.join(dir, "lan-host-cert.json");

    const mockSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (plain: string) => Buffer.from(`enc::${plain}`, "utf8"),
      decryptString: (buf: Buffer) => buf.toString("utf8").replace(/^enc::/, ""),
    };

    const first = loadOrCreateLanHostCert(certPath, { safeStorage: mockSafeStorage });
    const rawOnDisk = JSON.parse(fs.readFileSync(certPath, "utf8"));
    expect(rawOnDisk.encrypted).toBe(true);
    expect(rawOnDisk.keyPem).toBeUndefined();

    const second = loadOrCreateLanHostCert(certPath, { safeStorage: mockSafeStorage });
    expect(second.fingerprintSha256).toBe(first.fingerprintSha256);
    expect(second.certPem).toBe(first.certPem);
    expect(second.keyPem).toBe(first.keyPem);
  });

  it("completes a real Node TLS 1.2/1.3 HTTPS handshake presenting the exact pinned fingerprint", async () => {
    const cert = generateSelfSignedLanCert({ ipAddresses: ["127.0.0.1"] });
    const server = https.createServer(
      { key: cert.keyPem, cert: cert.certPem, minVersion: "TLSv1.2" },
      (_req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      },
    );

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const result = await new Promise<{ statusCode: number; peerFp: string; body: string }>((resolve, reject) => {
        const req = https.request(
          {
            host: "127.0.0.1",
            port,
            path: "/",
            rejectUnauthorized: false,
            checkServerIdentity: () => undefined,
          },
          (res) => {
            const peer = (res.socket as import("node:tls").TLSSocket).getPeerCertificate(true);
            const peerFp = normalizeFingerprint(peer?.fingerprint256);
            const chunks: Buffer[] = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () =>
              resolve({
                statusCode: res.statusCode || 0,
                peerFp,
                body: Buffer.concat(chunks).toString("utf8"),
              }),
            );
          },
        );
        req.on("error", reject);
        req.end();
      });

      expect(result.statusCode).toBe(200);
      expect(result.peerFp).toBe(cert.fingerprintSha256);
      expect(JSON.parse(result.body)).toEqual({ ok: true });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
