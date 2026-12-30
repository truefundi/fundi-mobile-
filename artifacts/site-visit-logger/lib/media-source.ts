import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { CHAT_MAX_MB, CHAT_VIDEO_MAX_SECONDS, inferUploadMimeType } from '@/constants/uploads';
import { tr } from '@/i18n';
import type { ChatMediaType } from '@/lib/chat-rooms-api';

/** Where a picture comes from. Every screen that adds one offers all three. */
export type MediaSource = 'camera' | 'library' | 'files';

export type PickedFile = {
  uri: string;
  name?: string;
  size?: number;
  mimeType?: string;
  /** Length of a video, when the picker reports it. */
  durationMs?: number;
};

/** The camera was refused; the gallery and files need no permission. */
export class CameraPermissionError extends Error {}

export type PickOptions = {
  /** Files: also accept PDFs (documents). */
  allowPdf?: boolean;
  /** Files: accept any file type (chat attachments). */
  anyFile?: boolean;
  /** Gallery and files: pick several at once. */
  multiple?: boolean;
  /** Gallery: the most that can be picked. */
  selectionLimit?: number;
  quality?: number;
  /** Camera and gallery: crop to a square (profile pictures). */
  square?: boolean;
  cameraType?: 'front' | 'back';
  /** Leave GIFs as they are; only the chat accepts them. */
  allowGif?: boolean;
};

/** The picture formats every upload on the API accepts; it checks the file's real contents. */
const UPLOADABLE_IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** Longest side of a converted picture: keeps it well under the 5 MB upload limit. */
const CONVERTED_MAX_SIDE = 2560;

/**
 * Turns a picture the API refuses into a JPEG. iPhones save photos as HEIC, and
 * the pickers hand those over unconverted. Other files are returned untouched.
 */
export async function toUploadableImage(
  file: PickedFile,
  options: { allowGif?: boolean } = {},
): Promise<PickedFile> {
  const mimeType = inferUploadMimeType(file.name ?? file.uri, file.mimeType);
  if (!mimeType?.startsWith('image/') || UPLOADABLE_IMAGES.has(mimeType)) return file;
  if (options.allowGif && mimeType === 'image/gif') return file;

  const image = await ImageManipulator.manipulate(file.uri, {
    maxWidth: CONVERTED_MAX_SIDE,
    maxHeight: CONVERTED_MAX_SIDE,
  }).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return {
    uri: saved.uri,
    name: `${file.name?.replace(/\.[^.]+$/, '') || 'photo'}.jpg`,
    size: Platform.OS === 'web' ? undefined : new File(saved.uri).size,
    mimeType: 'image/jpeg',
  };
}

/** Compresses one photo without ever holding it at full size in memory. */
async function shrinkPhoto(asset: ImagePicker.ImagePickerAsset, quality: number): Promise<ImagePicker.ImagePickerAsset> {
  const mimeType = inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType);
  // Compressing would stop a GIF from moving.
  if ((asset.type && asset.type !== 'image') || !mimeType?.startsWith('image/') || mimeType === 'image/gif') return asset;
  try {
    const context = ImageManipulator.manipulate(asset.uri, {
      maxWidth: CONVERTED_MAX_SIDE,
      maxHeight: CONVERTED_MAX_SIDE,
    });
    const image = await context.renderAsync();
    // PNG keeps its transparency.
    const png = mimeType === 'image/png';
    const saved = await image.saveAsync({ format: png ? SaveFormat.PNG : SaveFormat.JPEG, compress: quality });
    // Frees the picture now instead of at the next clean-up; several may follow.
    image.release();
    context.release();
    return {
      ...asset,
      uri: saved.uri,
      width: saved.width,
      height: saved.height,
      fileName: `${asset.fileName?.replace(/\.[^.]+$/, '') || 'photo'}.${png ? 'png' : 'jpg'}`,
      fileSize: new File(saved.uri).size,
      mimeType: png ? 'image/png' : 'image/jpeg',
    };
  } catch (error) {
    console.warn('Could not compress a photo; using it as it is:', error);
    return asset;
  }
}

const DEFAULT_QUALITY = 0.78;

/** Compresses the photos of a picker result, one at a time. */
export async function shrinkPicked(
  result: ImagePicker.ImagePickerResult,
  quality = DEFAULT_QUALITY,
): Promise<ImagePicker.ImagePickerResult> {
  if (result.canceled) return result;
  const assets: ImagePicker.ImagePickerAsset[] = [];
  for (const asset of result.assets) assets.push(await shrinkPhoto(asset, quality));
  return { ...result, assets };
}

/**
 * Opens the camera or the gallery. On Android the picker compresses a photo by
 * loading it at full size, which can take hundreds of megabytes and close the
 * app, so there it only copies the photo and it is compressed here instead.
 */
export async function launchPhotoPicker(
  source: 'camera' | 'library',
  options: ImagePicker.ImagePickerOptions,
): Promise<ImagePicker.ImagePickerResult> {
  const launch = source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  if (Platform.OS !== 'android') return launch(options);
  return shrinkPicked(await launch({ ...options, quality: 1 }), options.quality);
}

/** The photos or videos of a picker result, described the same way on every screen. */
export function filesFromAssets(assets: ImagePicker.ImagePickerAsset[]): PickedFile[] {
  return assets.map((asset) => ({
    uri: asset.uri,
    name: asset.fileName ?? undefined,
    size: asset.fileSize ?? undefined,
    mimeType:
      inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType) ??
      (asset.type === 'video' ? undefined : 'image/jpeg'),
    durationMs: asset.duration ?? undefined,
  }));
}

