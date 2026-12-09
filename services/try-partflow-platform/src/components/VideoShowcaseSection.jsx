import React, { useMemo, useRef, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpLeft, ArrowUpRight, ChevronLeft, ChevronRight, Download, Play, Youtube } from "lucide-react";

const FEATURE_FALLBACK_THUMB = {
  overview: "/screens/thumbs/dashboard.webp",
  pos: "/screens/thumbs/pos.webp",
  vehicleCatalog: "/screens/thumbs/catalog.webp",
  dataImport: "/screens/thumbs/migration.webp",
  dues: "/screens/thumbs/dues.webp",
  bostaIntegration: "/screens/thumbs/einvoicing.webp",
  reports: "/screens/thumbs/financial-reports.webp",
  mobileCompanion: "/screens/thumbs/branches.webp",
};

function extractYoutubeId(url = "") {
  const s = String(url || "").trim();
  if (!s) return "";
  const match = s.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{11})/,
  );
  return match ? match[1] : "";
}

function extractInstagramCode(url = "") {
  const s = String(url || "").trim();
  const match = s.match(/instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)/i);
  return match ? match[1] : "";
}

function extractTikTokId(url = "") {
  const s = String(url || "").trim();
  const match = s.match(/tiktok\.com\/@[^/]+\/video\/(\d+)/i);
  return match ? match[1] : "";
}

function isDirectVideoFile(url = "") {
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(String(url || "").trim());
}

function inferFormat(v) {
  if (v?.format === "reel") return "reel";
  if (v?.format === "youtube") return "youtube";
  const u = String(v?.videoUrl || v?.externalUrl || "").toLowerCase();
  if (/\/shorts\/|instagram\.com\/reel|tiktok\.com|facebook\.com\/reel/.test(u)) return "reel";
  return "youtube";
}

function resolveThumbnail(v) {
  const raw = String(v?.thumbnailUrl || "").trim();
  if (raw) {
    // Auto-upgrade any legacy DB `/screens/foo.png` path to lightweight WebP thumbnail
    const legacyMatch = raw.match(/^\/screens\/([a-z0-9-]+)\.png$/i);
    if (legacyMatch) return `/screens/thumbs/${legacyMatch[1]}.webp`;
    return raw;
  }
  const ytId = extractYoutubeId(v?.videoUrl || v?.externalUrl);
  // mqdefault.jpg (320x180, ~12KB) has native 16:9 framing (no black bars) and loads 3x faster on mobile
  if (ytId) return `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`;
  return FEATURE_FALLBACK_THUMB[v?.featureKey] || "/screens/thumbs/dashboard.webp";
}

function formatDuration(sec) {
  const total = Math.max(0, Number(sec) || 60);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function detectPlatformMeta(url = "", isEn = false) {
  const u = String(url || "").toLowerCase();
  if (u.includes("instagram.com")) {
    return { label: isEn ? "Watch on Instagram" : "شوفه على إنستجرام" };
  }
  if (u.includes("tiktok.com")) {
    return { label: isEn ? "Watch on TikTok" : "شوفه على تيك توك" };
  }
  if (u.includes("facebook.com") || u.includes("fb.watch")) {
    return { label: isEn ? "Watch on Facebook" : "شوفه على فيسبوك" };
  }
  if (u.includes("youtu")) {
    return { label: isEn ? "Watch on YouTube" : "شوفه على يوتيوب" };
  }
  return { label: isEn ? "Open full video" : "افتح الفيديو كامل" };
}

function DarTechMiniAvatar() {
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#041430] ring-1 ring-[#e3e8f0]">
      <svg viewBox="536 248 358 278" className="h-4 w-4" aria-hidden="true">
        <path
          d="M0 0 C88 -0.25 170 -0.47 214 -0.6 C243 -0.8 273 7.4 295 27 C322 52 344 85 344 135 C344 169 331 198 310 224 C295 241 278 251 260 259 C244 264 223 267 155 267 L155 265 C172 251 186 239 194 231 C204 229 221 230 238 228 C255 220 267 213 278 202 C299 180 308 154 307 127 C306 101 294 78 275 60 C255 43 233 36 206 37 L46 37 C32 37 27 34 21 26 L0 0 Z"
          fill="#ffffff"
          transform="translate(542,253)"
        />
        <path
          d="M0 0 L29 29 C31 32 31 35 31 46 L31 199 L0 199 Z"
          fill="#4f95ff"
          transform="translate(596,321)"
        />
      </svg>
    </span>
  );
}

