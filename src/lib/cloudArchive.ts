export const CLOUD_ARCHIVE_ERRORS: Record<string, string> = {
  not_authorized: "النسخ الاحتياطي السحابي متاح للمالك فقط؛ سجل الدخول بحساب المالك",
  cloud_backup_not_licensed: "ميزة النسخة السحابية غير مفعلة على الترخيص الحالي",
  passphrase_too_short: "كلمة سر النسخة يجب ألا تقل عن 12 حرفًا",
  invalid_password: "كلمة مرور حسابك غير صحيحة",
  passphrase_not_set: "اضبط كلمة سر النسخة السحابية أولًا",
  passphrase_required: "اكتب كلمة سر النسخة السحابية",
  wrong_passphrase: "كلمة سر النسخة غير صحيحة",
  archive_not_found: "لا توجد نسخة سحابية محفوظة بعد",
  archive_too_large: "حجم بيانات المتجر تجاوز الحد المسموح للنسخة السحابية",
  license_inactive: "ترخيص البرنامج غير نشط",
  not_configured: "خدمة السحابة غير مهيأة في هذا الإصدار",
  online_service_unavailable: "تعذر الاتصال بالخدمة؛ تحقق من الإنترنت",
  timeout: "انتهت مهلة الاتصال بالخدمة",
  invalid_archive: "بيانات النسخة السحابية غير صالحة للاستعادة؛ لم يتم تغيير بيانات المتجر",
  incomplete_archive: "النسخة السحابية غير مكتملة؛ لم يتم تغيير بيانات المتجر",
  archive_incompatible: "النسخة تحتوي على بيانات غير متوافقة مع هذا الإصدار؛ حدّث البرنامج قبل الاستعادة",
  branch_activation_required: "النسخة تحتوي على فروع أكثر من المسموح في الترخيص الحالي",
  owner_cannot_be_removed: "حساب المالك الحالي غير موجود في النسخة؛ تعذر استعادتها مع الحفاظ على حساب المالك",
  invalid_password_hash: "بيانات تسجيل الدخول في النسخة غير صالحة للاستعادة",
  restore_in_progress: "توجد عملية نسخ سحابي أو استعادة قيد التنفيذ؛ انتظر انتهاءها ثم أعد المحاولة",
  restore_failed: "تعذر حفظ النسخة المستعادة؛ تم الاحتفاظ ببيانات المتجر السابقة. أعد المحاولة",
};

export function cloudArchiveErrorMessage(error: string, fallback: string): string {
  if (CLOUD_ARCHIVE_ERRORS[error]) return CLOUD_ARCHIVE_ERRORS[error];
  if (/^http_5\d\d$/.test(error)) return "خدمة النسخ السحابي غير متاحة مؤقتًا؛ أعد المحاولة لاحقًا";
  if (error === "http_401" || error === "http_403") return "الخدمة رفضت الوصول إلى النسخة؛ تحقق من حالة الترخيص";
  return fallback;
}