/** On web the picker may not report the size; read it from the file itself. */
async function withSize(file: PickedFile): Promise<PickedFile> {
  if (Platform.OS !== 'web' || file.size !== undefined) return file;
  try {
    const blob = await (await fetch(file.uri)).blob();
    return { ...file, size: blob.size, mimeType: file.mimeType ?? (blob.type || undefined) };
  } catch {
    return file;
  }
}

/**
 * Opens the camera, the gallery or the files app and returns what was picked
 * (nothing if cancelled), pictures in a format the API accepts. Only the camera asks for a permission: the gallery is
 * the system photo picker, and on Android 13+ the app declares no media
 * permission, so asking for one was always refused.
 */
export async function pickMedia(source: MediaSource, options: PickOptions = {}): Promise<PickedFile[]> {
  const quality = options.quality ?? DEFAULT_QUALITY;
  let picked: PickedFile[];
  if (source === 'files') {
    const result = await DocumentPicker.getDocumentAsync({
      type: options.anyFile ? '*/*' : options.allowPdf ? ['image/*', 'application/pdf'] : 'image/*',
      multiple: Boolean(options.multiple),
      copyToCacheDirectory: true,
    });
    picked = result.canceled
      ? []
      : result.assets.map((asset) => ({
          uri: asset.uri,
          name: asset.name,
          size: asset.size ?? undefined,
          mimeType: inferUploadMimeType(asset.name || asset.uri, asset.mimeType) ?? asset.mimeType ?? undefined,
        }));
  } else {
    if (source === 'camera' && Platform.OS !== 'web') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new CameraPermissionError('camera');
    }
    const imageOptions: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality,
      ...(options.square ? { allowsEditing: true, aspect: [1, 1] as [number, number] } : {}),
    };
    const result =
      source === 'camera'
        ? await launchPhotoPicker('camera', {
            ...imageOptions,
            ...(options.cameraType ? { cameraType: options.cameraType === 'front' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back } : {}),
          })
        : await launchPhotoPicker('library', {
            ...imageOptions,
            ...(options.multiple && !options.square
              ? { allowsMultipleSelection: true, selectionLimit: options.selectionLimit ?? 0 }
              : {}),
          });
    picked = result.canceled
      ? []
      : filesFromAssets(result.assets);
  }
  const ready: PickedFile[] = [];
  // One at a time: several full-size photos in memory at once can crash older phones.
  for (const file of picked) {
    if (file.uri) ready.push(await withSize(await toUploadableImage(file, options)));
  }
  return ready;
}

export type ChatPick = 'camera' | 'camera-photo' | 'camera-video' | 'library' | 'files';
export type PickedChatMedia = PickedFile & { type: ChatMediaType; durationSeconds?: number };

/** Shown to the person as it is: the picked file cannot be sent. */
export class UnsuitableFileError extends Error {}

function chatTypeOf(mimeType?: string): ChatMediaType {
  if (mimeType?.startsWith('image/') && mimeType !== 'image/svg+xml') return 'IMAGE';
  if (mimeType?.startsWith('video/')) return 'VIDEO';
  if (mimeType?.startsWith('audio/')) return 'VOICE_NOTE';
  return 'FILE';
}

/**
 * Something to send in a chat: a photo or video from the camera or gallery, or
 * any file. `camera` lets an iPhone switch between photo and video inside the
 * camera; Android and browsers open one or the other, so they are asked first.
 */
export async function pickChatMedia(source: ChatPick): Promise<PickedChatMedia | null> {
  let picked: PickedChatMedia | null = null;
  if (source === 'files') {
    const [file] = await pickMedia('files', { anyFile: true, allowGif: true });
    if (file) picked = { ...file, type: chatTypeOf(file.mimeType) };
  } else {
    const fromCamera = source !== 'library';
    if (fromCamera && Platform.OS !== 'web') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new CameraPermissionError('camera');
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: source === 'camera-photo' ? ['images'] : source === 'camera-video' ? ['videos'] : ['images', 'videos'],
      quality: 0.8,
      videoMaxDuration: CHAT_VIDEO_MAX_SECONDS,
      // iPhones film in a format many Androids cannot play, and too large to send.
      videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
    };
    const result = fromCamera
      ? await launchPhotoPicker('camera', options)
      : await launchPhotoPicker('library', options);
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset) {
      const mimeType =
        inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType) ??
        (asset.type === 'video' ? 'video/mp4' : 'image/jpeg');
      const file: PickedFile = {
        uri: asset.uri,
        name: asset.fileName ?? undefined,
        size: asset.fileSize ?? undefined,
        mimeType,
      };
      const isVideo = asset.type === 'video' || mimeType.startsWith('video/');
      picked = isVideo
        ? {
            ...(await withSize(file)),
            type: 'VIDEO',
            // The picker counts in milliseconds.
            durationSeconds: asset.duration ? Math.round(asset.duration / 100) / 10 : undefined,
          }
        : { ...(await withSize(await toUploadableImage(file, { allowGif: true }))), type: 'IMAGE' };
    }
  }
  if (!picked) return null;

  const text = tr().chat;
  if (picked.type === 'VIDEO' && (picked.durationSeconds ?? 0) > CHAT_VIDEO_MAX_SECONDS + 1) {
    throw new UnsuitableFileError(text.videoTooLong(CHAT_VIDEO_MAX_SECONDS));
  }
  const limit = CHAT_MAX_MB[picked.type];
  if (picked.size && picked.size > limit * 1024 * 1024) throw new UnsuitableFileError(text.fileTooLarge(limit));
  return picked;
}
