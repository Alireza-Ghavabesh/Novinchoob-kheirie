import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Paperclip,
  Play,
  X,
} from 'lucide-react';
import { formatBytesCompact } from '../utils/publicFormConfig';
import { MediaKind, getMediaKind } from '../utils/media';
import { toPersianDigits } from '../utils/persian';

/**
 * Lightweight touch-swipe detector used by the lightbox stage.
 * Calls `onSwipeLeft` when the finger travels leftwards (next slide in LTR visual order)
 * and `onSwipeRight` for the opposite direction.
 */
export function createSwipeHandlers(handlers: {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  threshold?: number;
}): Pick<React.DOMAttributes<HTMLElement>, 'onTouchStart' | 'onTouchEnd'> {
  const threshold = handlers.threshold ?? 45;
  let startX = 0;
  let startY = 0;
  let active = false;
  return {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      const t = e.touches[0];
      if (!t) return;
      startX = t.clientX;
      startY = t.clientY;
      active = true;
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      if (!active) return;
      active = false;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy)) return;
      if (dx < 0) handlers.onSwipeLeft?.();
      else handlers.onSwipeRight?.();
    },
  };
}

export interface GalleryMediaItem {
  fileUrl: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
}

interface MediaGalleryProps {
  items: GalleryMediaItem[];
  /** Optional heading shown in the toolbar (e.g. report title / sequence). */
  caption?: string;
  /** Smaller toolbar / no title, used inside cards and forms. */
  compact?: boolean;
  /** Fired when the user clicks a real document (opens in new tab). */
  onOpenDocument?: (item: GalleryMediaItem) => void;
  className?: string;
}

type GallerySlide = GalleryMediaItem & { mediaKind: MediaKind };

const isImageSlide = (slide: GallerySlide) => slide.mediaKind === 'image';
const isVideoSlide = (slide: GallerySlide) => slide.mediaKind === 'video';

/** Build a safe, ordered slide list out of raw attachments. */
export function buildGallerySlides(items: GalleryMediaItem[]): GallerySlide[] {
  return (items || [])
    .filter((i) => Boolean(i && i.fileUrl))
    .map((i) => ({ ...i, mediaKind: getMediaKind(i) }))
    .sort((a, b) => {
      const rank = (k: MediaKind) => (k === 'image' ? 0 : k === 'video' ? 1 : 2);
      return rank(a.mediaKind) - rank(b.mediaKind);
    });
}

