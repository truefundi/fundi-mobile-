import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { normaliseName } from '@/constants/auth';
import { DEFAULT_PREFERENCES, type Preferences, type SavedPlace } from '@/constants/places';
import { profileKey } from '@/constants/storage';
import { type Account, useAuth } from '@/context/AuthContext';
import { deleteMyAvatar, resolveServerAssetUrl, uploadMyAvatar } from '@/lib/auth-api';
import { setHapticsEnabled } from '@/lib/haptics';
import { tr } from '@/i18n';

/** What the customer changed on this device. Anything missing falls back to the server's account. */
type LocalProfile = {
  name?: string;
  location?: string;
  photoUri?: string;
  savedPlaces?: SavedPlace[];
  preferences?: Partial<Preferences>;
};

/** What Update profile can change. The phone number is the identity, so it is not here. */
export type ProfileChanges = {
  name: string;
  location: string;
  /** Undefined removes the picture. */
  photoUri?: string;
};

/** The signed-in account as the screens show it: the server's record with the customer's own changes on top. */
export type Profile = Account & { photoUri?: string };

type ProfileContextValue = {
  profile: Profile | null;
  updateProfile: (changes: ProfileChanges) => Promise<void>;
  savedPlaces: SavedPlace[];
  savePlaces: (places: SavedPlace[]) => Promise<void>;
  /** Saves a new place and makes it the current location. */
  addSavedPlace: (place: Omit<SavedPlace, 'id'>) => Promise<void>;
  /** Makes a saved place the current location: shown on Home, and where new requests start. */
  selectPlace: (id: string) => Promise<void>;
  updateSavedPlace: (id: string, patch: Partial<SavedPlace>) => Promise<void>;
  removeSavedPlace: (id: string) => Promise<void>;
  preferences: Preferences;
  updatePreferences: (patch: Partial<Preferences>) => Promise<void>;
};

const ProfileContext = createContext<ProfileContextValue | undefined>(undefined);

