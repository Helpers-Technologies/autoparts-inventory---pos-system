export function translateLanError(code?: string | null): string {
  switch (code) {
    case "not_authorized":
      return "هذه العملية متاحة لصاحب المتجر (المدير) فقط.";
    case "lan_host_not_running":
      return "سيرفر الشبكة المحلية متوقف حاليًا. شغّله أولًا قبل توليد كود الربط.";
    case "lan_port_in_use":
      return "المنفذ المختار مستخدم بالفعل من برنامج آخر. جرّب رقم منفذ آخر (مثل 47846).";
    case "lan_invalid_port":
      return "رقم المنفذ غير صحيح. اختر رقمًا بين 1024 و 65535.";
    case "lan_invalid_pairing_token":
      return "كود الربط غير صالح أو غير مكتمل. انسخ الكود بالكامل (يبدأ بـ PFLAN.).";
    case "lan_pairing_invalid_or_expired":
      return "كود الربط غير صحيح أو انتهت صلاحيته (10 دقائق) أو تم استخدامه مسبقًا.";
    case "lan_pairing_rate_limited":
      return "محاولات ربط كثيرة متتالية. انتظر دقيقة واحدة ثم حاول مجددًا.";
    case "lan_tls_fingerprint_mismatch":
      return "فشل التحقق الأمني من شهادة السيرفر الرئيسي (بصمة TLS غير مطابقة).";
    case "lan_safe_storage_unavailable":
    case "lan_cert_safe_storage_unavailable":
      return "تعذّر فتح التخزين المشفّر على هذا الجهاز. أعد المحاولة من حساب Windows نفسه.";
    case "lan_host_unreachable":
      return "تعذر الوصول إلى الجهاز الرئيسي على الشبكة المحلية. تأكد من تشغيله واتصالك بنفس الشبكة.";
    case "terminal_revoked":
      return "تم إلغاء صلاحية هذا الجهاز من السيرفر الرئيسي. اطلب كود ربط جديد من المدير.";
    case "terminal_branch_mismatch":
      return "هذا الحساب مرتبط بفرع مختلف عن الفرع المخصص لهذه النقطة.";
    case "branch_access_denied":
      return "غير مسموح لهذه النقطة بتنفيذ عمليات على فرع آخر.";
    case "lan_channel_forbidden":
      return "هذه العملية الإدارية متاحة من الجهاز الرئيسي فقط ولا تُنفّذ من الأجهزة الفرعية.";
    case "lan_client_active_disconnect_first":
      return "هذا الجهاز مربوط حاليًا كنقطة بيع فرعية. افصل الارتباط أولًا قبل تشغيله كسيرفر رئيسي.";
    case "lan_host_active_stop_first":
      return "هذا الجهاز يعمل حاليًا كسيرفر رئيسي. أوقف السيرفر أولًا قبل ربطه بجهاز آخر.";
    case "lan_reply_dropped_after_commit":
      return "انقطع الاتصال لحظة تأكيد العملية. أعد المحاولة بأمان ولن يتم تكرار الفاتورة.";
    case "lan_terminal_not_found":
      return "لم يتم العثور على الجهاز المحدد في قائمة الأجهزة المربوطة.";
    default:
      return code ? `تعذر إتمام عملية الشبكة المحلية (${code}).` : "حدث خطأ غير متوقع في اتصال الشبكة المحلية.";
  }
}

export function formatFingerprintShort(fp?: string | null): string {
  const clean = String(fp || "").replace(/[^a-fA-F0-9]/g, "").toUpperCase();
  if (!clean) return "—";
  const pairs = clean.slice(0, 16).match(/.{1,2}/g) || [];
  return `${pairs.join(":")}...${clean.slice(-8)}`;
}