export const MediaGallery: React.FC<MediaGalleryProps> = ({
  items,
  caption,
  compact = false,
  onOpenDocument,
  className = '',
}) => {
  const slides = useMemo(() => buildGallerySlides(items || []), [items]);
  const mediaSlides = useMemo(() => slides.filter((s) => s.mediaKind !== 'document'), [slides]);
  const documents = useMemo(() => slides.filter((s) => s.mediaKind === 'document'), [slides]);
  const counts = {
    image: slides.filter(isImageSlide).length,
    video: slides.filter(isVideoSlide).length,
  };
  const mediaKey = mediaSlides.map((s) => s.fileUrl).join('|');

  // Thumbnail strip state (works with any number of media slides)
  const [startIdx, setStartIdx] = useState(0);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    setStartIdx(0);
    setLightboxIdx(null);
  }, [mediaKey]);

  const visibleMedia = useMemo(() => {
    if (mediaSlides.length <= 6) return mediaSlides;
    const windowItems = mediaSlides.slice(startIdx, startIdx + 6);
    if (windowItems.length < 6) {
      return [...mediaSlides.slice(Math.max(0, mediaSlides.length - 6))];
    }
    return windowItems;
  }, [mediaSlides, startIdx]);

  const canScrollLeft = startIdx > 0;
  const canScrollRight = startIdx + 6 < mediaSlides.length;

  const openLightbox = (slide: GallerySlide) => {
    const idx = mediaSlides.findIndex((s) => s.fileUrl === slide.fileUrl);
    if (idx >= 0) setLightboxIdx(idx);
  };

  return (
    <div className={`space-y-2.5 ${className}`}>
      {(mediaSlides.length > 0 || documents.length > 0) && !compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-slate-500" />
              <span>مستندات پیوست‌شده ({toPersianDigits(slides.length)} فایل)</span>
            </span>
            {counts.image > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-bold">
                <ImageIcon className="w-3 h-3" />
                {toPersianDigits(counts.image)} تصویر
              </span>
            )}
            {counts.video > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-violet-800 text-[10px] font-bold">
                <Film className="w-3 h-3" />
                {toPersianDigits(counts.video)} ویدیو
              </span>
            )}
            {documents.length > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold">
                <FileText className="w-3 h-3" />
                {toPersianDigits(documents.length)} سند
              </span>
            )}
          </div>
          {mediaSlides.length > 0 && (
            <span className="text-[10px] text-slate-500">
              روی هر تصویر / ویدیو کلیک کنید تا در گالری اسلایدری نمایش داده شود
            </span>
          )}
        </div>
      )}

      {mediaSlides.length > 0 && (
        <div className="relative">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {visibleMedia.map((slide) => (
              <button
                key={`${slide.fileUrl}-${startIdx}`}
                type="button"
                onClick={() => openLightbox(slide)}
                className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shadow-sm hover:shadow-md hover:border-emerald-300 transition cursor-pointer"
                title={slide.fileName || 'مشاهده در گالری'}
              >
                {isImageSlide(slide) ? (
                  <img
                    src={slide.fileUrl}
                    alt={slide.fileName || 'تصویر گزارش'}
                    loading="lazy"
                    className="w-full h-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 flex flex-col items-center justify-center gap-1.5">
                    <div className="w-8 h-8 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                      <Play className="w-4 h-4 text-white translate-x-[1px]" />
                    </div>
                    <span className="text-[9px] font-bold text-slate-300 px-2 truncate max-w-full">
                      {slide.fileName || 'ویدیو'}
                    </span>
                  </div>
                )}
                <span className="absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/20 transition" />
                <span className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-950/70 backdrop-blur-sm text-[9px] font-bold text-white">
                  {isImageSlide(slide) ? (
                    <ImageIcon className="w-2.5 h-2.5" />
                  ) : (
                    <Film className="w-2.5 h-2.5" />
                  )}
                </span>
                <span className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 transition bg-slate-950/70 backdrop-blur-sm text-white rounded-md p-1">
                  <Maximize2 className="w-3 h-3" />
                </span>
              </button>
            ))}
          </div>

          {mediaSlides.length > 6 && (
            <>
              <span className="absolute top-1.5 right-1.5 z-20 bg-emerald-600/95 text-white text-[10px] font-black rounded-lg px-2 py-0.5 shadow pointer-events-none">
                {toPersianDigits(mediaSlides.length)} رسانه
              </span>
              {canScrollLeft && (
                <button
                  type="button"
                  onClick={() => setStartIdx((i) => Math.max(0, i - 6))}
                  className="absolute -right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/95 border border-slate-200 shadow-md flex items-center justify-center text-slate-700 hover:bg-emerald-50 cursor-pointer z-10"
                  title="تصاویر قبلی"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
              {canScrollRight && (
                <button
                  type="button"
                  onClick={() => setStartIdx((i) => i + 6)}
                  className="absolute -left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/95 border border-slate-200 shadow-md flex items-center justify-center text-slate-700 hover:bg-emerald-50 cursor-pointer z-10"
                  title="تصاویر بعدی"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      )}

      {documents.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {documents.map((doc, idx) => {
            const content = (
              <>
                <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="font-semibold truncate max-w-[160px]">{doc.fileName || 'سند'}</span>
                {doc.fileSize ? (
                  <span className="text-[9px] text-slate-400 shrink-0">
                    {formatBytesCompact(doc.fileSize)}
                  </span>
                ) : null}
                <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
              </>
            );
            return onOpenDocument ? (
              <button
                key={`${doc.fileUrl}-${idx}`}
                type="button"
                onClick={() => onOpenDocument(doc)}
                className="inline-flex items-center gap-1.5 bg-white border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/60 rounded-lg px-2 py-1 text-[11px] text-slate-800 transition cursor-pointer"
              >
                {content}
              </button>
            ) : (
              <a
                key={`${doc.fileUrl}-${idx}`}
                href={doc.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 bg-white border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/60 rounded-lg px-2 py-1 text-[11px] text-slate-800 transition"
              >
                {content}
              </a>
            );
          })}
        </div>
      )}

      {lightboxIdx !== null && mediaSlides.length > 0 && (
        <MediaLightbox
          slides={mediaSlides}
          documents={documents}
          initialIndex={Math.min(lightboxIdx, mediaSlides.length - 1)}
          caption={caption}
          onClose={() => setLightboxIdx(null)}
          onOpenDocument={onOpenDocument}
        />
      )}
    </div>
  );
};

interface MediaLightboxProps {
  slides: GallerySlide[];
  documents: GallerySlide[];
  initialIndex: number;
  caption?: string;
  onClose: () => void;
  onOpenDocument?: (item: GalleryMediaItem) => void;
}

const MediaLightbox: React.FC<MediaLightboxProps> = ({
  slides,
  documents,
  initialIndex,
  caption,
  onClose,
  onOpenDocument,
}) => {
  const safeInitial = Math.min(Math.max(0, initialIndex), Math.max(0, slides.length - 1));
  const [index, setIndex] = useState<number>(safeInitial);
  const [animKey, setAnimKey] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [isFullscreenMode, setIsFullscreenMode] = useState(false);
  const [slideError, setSlideError] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const thumbRailRef = useRef<HTMLDivElement>(null);
  const activeThumbRef = useRef<HTMLButtonElement>(null);

  const total = slides.length;
  const current = slides[index] || slides[0];
  const currentIsImage = current ? isImageSlide(current) : true;
  const visibleDocuments = trayOpen ? documents : [];

  const goTo = useCallback(
    (next: number, dir: 'next' | 'prev') => {
      if (total === 0) return;
      const normalized = ((next % total) + total) % total;
      setIndex(normalized);
      setImgLoaded(false);
      setSlideError(false);
      setAnimKey((k) => k + 1);
    },
    [total]
  );

  const goNext = useCallback(() => goTo(index + 1, 'next'), [goTo, index]);
  const goPrev = useCallback(() => goTo(index - 1, 'prev'), [goTo, index]);

  useEffect(() => {
    setIndex(safeInitial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides.map((s) => s.fileUrl).join('|')]);

  // Keyboard navigation + Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // RTL-friendly: prevent scroll; left arrow = previous slide in DOM order
        e.preventDefault();
        const target = e.target as HTMLElement | null;
        if (target && /input|textarea/i.test(target.tagName)) return;
        if (e.key === 'ArrowLeft') goPrev();
        else goNext();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goTo(0, 'prev');
      } else if (e.key === 'End') {
        e.preventDefault();
        goTo(total - 1, 'next');
      }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [goNext, goPrev, goTo, onClose, total]);

  // Keep the active thumbnail visible in the rail
  useEffect(() => {
    const rail = thumbRailRef.current;
    const thumb = activeThumbRef.current;
    if (!rail || !thumb) return;
    const railLeft = rail.scrollLeft;
    const railRight = railLeft + rail.clientWidth;
    const thumbLeft = thumb.offsetLeft;
    const thumbRight = thumbLeft + thumb.offsetWidth;
    if (thumbLeft < railLeft) rail.scrollTo({ left: thumbLeft - 8, behavior: 'smooth' });
    else if (thumbRight > railRight) rail.scrollTo({ left: thumbRight - rail.clientWidth + 8, behavior: 'smooth' });
  }, [index, isFullscreenMode]);

  const swipeHandlers = createSwipeHandlers({
    onSwipeLeft: () => goNext(),
    onSwipeRight: () => goPrev(),
  });

  const handleDownload = () => {
    if (!current) return;
    const link = document.createElement('a');
    link.href = current.fileUrl;
    link.download = current.fileName || 'media';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!current) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[240] flex flex-col bg-slate-950/95 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="گالری رسانه‌های گزارش پروژه"
      dir="rtl"
    >
      {/* Soft ambient glow behind the slider */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-teal-500/10 blur-3xl" />
      </div>

      <div className="relative flex-1 flex flex-col min-h-0">
        {/* HEADER */}
        <div className="shrink-0 px-3 sm:px-5 pt-3 sm:pt-4 pb-2 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shrink-0">
              <ImageIcon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-white font-bold text-sm sm:text-base truncate">
                گالری مستندات گزارش
              </div>
              <div className="text-emerald-200/80 text-[10px] sm:text-[11px] flex items-center gap-2">
                <span className="font-bold">
                  {toPersianDigits(index + 1)} / {toPersianDigits(total)}
                </span>
                {caption && (
                  <>
                    <span className="w-1 h-1 rounded-full bg-emerald-300/60" />
                    <span className="truncate">{caption}</span>
                  </>
                )}
                {calValue(current.fileUrl) && (
                  <>
                    <span className="hidden sm:inline w-1 h-1 rounded-full bg-emerald-300/60" />
                    <span className="font-mono hidden sm:inline" dir="ltr">
                      {calValue(current.fileUrl)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFullscreenMode((v) => !v)}
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer"
              title={isFullscreenMode ? 'نمایش با حاشیه' : 'نمای تمام‌صفحه'}
            >
              {isFullscreenMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer"
              title="دانلود همین فایل"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/30 flex items-center justify-center transition cursor-pointer"
              title="بستن گالری (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* STAGE */}
        <div
          className="relative flex-1 min-h-0 flex items-center justify-center select-none px-1 sm:px-4 pb-2"
          dir="ltr"
          {...swipeHandlers}
        >
          {total > 1 && (
            <button
              type="button"
              onClick={goNext}
              className="absolute left-2 sm:left-4 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/10 hover:bg-white/25 text-white backdrop-blur-md border border-white/15 flex items-center justify-center shadow-xl transition cursor-pointer"
              title="بعدی (→)"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <div
            className={`relative h-full w-full flex items-center justify-center overflow-hidden ${
              isFullscreenMode ? '' : 'py-1'
            }`}
            style={{ maxHeight: 'calc(100dvh - 215px)' }}
          >
            {currentIsImage ? (
              <>
                {!imgLoaded && !slideError && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-10 h-10 border-4 border-emerald-400/70 border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
                {slideError ? (
                  <div className="text-center text-slate-300 space-y-2">
                    <ImageIcon className="w-12 h-12 mx-auto opacity-40" />
                    <p className="text-sm">این تصویر قابل نمایش نیست.</p>
                    <a
                      href={current.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-emerald-300 underline text-xs"
                    >
                      باز کردن در تب جدید
                    </a>
                  </div>
                ) : (
                  <img
                    key={`${current.fileUrl}-${animKey}`}
                    src={current.fileUrl}
                    draggable={false}
                    alt={current.fileName || 'تصویر گزارش'}
                    onLoad={() => setImgLoaded(true)}
                    onError={() => setSlideError(true)}
                    className={`max-h-full max-w-full object-contain rounded-2xl shadow-2xl ring-1 ring-white/10 transition-opacity duration-300 ${
                      imgLoaded ? 'opacity-100' : 'opacity-0'
                    } ${animKey > 0 ? 'animate-in fade-in zoom-in-95 duration-200' : ''}`}
                  />
                )}
              </>
            ) : (
              <div
                key={`${current.fileUrl}-${animKey}`}
                className="relative w-full max-w-4xl flex flex-col items-center justify-center"
              >
                <video
                  src={current.fileUrl}
                  controls
                  autoPlay
                  playsInline
                  crossOrigin="anonymous"
                  className="max-h-full w-full rounded-2xl shadow-2xl bg-black ring-1 ring-white/10"
                  style={{ maxHeight: 'calc(100dvh - 230px)' }}
                />
                <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-300">
                  <Film className="w-4 h-4 text-violet-300" />
                  <span className="truncate max-w-[280px]">{current.fileName || 'ویدیوی گزارش'}</span>
                  {current.fileSize ? (
                    <span className="text-slate-500">({formatBytesCompact(current.fileSize)})</span>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {total > 1 && (
            <button
              type="button"
              onClick={goPrev}
              className="absolute right-2 sm:right-4 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/10 hover:bg-white/25 text-white backdrop-blur-md border border-white/15 flex items-center justify-center shadow-xl transition cursor-pointer"
              title="قبلی (←)"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>

        {/* FOOTER */}
        <div className="shrink-0 px-3 sm:px-5 pb-3 sm:pb-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 border border-white/10 font-bold text-white">
                {currentIsImage ? <ImageIcon className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                {currentIsImage ? 'تصویر' : 'ویدیو'}
              </span>
              <span className="truncate max-w-[220px] sm:max-w-[420px] text-slate-200 font-semibold">
                {current.fileName || 'فایل رسانه'}
              </span>
              {current.fileSize ? (
                <span className="text-slate-500">({formatBytesCompact(current.fileSize)})</span>
              ) : null}
            </div>

            {documents.length > 0 && (
              <button
                type="button"
                onClick={() => setTrayOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold transition cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                اسناد و فایل‌های دیگر ({toPersianDigits(documents.length)})
              </button>
            )}
          </div>

          {trayOpen && documents.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto rounded-xl bg-white/5 border border-white/10 p-2">
              {visibleDocuments.map((doc, dIdx) => (
                <a
                  key={`${doc.fileUrl}-${dIdx}`}
                  href={doc.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onOpenDocument ? () => onOpenDocument(doc) : undefined}
                  className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white"
                >
                  <FileText className="w-3 h-3 text-emerald-300" />
                  <span className="max-w-[180px] truncate">{doc.fileName || 'سند'}</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              ))}
            </div>
          )}

          <div
            ref={thumbRailRef}
            dir="ltr"
            className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 pt-0.5 px-0.5 [scrollbar-width:thin]"
          >
            {slides.map((slide, i) => (
              <button
                key={`${slide.fileUrl}-${i}`}
                ref={i === index ? activeThumbRef : undefined}
                type="button"
                onClick={() => goTo(i, i > index ? 'next' : 'prev')}
                className={`relative shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border-2 transition cursor-pointer ${
                  i === index
                    ? 'border-emerald-400 ring-2 ring-emerald-400/40 scale-[1.03]'
                    : 'border-white/15 hover:border-white/40 opacity-80 hover:opacity-100'
                }`}
                title={slide.fileName || `اسلاید ${i + 1}`}
              >
                {isImageSlide(slide) ? (
                  <img
                    src={slide.fileUrl}
                    alt={slide.fileName || ''}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-slate-800 flex items-center justify-center">
                    <Play className="w-4 h-4 text-white" />
                  </div>
                )}
                {isVideoSlide(slide) && (
                  <span className="absolute bottom-0.5 left-0.5 bg-black/70 rounded px-1 text-[8px] text-white font-bold">
                    ویدیو
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
            <span className="hidden sm:inline">
              کلیدهای ← → برای جابه‌جایی، Esc برای بستن، روی موبایل بکشید (Swipe)
            </span>
            <span className="sm:hidden">برای جابه‌جایی اسلایدها بکشید</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

/** Formats the /api/uploads file name into a compact readable timestamp. */
function calValue(fileUrl: string): string {
  const match = /up-(\d+)-/.exec(fileUrl || '');
  if (!match) return '';
  const ts = Number(match[1]);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  try {
    const d = new Date(ts);
    return `${d.toLocaleDateString('fa-IR')} ${d.toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  } catch {
    return '';
  }
}

export default MediaGallery;
