import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { createDatabase } from "./db.js";
import {
  DEFAULT_TRIAL_QUOTAS,
  generateTrialCode,
  hashPhone,
  mergeHighWater,
  signTrialToken,
  verifyTrialToken,
} from "./trial-signer.js";
import {
  DARTECH_WHATSAPP,
  PARTFLOW_SYSTEM_PROMPT,
  buildWhatsappHandoffUrl,
  matchRelevantVideos,
} from "./knowledge-base.js";
import { notifyNewLead } from "./notifier.js";
import { cdnCompressionMiddleware, setHostingerCdnHeaders } from "./cdn-middleware.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "..", "dist");

// Load local `.env` automatically if present (zero extra dependencies)
(function loadLocalEnv() {
  const envPath = path.resolve(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key && !(key in process.env)) process.env[key] = val;
  }
})();

function normalizeEgyptianPhone(raw) {
  const digits = String(raw || "").replace(/[^\d+]/g, "");
  if (/^01[0125]\d{8}$/.test(digits)) return digits;
  if (/^\+?201[0125]\d{8}$/.test(digits)) return `0${digits.slice(-10)}`;
  return null;
}

function createAdminCookieValue(secret) {
  const payload = Buffer.from(
    JSON.stringify({ sub: "admin", exp: Date.now() + 24 * 60 * 60 * 1000 }),
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyAdminCookie(cookieHeader, secret) {
  if (!cookieHeader) return false;
  const match = cookieHeader.match(/pf_admin_sess=([^;]+)/);
  if (!match) return false;
  const [payload, sig] = match[1].split(".");
  if (!payload || !sig) return false;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed.sub === "admin" && Number(parsed.exp) > Date.now();
  } catch {
    return false;
  }
}

export async function createApp(options = {}) {
  const db = options.db || createDatabase();
  await db.init();

  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors());
  app.use(cdnCompressionMiddleware);
  app.use(express.json({ limit: "256kb" }));

  const adminSecret = process.env.ADMIN_SESSION_SECRET || "dev-only-change-in-hostinger-env";
  const adminUser = process.env.ADMIN_USERNAME || "admin";
  const adminPass = process.env.ADMIN_PASSWORD || "PartFlowAdmin2026!";

  const leadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
  const trialLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false });
  const chatLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 50, standardHeaders: true, legacyHeaders: false });

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      db: db.kind,
      service: "try-partflow-platform",
      aiEnabled: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY),
    });
  });

  // ── 1. Lead Capture & Download Funnel ────────────────────────────────
  const leadSchema = z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(10).max(24),
    email: z.string().trim().email().optional().or(z.literal("")),
    shopName: z.string().trim().min(2).max(160),
    businessType: z.string().trim().max(80).optional(),
    branchesCount: z.string().trim().max(24).optional(),
    deviceType: z.enum(["mobile", "desktop"]).optional(),
    utmSource: z.string().max(120).optional(),
    utmCampaign: z.string().max(120).optional(),
    utmContent: z.string().max(120).optional(),
    websiteHoneypot: z.string().max(0).optional(),
  });

  app.post("/api/leads", leadLimiter, async (req, res) => {
    const parsed = leadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_input", message: "تأكد من كتابة الاسم ورقم الموبايل واسم المحل بشكل صحيح." });
    }
    const cleanPhone = normalizeEgyptianPhone(parsed.data.phone);
    if (!cleanPhone) {
      return res.status(400).json({ ok: false, error: "invalid_phone", message: "من فضلك أدخل رقم موبايل مصري صحيح (مثال: 010xxxxxxxx)." });
    }

    // Reuse existing trial code if the same phone already registered
    let lead = await db.findLeadByPhone(cleanPhone);
    if (!lead) {
      const trialCode = generateTrialCode();
      lead = await db.createLead({
        ...parsed.data,
        phone: cleanPhone,
        email: parsed.data.email || null,
        trialCode,
      });
      void notifyNewLead(lead, { source: "download_form" });
    }

    const downloadUrl = `/api/download/latest?code=${encodeURIComponent(lead.trialCode)}`;
    const mobileWhatsappUrl = `https://wa.me/${DARTECH_WHATSAPP}?text=${encodeURIComponent(
      `السلام عليكم — سجلت لتجربة PartFlow 11.0 من الموبايل\nالاسم: ${lead.name}\nالمحل: ${lead.shopName}\nكود التجربة: ${lead.trialCode}\nابعتلي رابط تحميل النسخة للكمبيوتر`,
    )}`;

    return res.json({
      ok: true,
      trialCode: lead.trialCode,
      downloadUrl,
      mobileWhatsappUrl,
    });
  });

  app.get("/api/download/latest", async (req, res) => {
    const code = String(req.query.code || "").trim().toUpperCase();
    if (code) await db.markLeadDownloaded(code);

    // 1. Check external CDN / GitHub Release / direct download URL first
    const target = String(process.env.DOWNLOAD_EXE_URL || process.env.DOWNLOAD_INSTALLER_URL || "").trim();
    if (target && /^https?:\/\//i.test(target) && !target.includes("try-partflow.dartecheg.com/downloads/")) {
      return res.redirect(302, target);
    }

    // 2. Check persistent `data/downloads/` (survives Hostinger redeploys) then `public/downloads/`
    const candidateDirs = [
      path.resolve(__dirname, "..", "data", "downloads"),
      path.resolve(__dirname, "..", "public", "downloads"),
    ];
    for (const dir of candidateDirs) {
      if (!fs.existsSync(dir)) continue;
      const exact = path.join(dir, "PartFlow-11.0.0-Setup.exe");
      if (fs.existsSync(exact)) {
        return res.download(exact, "PartFlow-Setup.exe");
      }
      const anyExe = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith(".exe"));
      if (anyExe) {
        return res.download(path.join(dir, anyExe), "PartFlow-Setup.exe");
      }
    }

    const safeCode = code.replace(/[^A-Z0-9-]/g, "");
    return res
      .status(503)
      .setHeader("Content-Type", "text/html; charset=utf-8")
      .send(
        `<!doctype html><html lang="ar" dir="rtl"><body style="font-family:sans-serif;background:#041430;color:#fff;display:grid;place-items:center;min-height:100vh;padding:24px;text-align:center"><div style="max-width:460px"><h2>ملف التثبيت بيتحدّث دلوقتي</h2><p style="color:#b4d2ff;line-height:1.7">كود تجربتك محفوظ (${safeCode || "جاهز"}). تواصل معانا على واتساب نبعتلك رابط التحميل المباشر في ثانية:</p><p style="margin-top:20px"><a href="https://wa.me/${DARTECH_WHATSAPP}?text=${encodeURIComponent(`السلام عليكم — كود التجربة بتاعي ${safeCode} ومحتاج رابط تحميل PartFlow`)}" style="display:inline-block;background:#10b981;color:#020617;padding:12px 24px;border-radius:12px;font-weight:800;text-decoration:none">استلم الرابط على واتساب</a></p></div></body></html>`,
      );
  });

  // ── 2. Trial Activation & Anti-Reinstall Server ──────────────────────
  const activateSchema = z.object({
    trialCode: z.string().trim().min(4).max(64).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(10).max(24).optional(),
    shopName: z.string().trim().min(2).max(160).optional(),
    businessType: z.string().trim().max(80).optional(),
    email: z.string().trim().optional(),
    machineCode: z.string().min(4).max(120),
    machineHash: z.string().length(64),
    stableCoreHash: z.string().length(64),
    isVirtualMachine: z.boolean().optional(),
    appVersion: z.string().max(32).optional(),
  });

  app.post("/api/trial/activate", trialLimiter, async (req, res) => {
    const parsed = activateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "بيانات تفعيل التجربة غير مكتملة." });
    }
    const { machineHash, stableCoreHash, isVirtualMachine } = parsed.data;
    const ip = req.ip || "";

    // Step A: Check if THIS hardware already claimed a trial (Anti-Reinstall Defense!)
    const existing = await db.findTrialByStableCore(stableCoreHash);
    if (existing) {
      const cap = Number(existing.quotas?.salesInvoices || 30) + Number(existing.bonusSales || 0);
      const used = Number(existing.highWater?.salesInvoices || 0);
      if (existing.status === "blocked") {
        return res.status(403).json({ ok: false, error: "trial_blocked", message: "تم إيقاف التجربة لهذا الجهاز من الإدارة. تواصل معنا على 01118445625." });
      }
      if (existing.status === "exhausted" || used >= cap) {
        await db.logTrialEvent({ trialId: existing.trialId, eventType: "reinstall_blocked", payload: { used, cap }, ipAddress: ip });
        return res.status(409).json({
          ok: false,
          error: "trial_already_used",
          message: "تم استخدام التجربة المجانية بالكامل على هذا الجهاز سابقًا. تواصل معنا على واتساب 01118445625 لتفعيل نسختك الكاملة.",
        });
      }
      // Honest mid-trial reinstall: re-issue signed token WITH authoritative serverHighWater!
      const token = signTrialToken({
        trialId: existing.trialId,
        purpose: "partflow_trial",
        trialCode: existing.trialCode,
        machineHash,
        stableCoreHash,
        leadPhoneHash: existing.leadPhoneHash || undefined,
        quotas: existing.quotas,
        issuedAt: existing.issuedAt,
        expiresAt: existing.expiresAt,
      });
      await db.logTrialEvent({ trialId: existing.trialId, eventType: "reinstall_resumed", payload: { used }, ipAddress: ip });
      return res.json({
        ok: true,
        token,
        status: existing.status,
        serverHighWater: existing.highWater,
        bonusSales: existing.bonusSales || 0,
      });
    }

    // Step B: Resolve or create Lead
    let lead = null;
    if (parsed.data.trialCode) {
      lead = await db.findLeadByTrialCode(parsed.data.trialCode.toUpperCase());
      if (!lead) {
        return res.status(404).json({ ok: false, error: "invalid_trial_code", message: "كود التجربة غير صحيح — تأكد منه أو سجّل بالاسم ورقم الواتساب." });
      }
    } else if (parsed.data.name && parsed.data.phone && parsed.data.shopName) {
      const cleanPhone = normalizeEgyptianPhone(parsed.data.phone);
      if (!cleanPhone) {
        return res.status(400).json({ ok: false, error: "invalid_phone", message: "أدخل رقم موبايل مصري صحيح (010 / 011 / 012 / 015)." });
      }
      lead = await db.findLeadByPhone(cleanPhone);
      if (!lead) {
        lead = await db.createLead({
          name: parsed.data.name,
          phone: cleanPhone,
          email: parsed.data.email || null,
          shopName: parsed.data.shopName,
          businessType: parsed.data.businessType || "قطع غيار سيارات",
          deviceType: "desktop",
          trialCode: generateTrialCode(),
        });
      }
    } else {
      return res.status(400).json({ ok: false, error: "registration_required", message: "أدخل كود التجربة أو اكتب الاسم ورقم الواتساب واسم المحل." });
    }

    // Step C: VM defense — one trial per phone number on Virtual Machines
    const phoneHash = hashPhone(lead.phone);
    if (isVirtualMachine) {
      const existingPhoneTrial = await db.findTrialByPhoneHash(phoneHash);
      if (existingPhoneTrial) {
        return res.status(409).json({
          ok: false,
          error: "vm_phone_already_used",
          message: "تم استخدام هذا الرقم بالفعل لتجربة سابقة. تواصل مع المبيعات على 01118445625.",
        });
      }
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
    const trialId = `TRL-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    const trialRecord = {
      trialId,
      trialCode: lead.trialCode,
      machineHash,
      stableCoreHash,
      leadPhoneHash: phoneHash,
      isVirtualMachine: Boolean(isVirtualMachine),
      status: "active",
      quotas: { ...DEFAULT_TRIAL_QUOTAS },
      highWater: { salesInvoices: 0, products: 0, purchaseInvoices: 0, parties: 0, returns: 0, quotations: 0 },
      bonusSales: 0,
      previewTier: "pro",
      tourCompleted: false,
      tamperDetected: false,
      issuedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastSeenAt: now.toISOString(),
    };
    await db.createTrial(trialRecord);
    await db.logTrialEvent({ trialId, eventType: "activated", payload: { appVersion: parsed.data.appVersion, isVirtualMachine }, ipAddress: ip });

    const token = signTrialToken({
      trialId,
      purpose: "partflow_trial",
      trialCode: lead.trialCode,
      machineHash,
      stableCoreHash,
      leadPhoneHash: phoneHash,
      quotas: trialRecord.quotas,
      issuedAt: trialRecord.issuedAt,
      expiresAt: trialRecord.expiresAt,
    });

    return res.json({
      ok: true,
      token,
      status: "active",
      serverHighWater: trialRecord.highWater,
      bonusSales: 0,
    });
  });

  // ── 3. Silent Trial Heartbeat ────────────────────────────────────────
  app.post("/api/trial/heartbeat", trialLimiter, async (req, res) => {
    try {
      const { token, eventType, highWaterUsage, previewTier, tourCompleted, tamperDetected } = req.body || {};
      const decoded = verifyTrialToken(token);
      const record = await db.findTrialById(decoded.trialId);
      if (!record) return res.status(404).json({ ok: false, error: "trial_not_found" });

      const merged = mergeHighWater(record.highWater, highWaterUsage);
      const effectiveCap =
        Number(record.quotas?.salesInvoices || 30) +
        Number(record.bonusSales || 0) +
        (tourCompleted || record.tourCompleted ? 5 : 0);

      let nextStatus = record.status;
      if (eventType === "converted") {
        nextStatus = "converted";
      } else if (record.status !== "blocked" && merged.salesInvoices >= effectiveCap) {
        nextStatus = "exhausted";
      }

      const updated = await db.updateTrial(record.trialId, {
        highWater: merged,
        status: nextStatus,
        previewTier: previewTier || record.previewTier,
        tourCompleted: Boolean(record.tourCompleted || tourCompleted),
        tamperDetected: Boolean(record.tamperDetected || tamperDetected),
      });

      await db.logTrialEvent({
        trialId: record.trialId,
        eventType: String(eventType || "heartbeat").slice(0, 40),
        payload: { highWater: merged, previewTier, tamperDetected },
        ipAddress: req.ip || "",
      });

      return res.json({
        ok: true,
        status: updated.status,
        serverHighWater: updated.highWater,
        bonusSales: updated.bonusSales || 0,
      });
    } catch {
      return res.status(401).json({ ok: false, error: "invalid_token" });
    }
  });

  // ── 4. Public Video Library & Gemini Video-Aware AI Sales Chatbot ────
  app.get("/api/public/videos", async (_req, res) => {
    const videos = await db.listVideos(true);
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    res.json({ ok: true, videos });
  });

  app.post("/api/chat", chatLimiter, async (req, res) => {
    const message = String(req.body?.message || "").trim();
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    const sessionId = String(req.body?.sessionId || "").slice(0, 64);
    const language = req.body?.language === "en" ? "en" : "ar";
    const isEnglishChat =
      language === "en" || (/^[A-Za-z0-9\s.,?!'"-]+$/.test(message) && !/[\u0600-\u06FF]/.test(message));
    const langHint = isEnglishChat
      ? "\n\n[LANGUAGE RULE: Respond in crisp, friendly, persuasive business English using EGP currency, max 2-4 concise lines.]"
      : "";

    if (!message || message.length > 600) {
      return res.status(400).json({ ok: false, message: "اكتب سؤالك عن PartFlow (بحد أقصى 600 حرف)." });
    }

    const videos = await db.listVideos(true);
    const matchedVideos = matchRelevantVideos(message, videos);
    const suggestedTier = matchedVideos[0]?.planTier || "pro";
    let reply = "";

    // In-chat Lead Capture: validate exact 11-digit Egyptian mobile number!
    let capturedLead = null;
    let invalidPhoneDetected = false;
    const digitsOnlyRuns = message.match(/\+?\d[\d\s-]{7,14}\d/g) || [];
    for (const run of digitsOnlyRuns) {
      const normalized = normalizeEgyptianPhone(run);
      if (normalized) {
        let lead = await db.findLeadByPhone(normalized);
        if (!lead) {
          lead = await db.createLead({
            name: "عميل من الشات الذكي",
            phone: normalized,
            email: null,
            shopName: "استفسار مبيعات عبر الشات",
            businessType: "قطع غيار سيارات",
            deviceType: "desktop",
            utmSource: "ai-chat-closer",
            utmCampaign: suggestedTier,
            trialCode: generateTrialCode(),
          });
          void notifyNewLead(lead, { source: "ai_chat" });
        }
        capturedLead = {
          phone: normalized,
          trialCode: lead.trialCode,
          downloadUrl: `/api/download/latest?code=${encodeURIComponent(lead.trialCode)}`,
          directWhatsappUrl: `https://wa.me/${DARTECH_WHATSAPP}?text=${encodeURIComponent(
            `السلام عليكم — سجلت رقمي (${normalized}) في شات PartFlow\nكود التجربة: ${lead.trialCode}\nابعتولي رابط التحميل`,
          )}`,
        };
        break;
      } else {
        const cleanDigits = run.replace(/\D/g, "");
        if (cleanDigits.startsWith("01") || cleanDigits.startsWith("201")) {
          invalidPhoneDetected = true;
        }
      }
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY;
    const hasAutoWhatsapp = Boolean(process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
    const leadHint = capturedLead
      ? hasAutoWhatsapp
        ? `\n\n[معلومة داخلية: تم تسجيل رقم العميل الصحيح (${capturedLead.phone}) وإرسال رسالة واتساب تلقائية له، وكود تجربته هو ${capturedLead.trialCode}. اشكره باختصار واعرض له كود التجربة.]`
        : `\n\n[معلومة داخلية: تم حفظ رقم العميل (${capturedLead.phone}) في نظام مبيعات دار تيك وكود تجربته المجانية هو ${capturedLead.trialCode}. اشكره باختصار، اعرض له الكود ${capturedLead.trialCode}، وقوله يضغط زر التحميل أو زر الواتساب اللي ظهر تحت الرسالة فورًا للاستلام السريع — وماتقولش "اتبعتلك دلوقتي على الواتساب" لأن فريق المبيعات هيكلمه بنفسه.]`
      : invalidPhoneDetected
        ? `\n\n[معلومة داخلية مهمة جدًا: الرقم اللي كتبه العميل غير مكتمل أو غلط (رقم الموبايل المصري لازم يكون 11 رقم بيبدأ بـ 010 أو 011 أو 012 أو 015). ممنوع تقول "تم تسجيل رقمك"! نبّهه بلطف يراجع الرقم ويكتبه 11 رقم كامل عشان نسجله ونطلعله كود التجربة فورًا.]`
        : "";
    const videoHint =
      matchedVideos.length > 0
        ? `\n\n[فيديوهات متاحة سيراها العميل أسفل ردك تلقائيًا: ${matchedVideos.map((v) => v.titleAr).join(" | ")} — أشر لها باختصار.]`
        : "";
    const conversationText = [
      ...history.map((h) => `${h.role === "user" ? "العميل" : "المساعد"}: ${String(h.text || "").slice(0, 400)}`),
      `العميل: ${message}`,
    ].join("\n");

    if (apiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey });
        const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
        const response = await ai.models.generateContent({
          model,
          contents: `${conversationText}${videoHint}${leadHint}${langHint}`,
          config: {
            systemInstruction: PARTFLOW_SYSTEM_PROMPT,
            temperature: 0.25,
            maxOutputTokens: 210,
          },
        });
        reply = response.text?.trim() || "";
      } catch (err) {
        console.error("[chat/gemini]", err?.message || err);
      }
    }

    if (!reply && groqKey) {
      try {
        const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
            temperature: 0.25,
            max_tokens: 210,
            messages: [
              { role: "system", content: PARTFLOW_SYSTEM_PROMPT },
              ...history.map((h) => ({
                role: h.role === "user" ? "user" : "assistant",
                content: String(h.text || "").slice(0, 400),
              })),
              { role: "user", content: `${message}${videoHint}${leadHint}${langHint}` },
            ],
          }),
          signal: AbortSignal.timeout(10000),
        });
        const groqData = await groqRes.json().catch(() => null);
        reply = groqData?.choices?.[0]?.message?.content?.trim() || "";
      } catch (err) {
        console.error("[chat/groq]", err?.message || err);
      }
    }

    if (!reply) {
      // Concise grounded fallback when AI is unavailable
      reply = isEnglishChat
        ? "Welcome to PartFlow by DarTech! Offline-first auto-parts OS starting at 4,900 EGP/yr (or 11,900 EGP lifetime). Would you like to download the free trial or ask about a specific feature?"
        : "أهلًا بيك في PartFlow من دار تيك! النظام شغال أوفلاين لمحلات قطع الغيار والباقات بتبدأ من 4,900 ج.م/سنة (أو 11,900 مدى الحياة).\nتحب تحمل النسخة التجريبية المجانية ولا تسألني عن ميزة معينة؟";
    }

    // Normalize list markers (* item -> • item) and clean stray unmatched asterisks
    reply = reply
      .replace(/^\s*\*\s+/gm, "• ")
      .replace(/^\s*-\s+/gm, "• ")
      .replace(/\*{3,}/g, "**");

    await db.logChat({ sessionId, userMessage: message, botReply: reply, suggestedTier });

    return res.json({
      ok: true,
      reply,
      videos: matchedVideos,
      suggestedTier,
      capturedLead,
      whatsappUrl: buildWhatsappHandoffUrl(message, suggestedTier),
    });
  });

  // ── 5. Mini Sales CRM (/api/admin/*) ─────────────────────────────────
  function requireAdmin(req, res, next) {
    if (!verifyAdminCookie(req.headers.cookie, adminSecret)) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    return next();
  }

  app.post("/api/admin/login", leadLimiter, (req, res) => {
    const { username, password } = req.body || {};
    if (username !== adminUser || password !== adminPass) {
      return res.status(401).json({ ok: false, message: "بيانات الدخول غير صحيحة" });
    }
    const cookieVal = createAdminCookieValue(adminSecret);
    res.setHeader(
      "Set-Cookie",
      `pf_admin_sess=${cookieVal}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
    );
    return res.json({ ok: true });
  });

  app.post("/api/admin/logout", (_req, res) => {
    res.setHeader("Set-Cookie", "pf_admin_sess=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
    return res.json({ ok: true });
  });

  app.get("/api/admin/overview", requireAdmin, async (_req, res) => {
    const overview = await db.getAdminOverview();
    return res.json({ ok: true, ...overview });
  });

  app.post("/api/admin/trials/:trialId/action", requireAdmin, async (req, res) => {
    const { trialId } = req.params;
    const { action, extraSales } = req.body || {};
    const record = await db.findTrialById(trialId);
    if (!record) return res.status(404).json({ ok: false, error: "not_found" });

    if (action === "block") {
      await db.updateTrial(trialId, { status: "blocked" });
    } else if (action === "unblock") {
      await db.updateTrial(trialId, { status: "active" });
    } else if (action === "extend") {
      const add = Math.max(5, Math.min(100, Number(extraSales) || 15));
      await db.updateTrial(trialId, { status: "active", bonusSales: Number(record.bonusSales || 0) + add });
    } else {
      return res.status(400).json({ ok: false, error: "unknown_action" });
    }
    return res.json({ ok: true, trial: await db.findTrialById(trialId) });
  });

  app.post("/api/admin/videos", requireAdmin, async (req, res) => {
    const v = req.body || {};
    if (!v.titleAr) return res.status(400).json({ ok: false, message: "عنوان الفيديو مطلوب" });
    const saved = await db.upsertVideo(v);
    return res.json({ ok: true, video: saved });
  });

  app.delete("/api/admin/videos/:id", requireAdmin, async (req, res) => {
    await db.deleteVideo(req.params.id);
    return res.json({ ok: true });
  });

  // ── 5b. CDN-Optimized Media Upload Endpoint (Images WebP + MP4/WebM) ──
  const UPLOADS_DIR = path.resolve(__dirname, "..", "data", "uploads");
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  const ALLOWED_UPLOAD_MIME = {
    "image/webp": "webp",
    "image/jpeg": "jpg",
    "image/png": "png",
    "video/mp4": "mp4",
    "video/webm": "webm",
  };

  app.post(
    "/api/admin/upload-media",
    requireAdmin,
    express.raw({ type: Object.keys(ALLOWED_UPLOAD_MIME), limit: "25mb" }),
    (req, res) => {
      const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      const ext = ALLOWED_UPLOAD_MIME[mime];
      if (!ext) {
        return res.status(400).json({ ok: false, message: "صيغة الملف غير مدعومة (WebP / JPG / PNG / MP4 / WebM فقط)" });
      }
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        return res.status(400).json({ ok: false, message: "الملف فارغ" });
      }
      const kind = mime.startsWith("video/") ? "vid" : "img";
      const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 14);
      const filename = `${kind}-${hash}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);

      const cdnBase = String(process.env.CDN_BASE_URL || "").replace(/\/+$/, "");
      const url = cdnBase ? `${cdnBase}/uploads/${filename}` : `/uploads/${filename}`;
      return res.json({
        ok: true,
        url,
        filename,
        mime,
        sizeBytes: buf.length,
      });
    },
  );

  // ── 6. Serve CDN-Cached Uploads, Downloads & Built React SPA ─────────
  app.use(
    "/uploads",
    express.static(UPLOADS_DIR, {
      etag: true,
      lastModified: true,
      maxAge: "365d",
      immutable: true,
      acceptRanges: true,
      setHeaders: setHostingerCdnHeaders,
    }),
  );

  const PUBLIC_DOWNLOADS_DIR = path.resolve(__dirname, "..", "public", "downloads");
  if (fs.existsSync(PUBLIC_DOWNLOADS_DIR)) {
    app.use("/downloads", express.static(PUBLIC_DOWNLOADS_DIR));
  }
  app.use("/downloads", (_req, res) => {
    res.status(404).json({ ok: false, error: "installer_not_uploaded_yet" });
  });
  if (fs.existsSync(DIST_DIR)) {
    app.use(
      express.static(DIST_DIR, {
        etag: true,
        lastModified: true,
        setHeaders: setHostingerCdnHeaders,
      }),
    );
    app.get("*", (req, res) => {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      const indexPath = path.join(DIST_DIR, "index.html");
      if (req.path === "/en" || req.path.startsWith("/en/")) {
        try {
          const baseOrigin = String(process.env.PUBLIC_SITE_URL || "https://try-partflow.dartecheg.com").replace(/\/+$/, "");
          const html = fs
            .readFileSync(indexPath, "utf8")
            .replace(/<html lang="ar" dir="rtl"/, '<html lang="en" dir="ltr"')
            .replace(/<title>[^<]*<\/title>/, "<title>PartFlow by DarTech | Auto Parts, Under Control.</title>")
            .replace(
              /content="https:\/\/try-partflow\.dartecheg\.com\/brand\/og-preview\.jpg"/g,
              `content="${baseOrigin}/brand/og-preview-en.jpg"`,
            )
            .replace(
              /property="og:url" content="[^"]*"/,
              `property="og:url" content="${baseOrigin}/en"`,
            )
            .replace(
              /property="og:locale" content="ar_EG"/,
              'property="og:locale" content="en_US"',
            )
            .replace(
              /(property="og:title"|name="twitter:title") content="[^"]*"/g,
              '$1 content="PartFlow by DarTech | Auto Parts, Under Control."',
            )
            .replace(
              /(property="og:description"|name="twitter:description") content="[^"]*"/g,
              '$1 content="Offline Windows operating system for auto-parts shops — fast barcode POS, 352+ car brands catalog, credit & checkbook tracking, and dead-stock alerts. Try free."',
            );
          res.type("html").send(html);
          return;
        } catch {
          // Fall back to standard index.html
        }
      }
      res.sendFile(indexPath);
    });
  }

  return { app, db };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = "0.0.0.0";
  createApp().then(({ app }) => {
    app.listen(port, host, () => {
      console.log(`[try-partflow-platform] listening on http://${host}:${port}`);
    });
  });
}
