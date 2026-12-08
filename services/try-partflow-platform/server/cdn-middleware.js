import zlib from "node:zlib";

const COMPRESSIBLE_RE =
  /^(text\/|application\/(javascript|json|xml|manifest\+json)|image\/svg\+xml)/i;

/**
 * Zero-dependency Brotli + Gzip middleware using Node 22 built-in `zlib`.
 * Automatically compresses HTML, JS, CSS, JSON, and SVG payloads (>1 KB)
 * and sets `Vary: Accept-Encoding` so Hostinger CDN caches each variant cleanly.
 */
export function cdnCompressionMiddleware(req, res, next) {
  if (req.method === "HEAD" || req.method === "OPTIONS") return next();
  const accept = String(req.headers["accept-encoding"] || "");
  const encoding = accept.includes("br") ? "br" : accept.includes("gzip") ? "gzip" : null;
  if (!encoding) return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const chunks = [];
  let decided = false;
  let shouldCompress = false;

  function decide() {
    if (decided) return;
    decided = true;
    const ct = String(res.getHeader("Content-Type") || "");
    const alreadyEncoded = Boolean(res.getHeader("Content-Encoding"));
    const isRange = res.statusCode === 206 || Boolean(res.getHeader("Content-Range"));
    shouldCompress = !alreadyEncoded && !isRange && COMPRESSIBLE_RE.test(ct);
  }

  res.write = (chunk, enc, cb) => {
    decide();
    if (!shouldCompress) return origWrite(chunk, enc, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc));
    if (typeof cb === "function") cb();
    return true;
  };

  res.end = (chunk, enc, cb) => {
    decide();
    if (!shouldCompress) return origEnd(chunk, enc, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc));
    const body = Buffer.concat(chunks);
    if (body.length < 1024) {
      return origEnd(body, cb);
    }

    const done = (err, compressed) => {
      if (err || !compressed || compressed.length >= body.length) {
        return origEnd(body, cb);
      }
      res.setHeader("Content-Encoding", encoding);
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Length", String(compressed.length));
      return origEnd(compressed, cb);
    };

    if (encoding === "br") {
      zlib.brotliCompress(
        body,
        { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
        done,
      );
    } else {
      zlib.gzip(body, { level: 6 }, done);
    }
    return res;
  };

  next();
}

/**
 * Sets Hostinger CDN & browser cache headers per file type.
 * - Hashed Vite assets & WebP/SVG media: 1 year immutable (edge-cached globally)
 * - HTML entrypoints: `no-cache` so new deployments reflect immediately
 */
export function setHostingerCdnHeaders(res, filePath) {
  const normalized = String(filePath || "").replace(/\\/g, "/").toLowerCase();
  if (normalized.endsWith(".html")) {
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    return;
  }
  if (
    normalized.includes("/assets/") ||
    normalized.includes("/uploads/") ||
    /\.(webp|svg|png|jpg|jpeg|woff2|woff|mp4|webm|ico)$/i.test(normalized)
  ) {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Vary", "Accept-Encoding");
    return;
  }
  res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
}
