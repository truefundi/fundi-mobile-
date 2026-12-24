const MIME_TYPES_BY_EXTENSION: Record<string, string> = {
  '3gp': 'video/3gpp',
  aac: 'audio/aac',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  amr: 'audio/amr',
  avi: 'video/x-msvideo',
  avif: 'image/avif',
  bmp: 'image/bmp',
  caf: 'audio/x-caf',
  flac: 'audio/flac',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  m4a: 'audio/mp4',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  oga: 'audio/ogg',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  pdf: 'application/pdf',
  png: 'image/png',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  wav: 'audio/wav',
  webp: 'image/webp',
  webm: 'video/webm',
  wma: 'audio/x-ms-wma',
};

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_SIZE_LABEL = '5 MB';

// Chat attachments; these mirror the API (fundi-api src/chat/chat.constants.ts).
export const CHAT_MAX_MB = { IMAGE: 10, VIDEO: 50, VOICE_NOTE: 20, FILE: 20 } as const;
export const CHAT_VIDEO_MAX_SECONDS = 60;

// A request video. These mirror the API (fundi-api src/jobs/job.constants.ts and
// job-media.util.ts), which rejects the whole request when the video breaks them:
// one MP4-family file, at most 2 minutes and 200 MiB.
export const MAX_VIDEO_SIZE_BYTES = 200 * 1024 * 1024;
export const MAX_VIDEO_SIZE_LABEL = '200 MB';
export const MAX_VIDEO_SECONDS = 120;
export const MAX_VIDEO_MINUTES = MAX_VIDEO_SECONDS / 60;
const REQUEST_VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/x-m4v']);

export function isRequestVideoMimeType(mimeType: string | undefined): boolean {
  return !!mimeType && REQUEST_VIDEO_MIME_TYPES.has(mimeType);
}

export function inferUploadMimeType(uriOrName: string, declaredMimeType?: string | null): string | undefined {
  const declared = declaredMimeType?.trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;

  const path = uriOrName.split(/[?#]/, 1)[0]?.toLowerCase() ?? '';
  const extension = path.slice(path.lastIndexOf('.') + 1);
  return MIME_TYPES_BY_EXTENSION[extension];
}
