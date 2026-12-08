export type TechnicianUploadFile = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  file?: Blob;
};

export const MAX_TECHNICIAN_DOCUMENT_BYTES = 5 * 1024 * 1024;

const MIME_TYPES_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

const SUPPORTED_MIME_TYPES = new Set(Object.values(MIME_TYPES_BY_EXTENSION));

export function technicianUploadFile(input: {
  uri: string;
  name?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  size?: number | null;
  fileSize?: number | null;
  file?: Blob;
}, fallbackName: string): TechnicianUploadFile {
  const name = input.name ?? input.fileName ?? fallbackName;
  const extension = name.toLowerCase().split('.').pop() ?? '';
  const providedMimeType = input.mimeType?.toLowerCase() ?? '';
  const mimeType = SUPPORTED_MIME_TYPES.has(providedMimeType)
    ? providedMimeType
    : MIME_TYPES_BY_EXTENSION[extension] ?? providedMimeType;
  const size = input.size ?? input.fileSize ?? undefined;

  if (!SUPPORTED_MIME_TYPES.has(mimeType)) {
    throw new Error('Choose a JPEG, PNG, WebP, or PDF file.');
  }
  if (size !== undefined && size > MAX_TECHNICIAN_DOCUMENT_BYTES) {
    throw new Error('The selected document must be 5 MB or smaller.');
  }

  return {
    uri: input.uri,
    name,
    mimeType,
    ...(size !== undefined ? { size } : {}),
    ...(input.file ? { file: input.file } : {}),
  };
}
