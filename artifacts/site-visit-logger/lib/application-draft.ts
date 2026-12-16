import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { applicationDraftKey } from '@/constants/storage';
import type { WorkProfile } from '@/constants/work';
import type { BusinessType, CompanyDraft } from '@/lib/companies-api';
import { deleteWebRequestMedia, persistRequestMedia, resolveRequestMediaUri } from '@/lib/requestMedia';

/** A file picked on the application form. */
export type ApplicationFile = {
  uri: string;
  name?: string;
  size?: number;
  mimeType?: string;
  /** Web only: where the file is stored, because its `uri` dies with the page. */
  savedUri?: string;
};

/** One trade on the application: a catalog service, or one the technician names ("Others"). */
export type TradeEntry = { categoryId: string | null; trade: string; customName: string; yearsOfExperience: number };

/** An unsent technician application, as the form holds it. */
export type ApplicationDraft = {
  step: 1 | 2;
  fullName: string;
  /** Only a number other than the account's own, typed but not verified yet. */
  phoneNumber?: string;
  email: string;
  gender?: WorkProfile['gender'];
  baseAddress: string;
  baseLatitude: number | null;
  baseLongitude: number | null;
  paymentMethod: NonNullable<WorkProfile['paymentMethod']>;
  paymentNumber: string;
  profilePicture: ApplicationFile | null;
  serviceExperiences: TradeEntry[];
  nationalIdNumber: string;
  idPhoto: ApplicationFile | null;
  certificates: ApplicationFile[];
  businessType: BusinessType;
  company: CompanyDraft;
};

const FILES_FOLDER = 'technician-application';

/** Saves and clears run one after another, so a late save never brings back a cleared draft. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue(task: () => Promise<void>): Promise<void> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

const isRemote = (uri: string) => /^https?:\/\//i.test(uri);
const storedUri = (file: ApplicationFile) => file.savedUri ?? file.uri;

function filesFolder(accountId: string): Directory {
  return new Directory(Paths.document, FILES_FOLDER, accountId);
}

function draftFiles(draft: ApplicationDraft | null): string[] {
  if (!draft) return [];
  return [draft.profilePicture, draft.idPhoto, ...draft.certificates].flatMap((file) => (file ? [storedUri(file)] : []));
}

// The national ID number never goes into plain storage: the device keychain keeps
// it, and on web it lasts as long as the sign-in, in session storage.
const idNumberKey = (accountId: string) => `fundi.application-id.${accountId}`;

async function readIdNumber(accountId: string): Promise<string> {
  const key = idNumberKey(accountId);
  if (Platform.OS === 'web') return globalThis.sessionStorage?.getItem(key) ?? '';
  return (await SecureStore.getItemAsync(key)) ?? '';
}

async function writeIdNumber(accountId: string, value: string): Promise<void> {
  const key = idNumberKey(accountId);
  if (Platform.OS === 'web') {
    if (value) globalThis.sessionStorage?.setItem(key, value);
    else globalThis.sessionStorage?.removeItem(key);
    return;
  }
  if (value) await SecureStore.setItemAsync(key, value);
  else await SecureStore.deleteItemAsync(key);
}

/** Copies a picked file out of the picker's cache, which the system may empty at any time. */
export async function keepApplicationFile(accountId: string, file: ApplicationFile): Promise<ApplicationFile> {
  if (isRemote(file.uri)) return file;
  try {
    if (Platform.OS === 'web') {
      const [savedUri] = await persistRequestMedia([file]);
      return { ...file, savedUri };
    }
    const folder = filesFolder(accountId);
    if (!folder.exists) folder.create({ intermediates: true });
    const extension =
      file.name?.match(/\.([a-zA-Z0-9]+)$/)?.[1] ??
      (file.mimeType === 'application/pdf' ? 'pdf' : file.mimeType === 'image/png' ? 'png' : 'jpg');
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const copy = new File(folder, `${id}.${extension}`);
    await new File(file.uri).copy(copy);
    return { ...file, uri: copy.uri };
  } catch (error) {
    // The picked file still works for now; it may just not survive leaving the form.
    console.warn('Could not keep a copy of the picked file:', error);
    return file;
  }
}

/** A saved file ready to show and upload, or null when it is gone. */
async function restoreFile(accountId: string, file: ApplicationFile | null): Promise<ApplicationFile | null> {
  if (!file || isRemote(file.uri)) return file;
  try {
    if (Platform.OS === 'web') {
      return file.savedUri ? { ...file, uri: await resolveRequestMediaUri(file.savedUri) } : null;
    }
    // iOS moves the app's folder on updates, so a kept file is found again by name.
    const kept = file.uri.includes(`/${FILES_FOLDER}/`)
      ? new File(filesFolder(accountId), file.uri.split('/').pop()!)
      : new File(file.uri);
    return kept.exists ? { ...file, uri: kept.uri } : null;
  } catch {
    return null;
  }
}

async function deleteFiles(uris: string[]): Promise<void> {
  if (Platform.OS === 'web') {
    await deleteWebRequestMedia(uris).catch(() => undefined);
    return;
  }
  for (const uri of uris) {
    if (!uri.includes(`/${FILES_FOLDER}/`)) continue;
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {}
  }
}

async function readRecord(accountId: string): Promise<ApplicationDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(applicationDraftKey(accountId));
    return raw ? (JSON.parse(raw) as ApplicationDraft) : null;
  } catch {
    return null;
  }
}

export async function loadApplicationDraft(accountId: string): Promise<ApplicationDraft | null> {
  await queue;
  const record = await readRecord(accountId);
  if (!record) return null;
  const [nationalIdNumber, profilePicture, idPhoto, certificates] = await Promise.all([
    readIdNumber(accountId).catch(() => ''),
    restoreFile(accountId, record.profilePicture),
    restoreFile(accountId, record.idPhoto),
    Promise.all(record.certificates.map((file) => restoreFile(accountId, file))),
  ]);
  return {
    ...record,
    nationalIdNumber,
    profilePicture,
    idPhoto,
    certificates: certificates.filter((file): file is ApplicationFile => file !== null),
  };
}

export function saveApplicationDraft(accountId: string, draft: ApplicationDraft): Promise<void> {
  return enqueue(async () => {
    const previous = await readRecord(accountId);
    await writeIdNumber(accountId, draft.nationalIdNumber);
    await AsyncStorage.setItem(applicationDraftKey(accountId), JSON.stringify({ ...draft, nationalIdNumber: '' }));
    // Files the technician has since removed or replaced.
    const current = new Set(draftFiles(draft));
    await deleteFiles(draftFiles(previous).filter((uri) => !current.has(uri)));
  });
}

/**
 * Forgets the draft. Once sent, the files stay (the application on this phone
 * still points at them) until it is approved; `deleteFiles` removes them too.
 */
export function clearApplicationDraft(accountId: string, options: { deleteFiles?: boolean } = {}): Promise<void> {
  return enqueue(async () => {
    const previous = await readRecord(accountId);
    await AsyncStorage.removeItem(applicationDraftKey(accountId));
    await writeIdNumber(accountId, '');
    if (Platform.OS === 'web') {
      await deleteFiles(draftFiles(previous));
    } else if (options.deleteFiles) {
      const folder = filesFolder(accountId);
      if (folder.exists) folder.delete();
    }
  });
}