function parse(raw: string | null): LocalProfile {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as LocalProfile;
  } catch {
    return {};
  }
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { account } = useAuth();
  const [local, setLocal] = useState<LocalProfile>({});
  const storageIdentity = account ? account.phone || account.id : null;

  useEffect(() => {
    let mounted = true;
    setLocal({});
    if (!storageIdentity) return;
    AsyncStorage.getItem(profileKey(storageIdentity))
      .then((raw) => {
        if (mounted) setLocal(parse(raw));
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [storageIdentity]);

  /** Writes to disk first, so a failure leaves the screen as it was. */
  const write = useCallback(
    async (change: (current: LocalProfile) => LocalProfile) => {
      if (!storageIdentity) throw new Error(tr().home.logInAgainToChange);
      const next = change(local);
      await AsyncStorage.setItem(profileKey(storageIdentity), JSON.stringify(next));
      setLocal(next);
    },
    [local, storageIdentity],
  );

  const preferences = useMemo<Preferences>(() => ({ ...DEFAULT_PREFERENCES, ...local.preferences }), [local.preferences]);

  useEffect(() => {
    setHapticsEnabled(preferences.haptics);
  }, [preferences.haptics]);

  const updateProfile = useCallback(
    async (changes: ProfileChanges) => {
      const name = normaliseName(changes.name);
      if (!name) throw new Error(tr().home.profileNameRequired);
      const location = changes.location.trim().replace(/\s+/g, ' ');
      if (location.length < 2) throw new Error(tr().home.profileAreaRequired);

      let persistedPhotoUri = changes.photoUri;
      const isLocalFile =
        typeof changes.photoUri === 'string' &&
        (changes.photoUri.startsWith('file://') ||
          changes.photoUri.startsWith('content://') ||
          changes.photoUri.startsWith('ph://'));

      if (isLocalFile && changes.photoUri) {
        const updatedUser = await uploadMyAvatar(changes.photoUri);
        persistedPhotoUri = resolveServerAssetUrl(updatedUser.avatarUrl) ?? changes.photoUri;
      } else if (changes.photoUri === undefined && (local.photoUri || account?.avatarUrl)) {
        try {
          await deleteMyAvatar();
        } catch {
          // Still clear locally if offline
        }
      }

      await write((current) => ({
        ...current,
        name,
        location,
        photoUri: persistedPhotoUri,
        // An area typed by hand replaces the selected place.
        ...(location !== (current.location ?? '')
          ? { preferences: { ...current.preferences, defaultPlaceId: undefined } }
          : {}),
      }));
    },
    [write, local.photoUri, account?.avatarUrl],
  );

  const savePlaces = useCallback(
    async (places: SavedPlace[]) =>
      write((current) => {
        const defaultPlaceId = places.some((place) => place.id === current.preferences?.defaultPlaceId)
          ? current.preferences?.defaultPlaceId
          : undefined;
        return { ...current, savedPlaces: places, preferences: { ...current.preferences, defaultPlaceId } };
      }),
    [write],
  );

  const addSavedPlace = useCallback(
    async (place: Omit<SavedPlace, 'id'>) => {
      const newPlace: SavedPlace = {
        ...place,
        id: 'place-' + Date.now(),
      };
      // One write: two in a row would each start from the same old profile.
      await write((current) => ({
        ...current,
        savedPlaces: [...(current.savedPlaces ?? []), newPlace],
        location: newPlace.address,
        preferences: { ...current.preferences, defaultPlaceId: newPlace.id },
      }));
    },
    [write],
  );

  const selectPlace = useCallback(
    async (id: string) =>
      write((current) => {
        const place = current.savedPlaces?.find((row) => row.id === id);
        if (!place) return current;
        return { ...current, location: place.address, preferences: { ...current.preferences, defaultPlaceId: id } };
      }),
    [write],
  );

  const updateSavedPlace = useCallback(
    async (id: string, patch: Partial<SavedPlace>) => {
      await write((current) => ({
        ...current,
        savedPlaces: (current.savedPlaces ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p)),
        ...(id === current.preferences?.defaultPlaceId && patch.address ? { location: patch.address } : {}),
      }));
    },
    [write],
  );

  const removeSavedPlace = useCallback(
    async (id: string) => {
      await write((current) => ({
        ...current,
        savedPlaces: (current.savedPlaces ?? []).filter((p) => p.id !== id),
        ...(id === current.preferences?.defaultPlaceId
          ? { location: undefined, preferences: { ...current.preferences, defaultPlaceId: undefined } }
          : {}),
      }));
    },
    [write],
  );

  const updatePreferences = useCallback(
    async (patch: Partial<Preferences>) => write((current) => ({ ...current, preferences: { ...current.preferences, ...patch } })),
    [write],
  );

  const serverAvatarUri = resolveServerAssetUrl(account?.avatarUrl);
  const effectivePhotoUri =
    local.photoUri && !local.photoUri.startsWith('file://')
      ? resolveServerAssetUrl(local.photoUri)
      : serverAvatarUri ?? local.photoUri;

  const value = useMemo<ProfileContextValue>(
    () => ({
      profile: account
        ? {
            ...account,
            name: local.name ?? account.name,
            location: local.location ?? account.location,
            photoUri: effectivePhotoUri,
          }
        : null,
      updateProfile,
      savedPlaces: local.savedPlaces ?? [],
      savePlaces,
      addSavedPlace,
      selectPlace,
      updateSavedPlace,
      removeSavedPlace,
      preferences,
      updatePreferences,
    }),
    [account, local, effectivePhotoUri, preferences, savePlaces, addSavedPlace, selectPlace, updateSavedPlace, removeSavedPlace, updatePreferences, updateProfile],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const context = useContext(ProfileContext);
  if (!context) throw new Error('useProfile must be used inside ProfileProvider');
  return context;
}