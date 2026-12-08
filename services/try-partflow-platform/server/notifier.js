/**
 * Automated Outbound Lead Notifications for try-partflow.dartecheg.com.
 *
 * Supports 3 optional channels configured via `.env` (zero extra dependencies):
 *  1. Meta WhatsApp Cloud API (`WHATSAPP_CLOUD_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`):
 *     Sends an automated WhatsApp message directly to the CUSTOMER's WhatsApp!
 *  2. Telegram Instant Sales Alert (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` — 100% free):
 *     Pings your phone in <1s whenever a new Lead registers or drops their phone in chat,
 *     with a 1-tap `wa.me` link pre-filled with their Trial Code.
 *  3. Custom Webhook (`LEAD_WEBHOOK_URL` — works with n8n / Make / Zapier / UltraMsg / CallMeBot).
 */

export async function notifyNewLead(lead, context = {}) {
  const tasks = [];
  const intlPhone = `2${String(lead.phone || "").replace(/^0/, "")}`;
  const downloadUrl =
    process.env.DOWNLOAD_EXE_URL || "https://try-partflow.dartecheg.com/downloads/PartFlow-11.0.0-Setup.exe";

  // 1. Official Meta WhatsApp Cloud API -> sends directly to the Customer!
  if (process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
    const bodyText =
      `أهلًا بك في PartFlow 11.0 من دار تيك (DarTech) 👋\n` +
      `كود التجربة المجانية الخاص بك: ${lead.trialCode}\n` +
      `رابط تحميل النسخة للكمبيوتر (Windows):\n${downloadUrl}\n\n` +
      `لو محتاج أي مساعدة في التثبيت أو نقل بياناتك من برنامجك القديم أو Excel، رد علينا هنا فورًا!`;

    tasks.push(
      fetch(
        `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: intlPhone,
            type: "text",
            text: { body: bodyText },
          }),
          signal: AbortSignal.timeout(10000),
        },
      ).catch((err) => console.error("[notify/whatsapp-cloud]", err?.message || err)),
    );
  }

  // 2. Telegram Instant Alert to Sales Team (100% Free!)
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
    const replyWa = `https://wa.me/${intlPhone}?text=${encodeURIComponent(
      `أهلًا بك يا فندم في PartFlow 11.0 (DarTech) 👋\nكود التجربة المجانية بتاعك: ${lead.trialCode}\nرابط التحميل للكمبيوتر:\n${downloadUrl}`,
    )}`;
    const tgText =
      `🔥 Lead جديد على PartFlow!\n` +
      `• المصدر: ${lead.utmSource || context.source || "website"}\n` +
      `• الاسم: ${lead.name}\n` +
      `• المحل: ${lead.shopName}\n` +
      `• الموبايل: ${lead.phone}\n` +
      `• كود التجربة: ${lead.trialCode}\n` +
      `• افتح واتساب العميل فورًا:\n${replyWa}`;

    tasks.push(
      fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID,
          text: tgText,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      }).catch((err) => console.error("[notify/telegram]", err?.message || err)),
    );
  }

  // 3. Generic Webhook (n8n / Make / UltraMsg / CallMeBot / custom WhatsApp gateway)
  if (process.env.LEAD_WEBHOOK_URL) {
    tasks.push(
      fetch(process.env.LEAD_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "partflow_new_lead",
          lead,
          intlPhone,
          downloadUrl,
          source: context.source || "website",
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(8000),
      }).catch((err) => console.error("[notify/webhook]", err?.message || err)),
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}
