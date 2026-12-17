import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { inferUploadMimeType } from '@/constants/uploads';

/** Where a picture comes from. Every screen that adds one offers all three. */
export type MediaSource = 'camera' | 'library' | 'files';

export type PickedFile = { uri: string; name?: string; size?: number; mimeType?: string };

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
};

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
 * (nothing if cancelled). Only the camera asks for a permission: the gallery is
 * the system photo picker, and on Android 13+ the app declares no media
 * permission, so asking for one was always refused.
 */
export async function pickMedia(source: MediaSource, options: PickOptions = {}): Promise<PickedFile[]> {
  const quality = options.quality ?? 0.78;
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
        ? await ImagePicker.launchCameraAsync({
            ...imageOptions,
            ...(options.cameraType ? { cameraType: options.cameraType === 'front' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back } : {}),
          })
        : await ImagePicker.launchImageLibraryAsync({
            ...imageOptions,
            ...(options.multiple && !options.square
              ? { allowsMultipleSelection: true, selectionLimit: options.selectionLimit ?? 0 }
              : {}),
          });
    picked = result.canceled
      ? []
      : result.assets.map((asset) => ({
          uri: asset.uri,
          name: asset.fileName ?? undefined,
          size: asset.fileSize ?? undefined,
          mimeType: inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType) ?? 'image/jpeg',
        }));
  }
  return Promise.all(picked.filter((file) => file.uri).map(withSize));
}
