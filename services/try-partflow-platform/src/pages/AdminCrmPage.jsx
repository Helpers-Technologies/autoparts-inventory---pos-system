import React, { useEffect, useState } from "react";
import { Flame, ImagePlus, MessageCircle, Pencil, Plus, RefreshCw, ShieldBan, Trash2, Upload, Video, LogOut } from "lucide-react";

/**
 * Compresses & resizes any uploaded cover image in the browser to optimal WebP
 * right before upload — guarantees tiny CDN-ready assets (~30-70 KB) with zero
 * native server binary issues on Hostinger.
 */
async function optimizeImageToWebp(file, maxWidth = 960, quality = 0.82) {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (!blob) throw new Error("فشل ضغط الصورة");
  return blob;
}

export default function AdminCrmPage() {
  const [authed, setAuthed] = useState(false);
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("leads");
  const EMPTY_VIDEO = {
    id: "",
    format: "youtube",
    titleAr: "",
    titleEn: "",
    descriptionAr: "",
    featureKey: "pos",
    planTier: "pro",
    videoUrl: "",
    thumbnailUrl: "",
    externalUrl: "",
    durationSec: 75,
    keywords: "",
  };
  const [newVideo, setNewVideo] = useState(EMPTY_VIDEO);
  const [uploadStatus, setUploadStatus] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState(false);

  async function handleUploadCover(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingMedia(true);
    setUploadStatus("جاري ضغط الصورة تلقائيًا إلى WebP للـ CDN...");
    try {
      const targetWidth = newVideo.format === "reel" ? 720 : 960;
      const webpBlob = await optimizeImageToWebp(file, targetWidth, 0.82);
      const res = await fetch("/api/admin/upload-media", {
        method: "POST",
        headers: { "Content-Type": "image/webp" },
        body: webpBlob,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || "فشل الرفع");
      setNewVideo((v) => ({ ...v, thumbnailUrl: json.url }));
      setUploadStatus(
        `✓ تم ضغط الغلاف لـ WebP جاهز للـ CDN: ${(file.size / 1024).toFixed(0)} KB → ${(webpBlob.size / 1024).toFixed(0)} KB`,
      );
    } catch (err) {
      setUploadStatus(`خطأ: ${err?.message || "تعذّر رفع الصورة"}`);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleUploadVideoFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setUploadStatus("الفيديو أكبر من 25 ميجا — يفضّل ضغطه أو رفعه على YouTube / Shorts لسرعة الموبايل.");
      return;
    }
    const mime = file.type === "video/webm" ? "video/webm" : "video/mp4";
    setUploadingMedia(true);
    setUploadStatus(`جاري رفع الفيديو (${(file.size / (1024 * 1024)).toFixed(1)} MB) للـ CDN...`);
    try {
      const res = await fetch("/api/admin/upload-media", {
        method: "POST",
        headers: { "Content-Type": mime },
        body: file,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || "فشل الرفع");
      setNewVideo((v) => ({ ...v, videoUrl: json.url }));
      setUploadStatus(`✓ تم رفع الفيديو وتفعيل كاش CDN + البث السريع (${(file.size / (1024 * 1024)).toFixed(1)} MB)`);
    } catch (err) {
      setUploadStatus(`خطأ: ${err?.message || "تعذّر رفع الفيديو"}`);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function loadOverview() {
    const res = await fetch("/api/admin/overview");
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    const json = await res.json();
    if (json.ok) {
      setAuthed(true);
      setData(json);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function handleLogin(e) {
    e.preventDefault();
    setLoginError("");
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      setLoginError("بيانات الدخول غير صحيحة");
      return;
    }
    await loadOverview();
  }

  async function handleTrialAction(trialId, action, extraSales) {
    await fetch(`/api/admin/trials/${encodeURIComponent(trialId)}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, extraSales }),
    });
    await loadOverview();
  }

  async function handleSaveVideo(e) {
    e.preventDefault();
    await fetch("/api/admin/videos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...newVideo,
        keywords: newVideo.keywords.split(",").map((s) => s.trim()).filter(Boolean),
      }),
    });
    setNewVideo(EMPTY_VIDEO);
    await loadOverview();
  }

  function startEditVideo(v) {
    setNewVideo({
      id: v.id || "",
      slug: v.slug || "",
      format: v.format === "reel" ? "reel" : "youtube",
      titleAr: v.titleAr || "",
      titleEn: v.titleEn || "",
      descriptionAr: v.descriptionAr || "",
      featureKey: v.featureKey || "pos",
      planTier: v.planTier || "pro",
      videoUrl: v.videoUrl || "",
      thumbnailUrl: v.thumbnailUrl || "",
      externalUrl: v.externalUrl || "",
      durationSec: Number(v.durationSec || 75),
      keywords: Array.isArray(v.keywords) ? v.keywords.join(", ") : "",
    });
  }

  async function handleDeleteVideo(id) {
    await fetch(`/api/admin/videos/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadOverview();
  }

  if (!authed) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#040b16] p-4 text-white" dir="rtl">
        <form onSubmit={handleLogin} className="w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#081529] p-6">
          <h1 className="text-xl font-black">لوحة مبيعات وتجارب PartFlow</h1>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="اسم المستخدم"
            className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور"
            className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm"
          />
          {loginError && <div className="text-xs font-bold text-rose-400">{loginError}</div>}
          <button type="submit" className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-black hover:bg-blue-500">
            دخول
          </button>
        </form>
      </div>
    );
  }

  const stats = data?.stats || {};

  return (
    <div className="min-h-screen bg-[#040b16] p-4 text-white md:p-8" dir="rtl">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black">لوحة مبيعات وتجارب PartFlow (DarTech CRM)</h1>
            <p className="text-xs text-slate-400">تابع العملاء الساخنين اللي قربوا يخلصوا التجربة وكلمهم واتساب في اللحظة الصح</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold hover:bg-white/20"
            >
              <RefreshCw className="h-4 w-4" />
              تحديث
            </button>
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/admin/logout", { method: "POST" });
                setAuthed(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600/20 px-3 py-2 text-xs font-bold text-rose-300"
            >
              <LogOut className="h-4 w-4" />
              خروج
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          {[
            ["إجمالي المسجلين", stats.totalLeads || 0, "text-white"],
            ["حمّلوا الـ EXE", stats.downloadedLeads || 0, "text-cyan-300"],
            ["تجارب نشطة", stats.activeTrials || 0, "text-blue-300"],
            ["عملاء ساخنين 🔥", stats.hotTrials || 0, "text-amber-300"],
            ["خلصوا الرصيد", stats.exhaustedTrials || 0, "text-rose-300"],
            ["اشتركوا فعليًا ✓", stats.convertedTrials || 0, "text-emerald-400"],
          ].map(([label, val, color]) => (
            <div key={label} className="rounded-2xl border border-white/10 bg-[#081529] p-4">
              <div className="text-[11px] text-slate-400">{label}</div>
              <div className={`mt-1 text-2xl font-black ${color}`}>{val}</div>
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("leads")}
            className={`rounded-xl px-4 py-2 text-xs font-black ${tab === "leads" ? "bg-blue-600" : "bg-white/10"}`}
          >
            العملاء والتجارب ({data?.leads?.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setTab("videos")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black ${tab === "videos" ? "bg-blue-600" : "bg-white/10"}`}
          >
            <Video className="h-4 w-4" />
            مكتبة الفيديوهات للشات بوت والموقع ({data?.videos?.length || 0})
          </button>
        </div>

        {tab === "leads" && (
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#081529]">
            <table className="w-full min-w-[900px] text-right text-xs">
              <thead className="bg-white/5 text-slate-300">
                <tr>
                  <th className="px-4 py-3">العميل / المحل</th>
                  <th className="px-4 py-3">الموبايل والمصدر</th>
                  <th className="px-4 py-3">كود التجربة</th>
                  <th className="px-4 py-3">الاستهلاك / الباقة</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {(data?.leads || []).map((lead) => {
                  const t = lead.trial;
                  const used = Number(t?.highWater?.salesInvoices || 0);
                  const cap = Number(t?.quotas?.salesInvoices || 30) + Number(t?.bonusSales || 0);
                  const isHot = t && used >= Math.ceil(cap * 0.65) && t.status !== "converted";
                  return (
                    <tr key={lead.id} className="hover:bg-white/[0.03]">
                      <td className="px-4 py-3">
                        <div className="font-extrabold">{lead.name}</div>
                        <div className="text-slate-400">{lead.shopName} · {lead.businessType || "—"}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono" dir="ltr">{lead.phone}</div>
                        <div className="text-[10px] text-cyan-300">{lead.utmSource || "direct"} · {lead.deviceType}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-cyan-300">{lead.trialCode}</td>
                      <td className="px-4 py-3">
                        {t ? (
                          <div>
                            <div className="flex items-center gap-1 font-bold">
                              {isHot && <Flame className="h-3.5 w-3.5 text-amber-400" />}
                              <span>{used} / {cap} فاتورة</span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              جرّب: {t.previewTier?.toUpperCase()} · أصناف: {t.highWater?.products || 0}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">{lead.downloadedAt ? "حمّل ولم يفعّل بعد" : "سجّل فقط"}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold">
                          {t?.status || "lead"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <a
                            href={`https://wa.me/2${lead.phone}?text=${encodeURIComponent(
                              `السلام عليكم أ. ${lead.name} — معاك فريق دار تيك (PartFlow). أخبار تجربتك للسيستم في ${lead.shopName} إيه؟ لو محتاج أي مساعدة أو عرض اشتراك أنا معاك.`,
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white"
                          >
                            <MessageCircle className="h-3 w-3" />
                            واتساب
                          </a>
                          {t && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleTrialAction(t.trialId, "extend", 15)}
                                className="rounded-lg bg-blue-600/30 px-2 py-1 font-bold text-blue-200 hover:bg-blue-600/50"
                              >
                                +15 فاتورة
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleTrialAction(t.trialId, t.status === "blocked" ? "unblock" : "block")}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600/20 px-2 py-1 font-bold text-rose-300"
                              >
                                <ShieldBan className="h-3 w-3" />
                                {t.status === "blocked" ? "فك الإيقاف" : "إيقاف"}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === "videos" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={handleSaveVideo} className="space-y-3 rounded-2xl border border-white/10 bg-[#081529] p-5 text-xs">
              <h2 className="text-sm font-black">إضافة / تحديث فيديو شرح أو ريلز (يظهر في الموقع والشات فورًا)</h2>

              {/* Video Format Selector: YouTube Slider vs Vertical Reels */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewVideo((v) => ({ ...v, format: "youtube" }))}
                  className={`rounded-xl border py-2.5 font-extrabold transition ${
                    newVideo.format !== "reel"
                      ? "border-rose-500 bg-rose-600/20 text-white"
                      : "border-white/10 bg-white/5 text-slate-400 hover:text-white"
                  }`}
                >
                  ▶ سلايدر يوتيوب (أفقي 16:9)
                </button>
                <button
                  type="button"
                  onClick={() => setNewVideo((v) => ({ ...v, format: "reel" }))}
                  className={`rounded-xl border py-2.5 font-extrabold transition ${
                    newVideo.format === "reel"
                      ? "border-blue-400 bg-blue-600/25 text-white"
                      : "border-white/10 bg-white/5 text-slate-400 hover:text-white"
                  }`}
                >
                  📱 فيديو ريلز (عمودي 9:16)
                </button>
              </div>

              <input
                required
                value={newVideo.titleAr}
                onChange={(e) => setNewVideo((v) => ({ ...v, titleAr: e.target.value }))}
                placeholder="عنوان الفيديو بالعربي"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2"
              />
              <input
                value={newVideo.titleEn || ""}
                onChange={(e) => setNewVideo((v) => ({ ...v, titleEn: e.target.value }))}
                placeholder="English Title (Optional)"
                dir="ltr"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left"
              />
              <input
                value={newVideo.descriptionAr}
                onChange={(e) => setNewVideo((v) => ({ ...v, descriptionAr: e.target.value }))}
                placeholder="وصف مختصر"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2"
              />
              <div className="flex gap-2">
                <input
                  value={newVideo.videoUrl}
                  onChange={(e) => setNewVideo((v) => ({ ...v, videoUrl: e.target.value }))}
                  placeholder="رابط الفيديو (YouTube أو Shorts أو Instagram Reel أو MP4)"
                  dir="ltr"
                  className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left"
                />
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-blue-400/30 bg-blue-600/20 px-3 py-2 font-bold text-blue-200 hover:bg-blue-600/35">
                  <Upload className="h-3.5 w-3.5" />
                  <span>رفع MP4</span>
                  <input type="file" accept="video/mp4,video/webm" onChange={handleUploadVideoFile} disabled={uploadingMedia} className="hidden" />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex gap-1.5">
                  <input
                    value={newVideo.thumbnailUrl || ""}
                    onChange={(e) => setNewVideo((v) => ({ ...v, thumbnailUrl: e.target.value }))}
                    placeholder="صورة الغلاف (اختياري — يتسحب تلقائي من يوتيوب)"
                    dir="ltr"
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left"
                  />
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-emerald-400/30 bg-emerald-600/20 px-2.5 py-2 font-bold text-emerald-200 hover:bg-emerald-600/35">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>ضغط ورفع</span>
                    <input type="file" accept="image/*" onChange={handleUploadCover} disabled={uploadingMedia} className="hidden" />
                  </label>
                </div>
                <input
                  value={newVideo.externalUrl || ""}
                  onChange={(e) => setNewVideo((v) => ({ ...v, externalUrl: e.target.value }))}
                  placeholder="رابط خارجي (إنستجرام / تيك توك / يوتيوب — اختياري)"
                  dir="ltr"
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left"
                />
              </div>
              {uploadStatus && (
                <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-semibold text-blue-200">
                  {uploadStatus}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={newVideo.planTier}
                  onChange={(e) => setNewVideo((v) => ({ ...v, planTier: e.target.value }))}
                  className="rounded-xl border border-white/15 bg-[#040b16] px-2 py-2"
                >
                  <option value="starter">Starter</option>
                  <option value="pro">Pro</option>
                  <option value="business">Business</option>
                  <option value="enterprise">Enterprise</option>
                </select>
                <input
                  value={newVideo.featureKey}
                  onChange={(e) => setNewVideo((v) => ({ ...v, featureKey: e.target.value }))}
                  placeholder="featureKey"
                  dir="ltr"
                  className="rounded-xl border border-white/15 bg-white/5 px-2 py-2"
                />
                <input
                  type="number"
                  value={newVideo.durationSec}
                  onChange={(e) => setNewVideo((v) => ({ ...v, durationSec: Number(e.target.value) }))}
                  placeholder="المدة بالثواني"
                  className="rounded-xl border border-white/15 bg-white/5 px-2 py-2"
                />
              </div>
              <input
                value={newVideo.keywords}
                onChange={(e) => setNewVideo((v) => ({ ...v, keywords: e.target.value }))}
                placeholder="كلمات مفتاحية للشات بوت مفصولة بفاصلة (مثال: كاشير, باركود, فاتورة)"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2"
              />
              <div className="flex gap-2">
                <button type="submit" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 font-black text-white hover:bg-emerald-500">
                  <Plus className="h-4 w-4" />
                  {newVideo.id ? "حفظ التعديلات" : "حفظ الفيديو"}
                </button>
                {newVideo.id && (
                  <button
                    type="button"
                    onClick={() => setNewVideo(EMPTY_VIDEO)}
                    className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 font-bold text-slate-300 hover:bg-white/10"
                  >
                    إلغاء
                  </button>
                )}
              </div>
            </form>

            <div className="space-y-2">
              {(data?.videos || []).map((v) => (
                <div key={v.id} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#081529] p-4 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-black ${
                          v.format === "reel" ? "bg-blue-500/25 text-blue-300" : "bg-rose-500/25 text-rose-300"
                        }`}
                      >
                        {v.format === "reel" ? "Reels 9:16" : "YouTube 16:9"}
                      </span>
                      <span className="font-extrabold">{v.titleAr}</span>
                    </div>
                    <div className="mt-1 truncate text-slate-400">{v.videoUrl || "لم يُضاف رابط بعد"}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => startEditVideo(v)}
                      className="rounded-lg bg-blue-600/20 p-2 text-blue-300 hover:bg-blue-600/40"
                      aria-label="تعديل"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteVideo(v.id)}
                      className="rounded-lg bg-rose-600/20 p-2 text-rose-300 hover:bg-rose-600/40"
                      aria-label="حذف"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
