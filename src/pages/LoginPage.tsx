import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  AlertTriangle,
  CarFront,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  UserRound,
  Wifi,
  X,
} from "lucide-react";
import { translateLanError } from "../features/lan/lanErrors";
import type { LanStatusSnapshot } from "../types/desktop";
import { useAuth } from "../store/AuthContext";
import { Button } from "../components/ui/Button";
import { Field, Input } from "../components/ui/Input";
import { useToast } from "../components/ui/Toast";
import type { LoginResult } from "../types";
import sportHeroBackground from "../assets/autoparts-sport-hero-v1.webp";
import { OtpQrCode } from "../components/security/OtpQrCode";
import { downloadRecoveryCodes } from "../lib/recoveryCodes";

export function LoginPage() {
  const { login, verifySecondFactor, resumeDesktopSession } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportCode, setSupportCode] = useState("");
  const [supportUsername, setSupportUsername] = useState("");
  const [supportPassword, setSupportPassword] = useState("");
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [supportCodeRequesting, setSupportCodeRequesting] = useState(false);
  const [machineCode, setMachineCode] = useState("");
  const [lockRemaining, setLockRemaining] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [mfaDialogMode, setMfaDialogMode] = useState<"factor" | "enrollment" | "codes" | null>(null);
  const [mfaChallengeId, setMfaChallengeId] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaManualKey, setMfaManualKey] = useState("");
  const [mfaOtpAuthUri, setMfaOtpAuthUri] = useState("");
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState<string[]>([]);
  const [mfaCodesConfirmed, setMfaCodesConfirmed] = useState(false);
  const [mfaError, setMfaError] = useState("");
  const [mfaSubmitting, setMfaSubmitting] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryStage, setRecoveryStage] = useState<"code" | "password">("code");
  const [recoveryMethod, setRecoveryMethod] = useState<"totp" | "backup">("totp");
  const [recoveryUsername, setRecoveryUsername] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryChallengeId, setRecoveryChallengeId] = useState("");
  const [recoveredUsername, setRecoveredUsername] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryPasswordConfirm, setRecoveryPasswordConfirm] = useState("");
  const [resetMfaDuringRecovery, setResetMfaDuringRecovery] = useState(true);
  const [recoveryError, setRecoveryError] = useState("");
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);
  const [lanStatus, setLanStatus] = useState<LanStatusSnapshot | null>(null);
  const [lanPairOpen, setLanPairOpen] = useState(false);
  const [lanTokenInput, setLanTokenInput] = useState("");
  const [lanLabelInput, setLanLabelInput] = useState("");
  const [lanPairing, setLanPairing] = useState(false);
  const submitInFlight = useRef(false);

  useEffect(() => {
    const lan = window.desktopAPI?.lan;
    if (!lan) return;
    let active = true;
    void lan.getStatus().then((snap) => {
      if (active && snap) setLanStatus(snap);
    }).catch(() => {});
    const unsub = lan.onStatusChanged?.((snap) => {
      if (active && snap) setLanStatus(snap);
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  async function handleQuickLanPair() {
    const lan = window.desktopAPI?.lan;
    if (!lan || !lanTokenInput.trim()) return;
    setLanPairing(true);
    try {
      const res = await lan.pairTerminal({
        pairingToken: lanTokenInput.trim(),
        label: lanLabelInput.trim() || undefined,
      });
      if (!res.ok) {
        toast.error("فشل ربط الجهاز", translateLanError(res.error));
        return;
      }
      setLanStatus(res);
      setLanPairOpen(false);
      setLanTokenInput("");
      toast.success("تم ربط الجهاز بالسيرفر الرئيسي", "يمكنك الآن تسجيل الدخول بحسابك على السيرفر.");
    } catch (err) {
      toast.error("فشل ربط الجهاز", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setLanPairing(false);
    }
  }

  useEffect(() => {
    if (lockRemaining <= 0) return;
    const timer = window.setInterval(() => {
      setLockRemaining((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockRemaining]);

  useEffect(() => {
    if (!supportOpen || !window.desktopAPI?.license || machineCode) return;
    void window.desktopAPI.license.getMachineCode().then(setMachineCode).catch(() => {
      setMachineCode("");
    });
  }, [supportOpen, machineCode]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitInFlight.current) return;
    if (!username.trim()) return;
    if (lockRemaining > 0) {
      toast.error("الحساب مقفول مؤقتاً", `حاول مرة أخرى بعد ${lockRemaining} ثانية`);
      return;
    }
    submitInFlight.current = true;
    setSubmitting(true);

    let result: LoginResult = { ok: false, error: "invalid_credentials" };
    try {
      result = await login(username.trim(), password);
    } catch {
      // ignore
    }

    if (result.requiresSecondFactor && result.challengeId) {
      setMfaChallengeId(result.challengeId);
      setMfaCode("");
      setMfaError("");
      setMfaDialogMode("factor");
      submitInFlight.current = false;
      setSubmitting(false);
      return;
    }

    if (
      result.requiresMfaEnrollment &&
      result.challengeId &&
      result.manualKey &&
      result.otpauthUri
    ) {
      setMfaChallengeId(result.challengeId);
      setMfaManualKey(result.manualKey);
      setMfaOtpAuthUri(result.otpauthUri);
      setMfaCode("");
      setMfaError("");
      setMfaDialogMode("enrollment");
      submitInFlight.current = false;
      setSubmitting(false);
      return;
    }

    if (result.ok) {
      toast.success("تم تسجيل الدخول", "مرحباً بك في النظام");
      navigate("/", { replace: true });
      return;
    }

    if (result.error === "rate_limited") {
      const seconds = result.remainSeconds ?? 60;
      setLockRemaining(seconds);
      toast.error("تم قفل الحساب مؤقتاً", `محاولات فاشلة كثيرة. حاول مرة أخرى بعد ${seconds} ثانية.`);
    } else if (
      result.error === "terminal_branch_mismatch" ||
      result.error === "terminal_revoked" ||
      result.error === "lan_host_unreachable" ||
      result.error === "lan_tls_fingerprint_mismatch"
    ) {
      toast.error("تعذر تسجيل الدخول عبر الشبكة المحلية", translateLanError(result.error));
    } else {
      const attemptsText =
        result.attemptsRemaining !== undefined
          ? `المتبقي قبل القفل: ${result.attemptsRemaining} محاولات.`
          : "بعد 5 محاولات فاشلة سيتم قفل الحساب لمدة دقيقة.";
      toast.error("فشل تسجيل الدخول", `اسم الدخول أو كلمة المرور غير صحيحة. ${attemptsText}`);
    }
    submitInFlight.current = false;
    setSubmitting(false);
  }

  function closeMfaDialog() {
    if (mfaSubmitting) return;
    if (mfaDialogMode === "codes" && !mfaCodesConfirmed) {
      toast.warning("احفظ الأكواد الاحتياطية أولاً", "لن تظهر هذه الأكواد مرة أخرى.");
      return;
    }
    setMfaDialogMode(null);
    setMfaChallengeId("");
    setMfaCode("");
    setMfaManualKey("");
    setMfaOtpAuthUri("");
    setMfaRecoveryCodes([]);
    setMfaCodesConfirmed(false);
    setMfaError("");
  }

  async function submitSecondFactor() {
    if (!mfaChallengeId || !mfaCode.trim()) {
      setMfaError("أدخل رمز Authenticator أو أحد الأكواد الاحتياطية.");
      return;
    }
    setMfaSubmitting(true);
    setMfaError("");
    try {
      const result = await verifySecondFactor(mfaChallengeId, mfaCode.trim());
      if (result.ok) {
        toast.success("تم تسجيل الدخول", "تم التحقق من المصادقة الثنائية بنجاح");
        navigate("/", { replace: true });
        return;
      }
      const messages: Record<string, string> = {
        invalid_code: "الرمز غير صحيح أو الكود الاحتياطي مستخدم من قبل.",
        code_reused: "تم استخدام هذا الرمز بالفعل. انتظر الرمز التالي.",
        challenge_expired: "انتهت مهلة التحقق. ارجع وسجّل الدخول من جديد.",
        invalid_challenge: "جلسة التحقق غير صالحة. ارجع وسجّل الدخول من جديد.",
        rate_limited: "محاولات كثيرة غير صحيحة. ابدأ تسجيل الدخول من جديد لاحقًا.",
      };
      setMfaError(messages[result.error ?? ""] ?? "تعذر التحقق من الرمز.");
    } catch {
      setMfaError("تعذر التحقق من الرمز. حاول مرة أخرى.");
    } finally {
      setMfaSubmitting(false);
    }
  }

  async function confirmRequiredMfaEnrollment() {
    if (!window.desktopAPI?.mfa || !mfaChallengeId || !/^\d{6}$/.test(mfaCode.trim())) {
      setMfaError("اكتب رمزًا صحيحًا مكونًا من 6 أرقام.");
      return;
    }
    setMfaSubmitting(true);
    setMfaError("");
    try {
      const result = await window.desktopAPI.mfa.confirmEnrollment(mfaChallengeId, mfaCode.trim());
      if (!result.ok || !result.recoveryCodes?.length || !result.loginCompleted) {
        setMfaError(
          result.error === "challenge_expired"
            ? "انتهت مهلة الإعداد. سجّل الدخول وابدأ مرة أخرى."
            : result.error === "rate_limited"
              ? "محاولات كثيرة غير صحيحة. انتظر قليلًا ثم سجّل الدخول من جديد."
            : "الرمز غير صحيح. تأكد من وقت الجهاز وحاول بالرمز الحالي."
        );
        return;
      }
      setMfaRecoveryCodes(result.recoveryCodes);
      setMfaCode("");
      setMfaDialogMode("codes");
    } catch {
      setMfaError("تعذر إكمال إعداد المصادقة الثنائية.");
    } finally {
      setMfaSubmitting(false);
    }
  }

  async function finishRequiredMfaLogin() {
    if (!mfaCodesConfirmed) {
      toast.warning("أكد حفظ الأكواد الاحتياطية قبل المتابعة");
      return;
    }
    setMfaSubmitting(true);
    const result = await resumeDesktopSession();
    setMfaSubmitting(false);
    if (!result.ok) {
      setMfaError("انتهت جلسة الدخول. سجّل الدخول مرة أخرى.");
      return;
    }
    toast.success("تم تفعيل المصادقة الثنائية", "تم تسجيل الدخول وحفظ إعداد الحماية");
    navigate("/", { replace: true });
  }

  function resetRecoveryDialog() {
    setRecoveryStage("code");
    setRecoveryMethod("totp");
    setRecoveryUsername(username.trim());
    setRecoveryCode("");
    setRecoveryChallengeId("");
    setRecoveredUsername("");
    setRecoveryPassword("");
    setRecoveryPasswordConfirm("");
    setResetMfaDuringRecovery(true);
    setRecoveryError("");
    setRecoverySubmitting(false);
  }

  function closeRecoveryDialog() {
    if (recoverySubmitting) return;
    setRecoveryOpen(false);
    resetRecoveryDialog();
  }

  async function beginRecoveryWithBackupCode() {
    if (!window.desktopAPI?.auth.beginAccountRecovery || !recoveryCode.trim()) {
      setRecoveryError("أدخل أحد الأكواد الاحتياطية المحفوظة لديك.");
      return;
    }
    setRecoverySubmitting(true);
    setRecoveryError("");
    try {
      const result = await window.desktopAPI.auth.beginAccountRecovery(recoveryCode.trim());
      if (!result.ok || !result.challengeId || !result.username) {
        setRecoveryError(
          result.error === "rate_limited"
            ? `محاولات كثيرة. حاول بعد ${result.remainSeconds ?? 600} ثانية.`
            : "الكود غير صحيح، مستخدم من قبل، أو لا يخص حسابًا موجودًا."
        );
        return;
      }
      setRecoveryChallengeId(result.challengeId);
      setRecoveredUsername(result.username);
      setRecoveryStage("password");
      setRecoveryCode("");
    } catch {
      setRecoveryError("تعذر التحقق من الكود الاحتياطي.");
    } finally {
      setRecoverySubmitting(false);
    }
  }

  async function beginRecoveryWithTotp() {
    if (!window.desktopAPI?.auth.beginAccountRecoveryWithTotp) {
      setRecoveryError("استرداد الحساب عبر Authenticator غير متاح في هذا الإصدار.");
      return;
    }
    if (!recoveryUsername.trim()) {
      setRecoveryError("أدخل اسم الدخول المرتبط بالمصادقة الثنائية.");
      return;
    }
    if (!/^\d{6}$/.test(recoveryCode.trim())) {
      setRecoveryError("أدخل الرمز الحالي المكوّن من 6 أرقام من تطبيق Authenticator.");
      return;
    }
    setRecoverySubmitting(true);
    setRecoveryError("");
    try {
      const result = await window.desktopAPI.auth.beginAccountRecoveryWithTotp(
        recoveryUsername.trim(),
        recoveryCode.trim()
      );
      if (!result.ok || !result.challengeId || !result.username) {
        const messages: Record<string, string> = {
          code_reused: "تم استخدام هذا الرمز بالفعل. انتظر ظهور الرمز التالي.",
          rate_limited: `محاولات كثيرة. حاول بعد ${result.remainSeconds ?? 60} ثانية.`,
        };
        setRecoveryError(
          messages[result.error ?? ""] ??
          "اسم الدخول أو رمز Authenticator غير صحيح، أو المصادقة الثنائية غير مفعّلة للحساب."
        );
        return;
      }
      setRecoveryChallengeId(result.challengeId);
      setRecoveredUsername(result.username);
      setResetMfaDuringRecovery(false);
      setRecoveryStage("password");
      setRecoveryCode("");
    } catch {
      setRecoveryError("تعذر التحقق من رمز Authenticator.");
    } finally {
      setRecoverySubmitting(false);
    }
  }

  function selectRecoveryMethod(method: "totp" | "backup") {
    if (recoverySubmitting) return;
    setRecoveryMethod(method);
    setRecoveryCode("");
    setRecoveryError("");
    setResetMfaDuringRecovery(method === "backup");
  }

  async function completeAccountRecovery() {
    if (!window.desktopAPI?.auth.completeAccountRecovery || !recoveryChallengeId) return;
    if (recoveryPassword.length < 6) {
      setRecoveryError("كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف.");
      return;
    }
    if (recoveryPassword !== recoveryPasswordConfirm) {
      setRecoveryError("كلمتا المرور غير متطابقتين.");
      return;
    }
    setRecoverySubmitting(true);
    setRecoveryError("");
    try {
      const result = await window.desktopAPI.auth.completeAccountRecovery(
        recoveryChallengeId,
        recoveryPassword,
        resetMfaDuringRecovery
      );
      if (!result.ok || !result.username) {
        setRecoveryError(
          result.error === "challenge_expired"
            ? "انتهت مهلة الاسترداد. ابدأ التحقق من جديد عبر 2FA أو كود احتياطي."
            : "تعذر تعيين كلمة المرور الجديدة."
        );
        return;
      }
      setUsername(result.username);
      setPassword("");
      setRecoverySubmitting(false);
      setRecoveryOpen(false);
      resetRecoveryDialog();
      toast.success(
        "تم استرداد الحساب",
        resetMfaDuringRecovery
          ? "تم تغيير كلمة المرور وإلغاء إعداد 2FA القديم. يمكنك تفعيله من جديد بعد الدخول."
          : "تم تغيير كلمة المرور. استخدم Authenticator أو كودًا احتياطيًا عند الدخول."
      );
    } catch {
      setRecoveryError("تعذر إكمال استرداد الحساب.");
    } finally {
      setRecoverySubmitting(false);
    }
  }

  async function resetOwnerPassword() {
    if (!window.desktopAPI?.auth) return;
    if (!supportCode.trim() || !supportPassword || !supportUsername.trim()) {
      toast.error("بيانات ناقصة", "أدخل كود الدعم وبيانات المدير الجديدة");
      return;
    }
    setSupportSubmitting(true);
    const cleanSupportCode = supportCode.replace(/\s+/g, "").trim();
    const result = await window.desktopAPI.auth.resetOwnerPassword(
      cleanSupportCode,
      supportUsername.trim(),
      supportPassword
    );
    setSupportSubmitting(false);
    if (result.ok) {
      toast.success("تم تحديث بيانات المدير");
      setSupportOpen(false);
      setSupportCode("");
      setSupportUsername("");
      setSupportPassword("");
    } else {
      const messages: Record<NonNullable<typeof result.error>, string> = {
        invalid_support_code: "الكود غير صحيح أو تم توليده بمفتاح مختلف. أعد تشغيل التطبيق لو تم تحديث المفتاح العام.",
        machine_mismatch: "الكود صادر لجهاز مختلف. استخدم كود الجهاز الظاهر في هذه الشاشة.",
        support_code_expired: "كود الدعم منتهي الصلاحية. ولّد كود دعم جديد.",
        support_code_already_used: "تم استخدام كود الدعم من قبل. اطلب كودًا جديدًا.",
        owner_missing: "لا يوجد مدير مسجل على هذا الجهاز.",
        invalid_input: "اسم المدير وكلمة المرور الجديدة مطلوبان.",
        username_taken: "اسم الدخول مستخدم بالفعل بواسطة حساب آخر.",
        rate_limited: `محاولات كثيرة غير صحيحة. حاول مرة أخرى بعد ${result.remainSeconds ?? 600} ثانية.`,
      };
      toast.error("فشل كود الدعم", messages[result.error ?? "invalid_support_code"]);
    }
  }

  async function requestSupportCode() {
    setSupportCodeRequesting(true);
    let currentMachineCode = machineCode || "غير متاح";
    try {
      if (window.desktopAPI?.license) {
        currentMachineCode = await window.desktopAPI.license.getMachineCode();
        setMachineCode(currentMachineCode);
      }
      if (navigator.clipboard && currentMachineCode !== "غير متاح") {
        await navigator.clipboard.writeText(currentMachineCode);
        toast.success("تم نسخ كود الجهاز", "أرسله للدعم للحصول على كود الاستعادة");
      }
    } catch {
      // The WhatsApp message below still gives support enough context.
    } finally {
      setSupportCodeRequesting(false);
    }

    const message = encodeURIComponent(
      `مرحباً، نسيت كود الدعم الخاص باستعادة دخول المدير.\nكود الجهاز: ${currentMachineCode}\nاسم الدخول الحالي: ${username.trim() || "غير محدد"}`
    );
    window.open(`https://wa.me/201118445625?text=${message}`, "_blank", "noopener,noreferrer");
  }

  const darkInputClass =
    "h-12 rounded-xl !border-white/10 !bg-white/[0.06] !text-white placeholder:!text-slate-500 pr-11 text-base shadow-inner shadow-black/10 transition focus:!border-cyan-400/60 focus:!ring-cyan-400/15";

  return (
    <main className="relative h-[100dvh] overflow-hidden bg-[#040b14] text-white" dir="rtl">
      <div
        className="pointer-events-none absolute inset-0 bg-cover [background-position:24%_center]"
        style={{ backgroundImage: `url(${sportHeroBackground})` }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(2,8,15,.38)_0%,rgba(2,8,15,.58)_44%,rgba(2,8,15,.91)_100%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(0deg,rgba(2,8,15,.9)_0%,rgba(2,8,15,.08)_48%,rgba(2,8,15,.58)_100%)]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.025] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:56px_56px]" />
      <div className="pointer-events-none absolute -right-40 top-1/3 h-[520px] w-[520px] rounded-full bg-cyan-500/[0.07] blur-[140px]" />

      <div className="relative mx-auto flex h-full w-full max-w-[1600px] flex-col px-5 md:px-8 xl:px-12">
        <div className="grid min-h-0 flex-1 items-center gap-10 py-4 lg:grid-cols-[minmax(0,1fr)_420px] xl:gap-20 2xl:gap-28">
          <section className="hidden lg:block">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/[0.08] px-3.5 py-2 text-[11px] font-bold text-cyan-300 backdrop-blur-xl">
              <CarFront className="h-4 w-4" />
              نظام تشغيل متخصص لمحلات قطع الغيار
            </div>

            <h1 className="mt-6 whitespace-nowrap text-[clamp(2.7rem,3.6vw,4rem)] font-black leading-none tracking-[-0.06em] drop-shadow-[0_14px_30px_rgba(0,0,0,.42)]">
              <span className="inline-block -skew-x-6 italic">
                القطعة الصح،
                <span className="bg-gradient-to-l from-cyan-300 to-sky-500 bg-clip-text text-transparent"> للعربية الصح</span>
              </span>
            </h1>

            <p className="mt-5 max-w-[660px] text-[15px] leading-8 text-slate-300/80 xl:text-base">
              اعثر على القطعة المتوافقة من رقم الشاسيه أو مرجع OEM، وتابع المبيعات (POS) والسعر والرصيد ومكان التخزين من شاشة واحدة واضحة.
            </p>

            <div className="mt-8 flex max-w-[700px] flex-wrap gap-2.5">
              {[
                "توافق السيارة والمحرك",
                "بحث برقم القطعة أو OEM",
                "فروع وضمان وتسعير",
              ].map((feature) => (
                <div key={feature} className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/35 px-3.5 py-2.5 text-xs font-bold text-slate-300 backdrop-blur-xl">
                  <CheckCircle2 className="h-4 w-4 text-cyan-400" />
                  {feature}
                </div>
              ))}
            </div>
          </section>

          <section className="mx-auto w-full max-w-[420px]">
            <form
              onSubmit={onSubmit}
              className="rounded-[24px] border border-white/10 bg-[#07111f]/80 p-6 shadow-[0_32px_90px_rgba(0,0,0,.5)] backdrop-blur-2xl md:p-7 [&_label]:!text-slate-300"
            >
              <div className="mb-6">
                <h2 className="text-[28px] font-black tracking-[-0.035em] text-white">تسجيل الدخول</h2>
                <p className="mt-2 text-[13px] leading-6 text-slate-400">سجّل الدخول للوصول إلى الكاشير والكتالوج ومخزون الفروع.</p>
              </div>

              <div className="space-y-4">
                <Field label="اسم الدخول" htmlFor="login-username" required>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <Input
                      id="login-username"
                      aria-required="true"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="اسم المستخدم"
                      autoComplete="username"
                      className={darkInputClass}
                    />
                  </div>
                </Field>

                <Field label="كلمة المرور" htmlFor="login-password" required>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <Input
                      id="login-password"
                      aria-required="true"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      className={`${darkInputClass} pl-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute left-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-white/[0.07] hover:text-white"
                      tabIndex={-1}
                      aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>
              </div>

              <Button
                type="submit"
                size="lg"
                className="mt-6 h-12 w-full rounded-xl bg-cyan-400 font-black text-slate-950 shadow-[0_14px_35px_rgba(34,211,238,.18)] hover:bg-cyan-300"
                disabled={submitting || lockRemaining > 0}
              >
                {lockRemaining > 0 ? `الحساب مقفول ${lockRemaining} ثانية` : submitting ? "جاري التحقق..." : <><span>تسجيل الدخول</span><ArrowLeft className="h-4 w-4" /></>}
              </Button>

              {lockRemaining > 0 ? (
                <div className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-300">تم قفل تسجيل الدخول مؤقتاً بسبب محاولات فاشلة كثيرة.</div>
              ) : null}



              <a
                href="https://wa.me/201118445625"
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-bold text-white transition-all hover:bg-emerald-500 shadow-[0_8px_20px_rgba(16,185,129,0.15)]"
              >
                <MessageCircle className="h-4 w-4" /> تواصل مع الدعم الفني عبر واتساب
              </a>

              {window.desktopAPI?.auth && (
                <div className="mt-3 space-y-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      resetRecoveryDialog();
                      setRecoveryOpen(true);
                    }}
                    className="w-full text-xs font-bold text-cyan-300 transition-colors hover:text-cyan-200"
                  >
                    نسيت بيانات الدخول؟ استرد الحساب عبر 2FA أو كود احتياطي
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupportOpen((value) => !value)}
                    className="w-full text-[11px] text-slate-500 transition-colors hover:text-cyan-300"
                  >
                    لا تملك أكوادًا احتياطية؟ استعادة المالك بكود دعم
                  </button>
                  {window.desktopAPI?.lan ? (
                    lanStatus?.mode === "client" && lanStatus.client ? (
                      <div className="mt-2 rounded-xl border border-cyan-400/25 bg-cyan-400/10 px-3 py-2 text-[11px] text-cyan-200 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Wifi className="w-3.5 h-3.5 shrink-0" />
                          متصل بالرئيسي: {lanStatus.client.shopName || lanStatus.client.host}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await window.desktopAPI?.lan?.disconnectClient();
                            toast.info("تم فصل الارتباط", "عاد الجهاز للوضع المستقل.");
                          }}
                          className="text-rose-300 hover:underline shrink-0"
                        >
                          فصل
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setLanPairOpen((v) => !v)}
                        className="w-full text-[11px] text-slate-400 transition-colors hover:text-cyan-300 flex items-center justify-center gap-1.5"
                      >
                        <Wifi className="w-3.5 h-3.5" />
                        الربط كجهاز فرعي على الشبكة المحلية (LAN)
                      </button>
                    )
                  ) : null}
                  {lanPairOpen ? (
                    <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-right space-y-2">
                      <div className="text-xs font-bold text-cyan-300">ربط هذا الجهاز بالسيرفر الرئيسي</div>
                      <Input
                        value={lanTokenInput}
                        onChange={(e) => setLanTokenInput(e.target.value)}
                        placeholder="الصق كود الربط (PFLAN....)"
                        dir="ltr"
                        className="!bg-slate-950/70 !border-white/15 !text-white text-xs"
                      />
                      <Input
                        value={lanLabelInput}
                        onChange={(e) => setLanLabelInput(e.target.value)}
                        placeholder="اسم هذا الجهاز (مثال: كاشير 2)"
                        className="!bg-slate-950/70 !border-white/15 !text-white text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="w-full"
                        onClick={() => void handleQuickLanPair()}
                        disabled={lanPairing || !lanTokenInput.trim()}
                      >
                        {lanPairing ? "جاري الربط..." : "ربط الآن"}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}

            </form>
          </section>
        </div>

        <footer className="flex shrink-0 flex-col items-center justify-between gap-2 border-t border-white/[0.07] py-3 text-sm text-slate-400 sm:flex-row">
          <div className="flex items-center gap-2">
            <img src="./dar_tech_logo.png" alt="Dar Tech" className="h-6 w-6 object-contain opacity-70" />
            <span>تصميم وتطوير Dar Tech © 2026</span>
          </div>
          <div className="flex items-center gap-3">
            <a href="https://dartecheg.com/" target="_blank" rel="noreferrer" className="transition-colors hover:text-cyan-300">dartecheg.com</a>
            <span>·</span>
            <span>نظام قطع الغيار · v{__APP_VERSION__}</span>
          </div>
        </footer>
      </div>

      {mfaDialogMode && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="mfa-dialog-title">
          <button
            type="button"
            className="absolute inset-0 cursor-default bg-[#020712]/80 backdrop-blur-md"
            aria-label="إغلاق نافذة المصادقة الثنائية"
            onClick={closeMfaDialog}
          />
          <section className="relative w-full max-w-md overflow-y-auto rounded-[24px] border border-white/10 bg-[#091625]/95 p-5 shadow-[0_32px_100px_rgba(0,0,0,.65)] backdrop-blur-2xl sm:p-6 [&_label]:!text-slate-300" style={{ maxHeight: "calc(100dvh - 2rem)" }}>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="mb-2 grid h-11 w-11 place-items-center rounded-xl bg-cyan-400/10 text-cyan-300">
                  {mfaDialogMode === "factor" ? <Smartphone className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
                </div>
                <h3 id="mfa-dialog-title" className="text-xl font-black tracking-[-0.025em] text-white">
                  {mfaDialogMode === "factor"
                    ? "التحقق بخطوتين"
                    : mfaDialogMode === "enrollment"
                      ? "إعداد المصادقة الثنائية"
                      : "احفظ الأكواد الاحتياطية"}
                </h3>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  {mfaDialogMode === "factor"
                    ? "أدخل الرمز الحالي من تطبيق Authenticator، أو استخدم كودًا احتياطيًا إذا كان التطبيق غير متاح."
                    : mfaDialogMode === "enrollment"
                      ? "سياسة الأمان تتطلب حماية هذا الحساب قبل فتح النظام."
                      : "تُستخدم هذه الأكواد بدل 2FA ولاسترداد الحساب عند نسيان كلمة المرور."}
                </p>
              </div>
              <button type="button" onClick={closeMfaDialog} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400 transition-colors hover:bg-white/10 hover:text-white" aria-label="إغلاق">
                <X className="h-4 w-4" />
              </button>
            </div>

            {mfaDialogMode === "factor" ? (
              <div className="space-y-4">
                <Field label="رمز Authenticator أو الكود الاحتياطي">
                  <Input
                    value={mfaCode}
                    onChange={(event) => setMfaCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void submitSecondFactor();
                      }
                    }}
                    placeholder="000000 أو XXXX-XXXX-XXXX-XXXX"
                    autoComplete="one-time-code"
                    autoFocus
                    dir="ltr"
                    className={`${darkInputClass} pr-3 text-center font-mono tracking-wider`}
                  />
                </Field>
                <div className="rounded-xl border border-cyan-400/15 bg-cyan-400/[0.06] px-3 py-2 text-xs leading-5 text-cyan-100/80">
                  الكود الاحتياطي يعمل مرة واحدة، ويمكنك إنشاء أكواد جديدة لاحقًا من إعدادات الأمان.
                </div>
                {mfaError ? <div className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-300">{mfaError}</div> : null}
                <div className="flex gap-2">
                  <Button type="button" className="h-11 flex-1 rounded-xl bg-cyan-400 font-black text-slate-950 hover:bg-cyan-300" onClick={submitSecondFactor} disabled={mfaSubmitting}>
                    {mfaSubmitting ? "جاري التحقق..." : "تحقق وسجّل الدخول"}
                  </Button>
                  <Button type="button" variant="outline" className="border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={closeMfaDialog}>رجوع</Button>
                </div>
              </div>
            ) : mfaDialogMode === "enrollment" ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs leading-6 text-amber-100">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    أضف حسابًا جديدًا في Google Authenticator أو Microsoft Authenticator باستخدام المفتاح التالي.
                  </div>
                </div>
                <div className="flex justify-center">
                  <OtpQrCode uri={mfaOtpAuthUri} size={176} />
                </div>
                <Field label="مفتاح الإعداد اليدوي">
                  <div className="flex gap-2">
                    <Input value={mfaManualKey} readOnly dir="ltr" className={`${darkInputClass} pr-3 text-center font-mono text-sm tracking-wider`} />
                    <Button type="button" variant="outline" className="border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={async () => { await navigator.clipboard?.writeText(mfaManualKey); toast.success("تم نسخ مفتاح الإعداد"); }}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </Field>
                <details className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-400">
                  <summary className="cursor-pointer text-slate-300">رابط الإعداد المتوافق</summary>
                  <code className="mt-2 block break-all text-left" dir="ltr">{mfaOtpAuthUri}</code>
                </details>
                <Field label="الرمز الحالي المكوّن من 6 أرقام">
                  <Input value={mfaCode} onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" autoComplete="one-time-code" dir="ltr" className={`${darkInputClass} pr-3 text-center font-mono text-lg tracking-[0.35em]`} />
                </Field>
                {mfaError ? <div className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-300">{mfaError}</div> : null}
                <Button type="button" className="h-11 w-full rounded-xl bg-cyan-400 font-black text-slate-950 hover:bg-cyan-300" onClick={confirmRequiredMfaEnrollment} disabled={mfaSubmitting}>
                  {mfaSubmitting ? "جاري التحقق..." : "تحقق وأنشئ الأكواد الاحتياطية"}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs leading-6 text-amber-100">
                  <div className="font-bold">لن تظهر هذه الأكواد مرة أخرى.</div>
                  احتفظ بها خارج الجهاز. كل كود صالح لمرة واحدة ويمكنه استرداد اسم الدخول وكلمة المرور.
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" dir="ltr">
                  {mfaRecoveryCodes.map((code) => (
                    <button key={code} type="button" onClick={async () => { await navigator.clipboard?.writeText(code); toast.success("تم نسخ الكود"); }} className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 font-mono text-sm font-bold tracking-wider text-white hover:border-cyan-400/40">
                      {code}
                    </button>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button type="button" variant="outline" className="w-full border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={async () => { await navigator.clipboard?.writeText(mfaRecoveryCodes.join("\n")); toast.success("تم نسخ كل الأكواد"); }}>
                    <Copy className="h-4 w-4" /> نسخ كل الأكواد
                  </Button>
                  <Button type="button" variant="outline" className="w-full border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={() => downloadRecoveryCodes(mfaRecoveryCodes, username.trim() || "account")}>
                    <Download className="h-4 w-4" /> تنزيل ملف الأكواد
                  </Button>
                </div>
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-white/10 p-3 text-xs leading-5 text-slate-200">
                  <input type="checkbox" checked={mfaCodesConfirmed} onChange={(event) => setMfaCodesConfirmed(event.target.checked)} className="mt-0.5 accent-cyan-400" />
                  أؤكد أنني حفظت الأكواد في مكان آمن خارج هذا الجهاز.
                </label>
                {mfaError ? <div className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-300">{mfaError}</div> : null}
                <Button type="button" className="h-11 w-full rounded-xl bg-cyan-400 font-black text-slate-950 hover:bg-cyan-300" onClick={finishRequiredMfaLogin} disabled={!mfaCodesConfirmed || mfaSubmitting}>
                  {mfaSubmitting ? "جاري فتح النظام..." : "حفظت الأكواد — افتح النظام"}
                </Button>
              </div>
            )}
          </section>
        </div>
      )}

      {recoveryOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="backup-recovery-title">
          <button type="button" className="absolute inset-0 cursor-default bg-[#020712]/80 backdrop-blur-md" aria-label="إغلاق استرداد الحساب" onClick={closeRecoveryDialog} />
          <section className="relative w-full max-w-md overflow-y-auto rounded-[24px] border border-white/10 bg-[#091625]/95 p-5 shadow-[0_32px_100px_rgba(0,0,0,.65)] backdrop-blur-2xl sm:p-6 [&_label]:!text-slate-300" style={{ maxHeight: "calc(100dvh - 2rem)" }}>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="mb-2 grid h-11 w-11 place-items-center rounded-xl bg-amber-400/10 text-amber-300"><KeyRound className="h-5 w-5" /></div>
                <h3 id="backup-recovery-title" className="text-xl font-black tracking-[-0.025em] text-white">استرداد الحساب عبر المصادقة الثنائية</h3>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  {recoveryStage === "code"
                    ? "استخدم تطبيق Authenticator، أو اختر كودًا احتياطيًا إذا لم يكن التطبيق متاحًا."
                    : "تم التحقق من الحساب. عيّن كلمة مرور جديدة."}
                </p>
              </div>
              <button type="button" onClick={closeRecoveryDialog} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400 transition-colors hover:bg-white/10 hover:text-white" aria-label="إغلاق"><X className="h-4 w-4" /></button>
            </div>

            {recoveryStage === "code" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 rounded-xl border border-white/10 bg-black/20 p-1" role="tablist" aria-label="طريقة استرداد الحساب">
                  <button type="button" role="tab" aria-selected={recoveryMethod === "totp"} onClick={() => selectRecoveryMethod("totp")} className={`rounded-lg px-3 py-2 text-xs font-bold transition ${recoveryMethod === "totp" ? "bg-cyan-400 text-slate-950" : "text-slate-400 hover:text-white"}`}>
                    تطبيق Authenticator
                  </button>
                  <button type="button" role="tab" aria-selected={recoveryMethod === "backup"} onClick={() => selectRecoveryMethod("backup")} className={`rounded-lg px-3 py-2 text-xs font-bold transition ${recoveryMethod === "backup" ? "bg-cyan-400 text-slate-950" : "text-slate-400 hover:text-white"}`}>
                    كود احتياطي
                  </button>
                </div>
                {recoveryMethod === "totp" ? (
                  <>
                    <Field label="اسم الدخول">
                      <Input value={recoveryUsername} onChange={(event) => setRecoveryUsername(event.target.value)} placeholder="اسم الدخول" autoFocus autoComplete="username" dir="ltr" className={`${darkInputClass} pr-3`} />
                    </Field>
                    <Field label="رمز Authenticator الحالي">
                      <Input value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" autoComplete="one-time-code" inputMode="numeric" dir="ltr" className={`${darkInputClass} pr-3 text-center font-mono text-lg tracking-[0.35em]`} />
                    </Field>
                    <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/10 px-3 py-2 text-xs leading-5 text-cyan-100">استخدام الرمز لا يلغي إعداد 2FA، وستظل تستخدمه عند تسجيل الدخول.</div>
                  </>
                ) : (
                  <>
                    <Field label="أحد الأكواد الاحتياطية">
                      <Input value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoFocus dir="ltr" className={`${darkInputClass} pr-3 text-center font-mono tracking-wider`} />
                    </Field>
                    <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">لا تحتاج إلى اسم الدخول. بعد قبول الكود سيُستهلك ولن يمكن استخدامه مرة أخرى.</div>
                  </>
                )}
                {recoveryError ? <div className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-300">{recoveryError}</div> : null}
                <Button type="button" className="h-11 w-full rounded-xl bg-cyan-400 font-black text-slate-950 hover:bg-cyan-300" onClick={recoveryMethod === "totp" ? beginRecoveryWithTotp : beginRecoveryWithBackupCode} disabled={recoverySubmitting}>
                  {recoverySubmitting ? "جاري التحقق..." : recoveryMethod === "totp" ? "تحقق عبر 2FA" : "تحقق من الكود"}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-3 text-sm text-emerald-100">
                  اسم الدخول الخاص بك: <strong dir="ltr" className="mr-1 font-mono text-white">{recoveredUsername}</strong>
                </div>
                <Field label="كلمة المرور الجديدة">
                  <Input type="password" value={recoveryPassword} onChange={(event) => setRecoveryPassword(event.target.value)} autoComplete="new-password" className={`${darkInputClass} pr-3`} />
                </Field>
                <Field label="تأكيد كلمة المرور الجديدة">
                  <Input type="password" value={recoveryPasswordConfirm} onChange={(event) => setRecoveryPasswordConfirm(event.target.value)} autoComplete="new-password" className={`${darkInputClass} pr-3`} />
                </Field>
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs leading-5 text-slate-200">
                  <input type="checkbox" checked={resetMfaDuringRecovery} onChange={(event) => setResetMfaDuringRecovery(event.target.checked)} className="mt-0.5 accent-cyan-400" />
                  <span><strong className="block text-white">إلغاء إعداد 2FA القديم</strong>فعّل هذا الخيار إذا كان الهاتف أو تطبيق Authenticator غير متاح. يمكنك إعداد 2FA جديد بعد الدخول.</span>
                </label>
                {recoveryError ? <div className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-300">{recoveryError}</div> : null}
                <Button type="button" className="h-11 w-full rounded-xl bg-cyan-400 font-black text-slate-950 hover:bg-cyan-300" onClick={completeAccountRecovery} disabled={recoverySubmitting}>
                  {recoverySubmitting ? "جاري الحفظ..." : "تعيين كلمة المرور واسترداد الحساب"}
                </Button>
              </div>
            )}
          </section>
        </div>
      )}

      {supportOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="account-recovery-title">
          <button
            type="button"
            className="absolute inset-0 cursor-default bg-[#020712]/75 backdrop-blur-md"
            aria-label="إغلاق نافذة الاستعادة"
            onClick={() => setSupportOpen(false)}
          />
          <section className="relative w-full max-w-md overflow-y-auto rounded-[24px] border border-white/10 bg-[#091625]/95 p-5 shadow-[0_32px_100px_rgba(0,0,0,.65)] backdrop-blur-2xl sm:p-6 [&_label]:!text-slate-300" style={{ maxHeight: "calc(100dvh - 2rem)" }}>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>

                <h3 id="account-recovery-title" className="text-xl font-black tracking-[-0.025em] text-white">استعادة حساب المالك</h3>
                <p className="mt-1 text-xs leading-5 text-slate-400">استخدم كود الدعم المؤقت لإعادة تعيين بيانات دخول المدير.</p>
              </div>
              <button type="button" onClick={() => setSupportOpen(false)} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400 transition-colors hover:bg-white/10 hover:text-white" aria-label="إغلاق">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {machineCode ? (
                <Field label="كود الجهاز الحالي">
                  <div className="flex gap-2">
                    <Input value={machineCode} readOnly className={`${darkInputClass} pr-3 font-mono text-xs`} />
                    <Button type="button" variant="outline" className="border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={async () => { await navigator.clipboard?.writeText(machineCode); toast.success("تم نسخ كود الجهاز"); }}>نسخ</Button>
                  </div>
                </Field>
              ) : null}
              <Field label="كود الدعم"><Input value={supportCode} onChange={(e) => setSupportCode(e.target.value.replace(/\s+/g, ""))} placeholder="APSUP..." className={`${darkInputClass} pr-3`} /></Field>
              <Field label="اسم دخول المدير الجديد"><Input value={supportUsername} onChange={(e) => setSupportUsername(e.target.value)} className={`${darkInputClass} pr-3`} /></Field>
              <Field label="كلمة المرور الجديدة"><Input type="password" value={supportPassword} onChange={(e) => setSupportPassword(e.target.value)} className={`${darkInputClass} pr-3`} /></Field>
            </div>

            <div className="mt-5 space-y-2.5">
              <Button type="button" className="h-11 w-full rounded-xl bg-cyan-400 font-black text-slate-950 hover:bg-cyan-300" onClick={resetOwnerPassword} disabled={supportSubmitting}>{supportSubmitting ? "جاري التحقق..." : "تحديث بيانات المدير"}</Button>
              <Button type="button" variant="ghost" className="h-10 w-full text-cyan-300 hover:bg-cyan-300/[0.08]" onClick={requestSupportCode} disabled={supportCodeRequesting}>{supportCodeRequesting ? "جاري تجهيز الطلب..." : "نسيت كود الدعم؟ تواصل مع الدعم"}</Button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