export default function VideoShowcaseSection({ videos = [], lang = "ar", onOpenDownload }) {
  const isEn = lang === "en";
  const sliderRef = useRef(null);
  const [activeVideo, setActiveVideo] = useState(null);

  useEffect(() => {
    if (!activeVideo) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") setActiveVideo(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeVideo]);

  const { youtubeVideos, reelVideos } = useMemo(() => {
    const list = Array.isArray(videos) ? videos : [];
    const yt = [];
    const rl = [];
    for (const v of list) {
      if (inferFormat(v) === "reel") rl.push(v);
      else yt.push(v);
    }
    // Put videos that already have a real URL first
    yt.sort((a, b) => Number(Boolean(b.videoUrl)) - Number(Boolean(a.videoUrl)));
    rl.sort((a, b) => Number(Boolean(b.videoUrl)) - Number(Boolean(a.videoUrl)));
    return { youtubeVideos: yt, reelVideos: rl };
  }, [videos]);

  if (youtubeVideos.length === 0 && reelVideos.length === 0) return null;

  const scrollSlider = (dir) => {
    const el = sliderRef.current;
    if (!el) return;
    const delta = 380 * dir;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  const renderPlayerBody = (video) => {
    const url = String(video?.videoUrl || "").trim();
    const ytId = extractYoutubeId(url);
    const igCode = extractInstagramCode(url);
    const ttId = extractTikTokId(url);

    if (url && isDirectVideoFile(url)) {
      return (
        <video
          src={url}
          controls
          autoPlay
          playsInline
          preload="metadata"
          className="h-full w-full bg-black object-contain"
        />
      );
    }

    if (ytId) {
      return (
        <iframe
          src={`https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0&modestbranding=1`}
          title={isEn ? video.titleEn || video.titleAr : video.titleAr}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          className="h-full w-full border-0"
        />
      );
    }

    if (igCode) {
      return (
        <iframe
          src={`https://www.instagram.com/reel/${igCode}/embed/`}
          title={isEn ? video.titleEn || video.titleAr : video.titleAr}
          allowFullScreen
          className="h-full w-full border-0 bg-black"
        />
      );
    }

    if (ttId) {
      return (
        <iframe
          src={`https://www.tiktok.com/embed/v2/${ttId}`}
          title={isEn ? video.titleEn || video.titleAr : video.titleAr}
          allowFullScreen
          className="h-full w-full border-0 bg-black"
        />
      );
    }

    // Preview fallback when a drafted video doesn't have a live URL yet
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#041430] p-6 text-center">
        <img
          src={resolveThumbnail(video)}
          alt={isEn ? video.titleEn || video.titleAr : video.titleAr}
          className="absolute inset-0 h-full w-full object-cover opacity-25 blur-[2px]"
        />
        <div className="relative z-10 max-w-xs space-y-3">
          <span className="inline-flex rounded-full border border-[#9bc4ff]/30 bg-[#0a4fd1]/25 px-3 py-1 text-[11px] font-semibold text-[#b4d2ff]">
            {isEn ? "Uploading soon" : "جاري تجهيز الفيديو"}
          </span>
          <p className="text-sm font-semibold leading-relaxed text-white">
            {isEn
              ? video.descriptionEn || video.descriptionAr || "Try this feature live right now inside the free trial."
              : video.descriptionAr || "تقدر تجرّب الميزة دي لايف دلوقتي جوه النسخة التجريبية المجانية."}
          </p>
          {onOpenDownload && (
            <button
              type="button"
              onClick={() => {
                setActiveVideo(null);
                onOpenDownload();
              }}
              className="mt-2 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#041430] transition hover:bg-[#b4d2ff]"
            >
              <Download className="h-3.5 w-3.5 text-[#0a4fd1]" />
              {isEn ? "Try PartFlow Free" : "جرّب PartFlow مجانًا"}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mt-14 md:mt-20">
      {/* ── PART A: YOUTUBE-TEMPLATE HORIZONTAL SLIDER ─────────────────── */}
      {youtubeVideos.length > 0 && (
        <div className="border-t border-[#e3e8f0] pt-12 md:pt-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#e3e8f0] bg-white py-1 px-2.5 text-[11px] font-medium text-[#041430]">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-[#FF0000] text-white">
                  <Play className="h-2.5 w-2.5 fill-white" />
                </span>
                <span>{isEn ? "YouTube Walkthroughs" : "فيديوهات الشرح · يوتيوب"}</span>
              </div>
              <h3 className="mt-3 whitespace-nowrap text-[clamp(18.5px,5.1vw,30px)] font-medium tracking-[-0.025em] text-[#041430]">
                {isEn ? "Watch PartFlow step by step." : "شوف شرح PartFlow خطوة بخطوة."}
              </h3>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollSlider(isEn ? -1 : 1)}
                aria-label={isEn ? "Previous videos" : "السابق"}
                className="grid h-10 w-10 place-items-center rounded-full border border-[#dce3ee] bg-white text-[#041430] shadow-sm transition hover:border-[#0a4fd1] hover:text-[#0a4fd1]"
              >
                {isEn ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => scrollSlider(isEn ? 1 : -1)}
                aria-label={isEn ? "Next videos" : "التالي"}
                className="grid h-10 w-10 place-items-center rounded-full border border-[#dce3ee] bg-white text-[#041430] shadow-sm transition hover:border-[#0a4fd1] hover:text-[#0a4fd1]"
              >
                {isEn ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div
            ref={sliderRef}
            className="mt-7 flex snap-x snap-mandatory gap-5 overflow-x-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {youtubeVideos.map((v) => {
              const title = isEn ? v.titleEn || v.titleAr : v.titleAr;
              const thumb = resolveThumbnail(v);
              const hasLiveUrl = Boolean(String(v.videoUrl || "").trim());

              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveVideo({ ...v, _resolvedFormat: "youtube" })}
                  className={`group w-[300px] shrink-0 snap-start overflow-hidden rounded-[22px] border border-[#e3e8f0] bg-white p-3 transition duration-300 hover:-translate-y-1 hover:border-[#b4d2ff] hover:shadow-[0_18px_40px_rgba(4,20,48,0.09)] sm:w-[350px] ${
                    isEn ? "text-left" : "text-right"
                  }`}
                >
                  {/* 16:9 YouTube Thumbnail Frame */}
                  <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-[#041430]">
                    <img
                      src={thumb}
                      alt={title}
                      loading="lazy"
                      decoding="async"
                      width={360}
                      height={202}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#041430]/70 via-[#041430]/15 to-transparent transition group-hover:from-[#041430]/55" />

                    {/* Top status pill */}
                    <div className={`absolute top-2.5 flex items-center gap-1.5 ${isEn ? "left-2.5" : "right-2.5"}`}>
                      {hasLiveUrl ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FF0000] px-2.5 py-0.5 text-[10px] font-semibold text-white shadow">
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          {isEn ? "Watch Now" : "شغّال الآن"}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#041430]/80 px-2.5 py-0.5 text-[10px] font-medium text-blue-100 backdrop-blur">
                          {isEn ? "Preview" : "قريبًا"}
                        </span>
                      )}
                    </div>

                    {/* Centered YouTube Play Badge */}
                    <div className="absolute inset-0 grid place-items-center">
                      <span
                        className={`grid h-11 w-16 place-items-center rounded-2xl shadow-[0_10px_26px_rgba(0,0,0,0.38)] transition duration-300 group-hover:scale-110 ${
                          hasLiveUrl ? "bg-[#FF0000]/95 text-white" : "bg-[#041430]/85 text-white backdrop-blur"
                        }`}
                      >
                        <Play className="h-5 w-5 fill-white" />
                      </span>
                    </div>

                    {/* YouTube Duration Badge */}
                    <span
                      dir="ltr"
                      className={`absolute bottom-2.5 rounded-md bg-black/85 px-2 py-0.5 font-latin text-[11px] font-semibold text-white ${
                        isEn ? "right-2.5" : "left-2.5"
                      }`}
                    >
                      {formatDuration(v.durationSec)}
                    </span>
                  </div>

                  {/* YouTube Channel & Metadata Footer */}
                  <div className="mt-3.5 flex items-start gap-3 px-1 pb-1">
                    <DarTechMiniAvatar />
                    <div className="min-w-0 flex-1">
                      <h4 className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#041430] transition group-hover:text-[#0a4fd1]">
                        {title}
                      </h4>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#64748b]">
                        <span className="font-latin font-medium">DarTech · PartFlow</span>
                        {v.planTier && (
                          <>
                            <span>•</span>
                            <span className="uppercase text-[#063a9e]">{v.planTier}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── PART B: STAGGERED 9:16 VERTICAL REELS SHOWCASE ─────────────── */}
      {reelVideos.length > 0 && (
        <div className="mt-14 border-t border-[#e3e8f0] pt-12 md:mt-20 md:pt-16">
          <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
            <h3 className="text-2xl font-bold tracking-[-0.02em] text-[#041430] sm:text-4xl">
              {isEn ? (
                <>
                  See it live <span className="text-[#0a4fd1]">before</span> you install
                </>
              ) : (
                <>
                  شوفه شغّال <span className="text-[#0a4fd1]">قبل</span> ما تحمّله
                </>
              )}
            </h3>
            <p className="max-w-sm text-xs leading-relaxed text-[#64748b] sm:text-sm">
              {isEn
                ? "Short reels from our page answering the most common shop-owner questions."
                : "فيديوهات قصيرة من صفحتنا، بتجاوب على أكتر أسئلة بتوصلنا."}
            </p>
          </div>

          <div className="mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mt-12 lg:grid lg:grid-cols-4 lg:items-start lg:gap-6 lg:overflow-visible lg:pb-0">
            {reelVideos.map((reel, idx) => {
              const title = isEn ? reel.titleEn || reel.titleAr : reel.titleAr;
              const thumb = resolveThumbnail(reel);
              const externalLink = reel.externalUrl || reel.videoUrl || "";
              const platform = detectPlatformMeta(externalLink, isEn);

              return (
                <div
                  key={reel.id}
                  className={`flex w-[240px] shrink-0 snap-center flex-col sm:w-[260px] lg:w-auto ${
                    idx % 2 === 1 ? "lg:mt-10" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveVideo({ ...reel, _resolvedFormat: "reel" })}
                    className={`group relative aspect-[9/15] w-full overflow-hidden rounded-[26px] bg-[#071a38] shadow-[0_20px_48px_rgba(4,20,48,0.14)] transition duration-300 hover:-translate-y-1.5 hover:shadow-[0_26px_58px_rgba(10,79,209,0.24)] ${
                      isEn ? "text-left" : "text-right"
                    }`}
                  >
                    <img
                      src={thumb}
                      alt={title}
                      loading="lazy"
                      decoding="async"
                      width={320}
                      height={533}
                      className="h-full w-full object-cover object-center transition duration-700 group-hover:scale-105"
                    />
                    {/* Signature Royal-Blue Studio Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-b from-[#0b3ea8]/35 via-[#072668]/45 to-[#041430]/95" />

                    {/* Centered Crisp White Play Button with Blue Triangle */}
                    <div className="absolute inset-0 grid place-items-center">
                      <span className="grid h-14 w-14 place-items-center rounded-full bg-white text-[#0a4fd1] shadow-[0_12px_30px_rgba(0,0,0,0.32)] transition duration-300 group-hover:scale-110">
                        <Play className="h-5 w-5 translate-x-[1px] fill-[#0a4fd1]" />
                      </span>
                    </div>

                    {/* Bottom Editorial Title & Duration */}
                    <div className="absolute inset-x-0 bottom-0 p-5">
                      <h4 className="line-clamp-3 text-lg font-bold leading-snug text-white drop-shadow-sm">
                        {title}
                      </h4>
                      <div className="mt-2.5 flex items-center justify-end gap-1.5 font-latin text-xs font-medium text-blue-100/90">
                        <span dir="ltr">{formatDuration(reel.durationSec)}</span>
                        <Play className="h-2.5 w-2.5 fill-current" />
                      </div>
                    </div>
                  </button>

                  {/* External Social Link Directly Underneath Card */}
                  <div className={`mt-2.5 px-1 ${isEn ? "text-right" : "text-left"}`}>
                    {externalLink ? (
                      <a
                        href={externalLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#526177] underline decoration-[#cbd5e1] underline-offset-4 transition hover:text-[#0a4fd1] hover:decoration-[#0a4fd1]"
                      >
                        {isEn ? (
                          <>
                            <span>{platform.label}</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </>
                        ) : (
                          <>
                            <span>{platform.label}</span>
                            <ArrowUpLeft className="h-3 w-3" />
                          </>
                        )}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveVideo({ ...reel, _resolvedFormat: "reel" })}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7b8aa1] transition hover:text-[#0a4fd1]"
                      >
                        {isEn ? "Preview reel" : "معاينة سريعة"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── PART C: IN-PAGE VIDEO PLAYER MODAL (REEL 9:16 + YOUTUBE 16:9) ─ */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {activeVideo && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setActiveVideo(null)}
                className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto overscroll-contain bg-[#0b192c]/82 p-3 backdrop-blur-md sm:p-5"
                dir={isEn ? "ltr" : "rtl"}
                role="dialog"
                aria-modal="true"
              >
                {activeVideo._resolvedFormat === "reel" ? (
                  <motion.div
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[380px] flex-col overflow-hidden rounded-[24px] border border-white/12 bg-[#0b1d38] p-3.5 text-white shadow-[0_32px_90px_rgba(0,0,0,0.6)] sm:rounded-[28px] sm:p-4"
                  >
                    {/* Top Header with Ringed Close Pill */}
                    <div className="mb-3 flex shrink-0 items-center justify-between gap-3 px-1">
                      <span className="truncate text-xs font-bold text-white sm:text-sm">
                        {isEn ? activeVideo.titleEn || activeVideo.titleAr : activeVideo.titleAr}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveVideo(null)}
                        className="shrink-0 rounded-full border border-white/40 bg-[#122e59] px-3.5 py-1.5 text-xs font-semibold text-white ring-2 ring-[#2563eb]/60 ring-offset-2 ring-offset-[#0b1d38] transition hover:bg-[#1a417d]"
                      >
                        {isEn ? "Close" : "اقفل"}
                      </button>
                    </div>

                    {/* Vertical 9:16 Viewport — Clamped to Mobile Screen */}
                    <div className="mx-auto aspect-[9/16] max-h-[64dvh] w-full overflow-hidden rounded-2xl bg-black">
                      {renderPlayerBody(activeVideo)}
                    </div>

                    {/* Modal Footer */}
                    <div className="mt-3 flex shrink-0 items-center justify-between gap-3 px-1 text-[11px] text-blue-100/80">
                      <span>{isEn ? "Short walkthrough by DarTech." : "الفيديو بالعامية المصرية."}</span>
                      {(activeVideo.externalUrl || activeVideo.videoUrl) && (
                        <a
                          href={activeVideo.externalUrl || activeVideo.videoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-white underline underline-offset-4 hover:text-[#9bc4ff]"
                        >
                          <span>{detectPlatformMeta(activeVideo.externalUrl || activeVideo.videoUrl, isEn).label}</span>
                          {isEn ? <ArrowUpRight className="h-3 w-3" /> : <ArrowUpLeft className="h-3 w-3" />}
                        </a>
                      )}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] border border-white/12 bg-[#0b1d38] p-3.5 text-white shadow-[0_32px_90px_rgba(0,0,0,0.6)] sm:rounded-[28px] sm:p-5"
                  >
                    <div className="mb-3 flex shrink-0 items-center justify-between gap-3 px-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <Youtube className="h-5 w-5 shrink-0 text-[#FF0000]" />
                        <span className="truncate text-xs font-bold text-white sm:text-base">
                          {isEn ? activeVideo.titleEn || activeVideo.titleAr : activeVideo.titleAr}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveVideo(null)}
                        className="shrink-0 rounded-full border border-white/40 bg-[#122e59] px-3.5 py-1.5 text-xs font-semibold text-white ring-2 ring-[#2563eb]/60 ring-offset-2 ring-offset-[#0b1d38] transition hover:bg-[#1a417d]"
                      >
                        {isEn ? "Close" : "اقفل"}
                      </button>
                    </div>

                    <div className="aspect-video max-h-[56dvh] w-full shrink-0 overflow-hidden rounded-2xl bg-black">
                      {renderPlayerBody(activeVideo)}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 overflow-y-auto px-1 text-xs text-blue-100/80">
                      <span className="leading-relaxed">
                        {activeVideo.descriptionAr || (isEn ? "Official PartFlow walkthrough" : "فيديو شرح رسمي من دار تيك")}
                      </span>
                      <div className="flex shrink-0 items-center gap-3">
                        {(activeVideo.externalUrl || activeVideo.videoUrl) && (
                          <a
                            href={activeVideo.externalUrl || activeVideo.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-white underline underline-offset-4 hover:text-[#9bc4ff]"
                          >
                            <span>{detectPlatformMeta(activeVideo.externalUrl || activeVideo.videoUrl, isEn).label}</span>
                            {isEn ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowUpLeft className="h-3.5 w-3.5" />}
                          </a>
                        )}
                        {onOpenDownload && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveVideo(null);
                              onOpenDownload();
                            }}
                            className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#041430] transition hover:bg-[#b4d2ff]"
                          >
                            {isEn ? "Try Free" : "جرّب مجانًا"}
                          </button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
