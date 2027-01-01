import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { filesFromAssets, shrinkPicked, type MediaSource, type PickedFile } from '@/lib/media-source';

/**
 * Android may close the app while the camera or a picker is on screen. The app
 * then starts from scratch, so where the person was, and what they had typed, is
 * noted before a picker opens and put back afterwards.
 */
const STORAGE_KEY = 'fundi.picker-recovery';
/** An older note is from a visit the person has moved on from. */
const MAX_AGE_MS = 30 * 60 * 1000;
/** Android hands the photo over a moment after the restart. */
const RESULT_TRIES = 10;
const RESULT_WAIT_MS = 300;

export type PickerSlot =
  | 'request-photo'
  | 'request-video'
  | 'payment-screenshot'
  | 'application-picture'
  | 'application-id'
  | 'application-certificate';

export type PickerNote = {
  accountId: string;
  /** What the picture is for. */
  slot: PickerSlot;
  source: MediaSource;
  pathname: string;
  params: Record<string, string>;
  /** What the screen had, when nothing else keeps it. */
  form?: unknown;
};

type StoredNote = PickerNote & { at: number };

let recovered: StoredNote | null = null;
/** Picked for a screen that Android had closed while the app itself lived on. */
let orphans: PickedFile[] = [];

/** Opens a picker so that its result survives the app being restarted. */
export async function pickRecoverably(
  note: PickerNote,
  isMounted: () => boolean,
  pick: () => Promise<PickedFile[]>,
): Promise<PickedFile[]> {
  if (Platform.OS !== 'android') return pick();
  orphans = [];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...note, at: Date.now() })).catch(() => undefined);
  let files: PickedFile[] = [];
  try {
    files = await pick();
  } finally {
    // A closed screen leaves the note for the one that replaces it.
    if (isMounted()) await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
  }
  if (isMounted()) return files;
  orphans = files;
  return [];
}

/** Reads the note once at startup; a note that itself leads to a crash is not tried again. */
export async function loadPickerRecovery(accountId: string | undefined): Promise<PickerNote | null> {
  recovered = null;
  if (Platform.OS !== 'android') return null;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(STORAGE_KEY);
    const note = JSON.parse(raw) as StoredNote;
    if (accountId && note.accountId === accountId && Date.now() - note.at < MAX_AGE_MS) recovered = note;
  } catch {
    // Nothing to put back.
  }
  return recovered;
}

/** Hands the note to the screen it belongs to, once. */
export function takePickerRecovery(slots: PickerSlot[]): PickerNote | null {
  if (!recovered || !slots.includes(recovered.slot)) return null;
  const note = recovered;
  recovered = null;
  return note;
}

/** What was picked just before the restart; empty when Android did not keep it. */
export async function recoverPickedFiles(note: PickerNote): Promise<PickedFile[]> {
  for (let attempt = 0; attempt < RESULT_TRIES; attempt += 1) {
    if (orphans.length) {
      const files = orphans;
      orphans = [];
      return files;
    }
    // Only the camera and the gallery keep their result.
    if (note.source !== 'files') {
      const result = await ImagePicker.getPendingResultAsync().catch(() => null);
      if (result && 'assets' in result && result.assets?.length) {
        return filesFromAssets((await shrinkPicked(result)).assets ?? []);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, RESULT_WAIT_MS));
  }
  return [];
}
