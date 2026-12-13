/**
 * Helpers for classifying project report attachments into media types
 * (image / video / audio / document) so they can be rendered in rich
 * galleries and sliders instead of plain download links.
 */

export type MediaKind = 'image' | 'video' | 'audio' | 'document';

export interface MediaLike {
  fileUrl?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
}

const IMAGE_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'apng', 'heic', 'heif',
];
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v', 'ogg', 'ogv', 'avi', 'mkv'];
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'];

/** Extracts a lower-cased file extension from a URL or file name (without the dot). */
export function getMediaExtension(source?: string | null): string {
  const raw = String(source || '').split('?')[0].split('#')[0].trim();
  if (!raw) return '';
  const lastSegment = raw.split('/').pop() || raw;
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === lastSegment.length - 1) return '';
  return lastSegment.slice(dotIdx + 1).toLowerCase();
}

/**
 * Determines the renderable media kind of an attachment.
 * MIME type wins when it is explicit; otherwise the file extension is used.
 */
export function getMediaKind(item: MediaLike | null | undefined): MediaKind {
  if (!item) return 'document';
  const mime = String(item.mimeType || '').toLowerCase().trim();
  if (mime) {
    if (mime === 'image' || mime.startsWith('image/')) return 'image';
    if (mime === 'video' || mime.startsWith('video/')) return 'video';
    if (mime === 'audio' || mime.startsWith('audio/')) return 'audio';
    // Explicit non-media mime types (pdf, docx, zip, ...) stay documents,
    // but generic octet-stream falls back to extension detection below.
    if (!mime.startsWith('application/octet-stream') && !mime.startsWith('application/binary')) {
      return 'document';
    }
  }
  const ext = getMediaExtension(item.fileName) || getMediaExtension(item.fileUrl);
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  return 'document';
}

export function isGalleryMedia(item: MediaLike | null | undefined): boolean {
  const kind = getMediaKind(item);
  return kind === 'image' || kind === 'video';
}

export interface MediaTotals {
  images: number;
  videos: number;
  audios: number;
  documents: number;
  media: number;
  total: number;
}

/** Counts attachments by media kind. */
export function countByMediaKind(items: Array<MediaLike | null | undefined>): MediaTotals {
  const totals: MediaTotals = {
    images: 0,
    videos: 0,
    audios: 0,
    documents: 0,
    media: 0,
    total: 0,
  };
  for (const item of items) {
    if (!item || !item.fileUrl) continue;
    totals.total += 1;
    const kind = getMediaKind(item);
    if (kind === 'image') totals.images += 1;
    else if (kind === 'video') totals.videos += 1;
    else if (kind === 'audio') totals.audios += 1;
    else totals.documents += 1;
    if (kind === 'image' || kind === 'video') totals.media += 1;
  }
  return totals;
}

/** Short Persian badge label per media kind. */
export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  image: 'تصویر',
  video: 'ویدیو',
  audio: 'صدا',
  document: 'سند',
};
