import { vibrate, notify } from '@/lib/haptics';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Image, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { FOOTER_HEIGHT, KeyboardFooter } from '@/components/ui/Keyboard';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { ActionDialog, type DialogRequest } from '@/components/ui/ActionDialog';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FieldLabel } from '@/components/ui/FieldLabel';
import { Notice } from '@/components/ui/Notice';
import { PageHeading } from '@/components/ui/PageHeading';
import { useColors } from '@/hooks/useColors';
import { useTheme } from '@/context/ThemeContext';
import { SERVICES } from '@/constants/services';
import { useCategories } from '@/lib/categories-api';
import { useAuth } from '@/context/AuthContext';
import { useProfile } from '@/context/ProfileContext';
import { useFundi } from '@/context/FundiContext';
import {
  inferUploadMimeType,
  isRequestVideoMimeType,
  MAX_UPLOAD_SIZE_BYTES,
  MAX_UPLOAD_SIZE_LABEL,
  MAX_VIDEO_MINUTES,
  MAX_VIDEO_SECONDS,
  MAX_VIDEO_SIZE_BYTES,
  MAX_VIDEO_SIZE_LABEL,
} from '@/constants/uploads';
import { normalizeLocationSelection, canOpenMapNavigation, openMapNavigation } from '@/lib/location';
import { CameraPermissionError, filesFromAssets, launchPhotoPicker, pickMedia, type MediaSource, type PickedFile } from '@/lib/media-source';
import { pickRecoverably, recoverPickedFiles, takePickerRecovery, type PickerSlot } from '@/lib/picker-recovery';
import { useMounted } from '@/hooks/useMounted';
import { keptRequestMedia, persistRequestMedia } from '@/lib/requestMedia';
import { LocationPicker, type LocationSelection } from '@/components/ui/LocationPicker';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';


/** Length of a picked video in the browser, where the picker may not report it. */
function readWebVideoSeconds(uri: string): Promise<number | undefined> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const element = document.createElement('video');
    element.preload = 'metadata';
    element.onloadedmetadata = () => resolve(Number.isFinite(element.duration) ? element.duration : undefined);
    element.onerror = () => resolve(undefined);
    element.src = uri;
  });
}
const MAX_PHOTOS = 5;

const STEP_NAMES = ['stepDetails', 'stepReview'] as const;
const LAST_STEP = STEP_NAMES.length;

// The API refuses a job whose description or address is shorter than these.
const PROBLEM_MIN_LENGTH = 10;
const PROBLEM_MAX_LENGTH = 5000;
const ADDRESS_MIN_LENGTH = 3;

/** Why a problem description cannot be sent, or '' when it can. */
function problemIssue(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return tr().booking.request.problemRequired;
  if (trimmed.length < PROBLEM_MIN_LENGTH) return tr().booking.request.problemTooShort(PROBLEM_MIN_LENGTH);
  return '';
}

/** Why an address cannot be sent, or '' when it can. */
function addressIssue(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return tr().booking.request.addressRequired;
  if (trimmed.length < ADDRESS_MIN_LENGTH) return tr().booking.request.addressTooShort(ADDRESS_MIN_LENGTH);
  return '';
}
type Editing = 'service' | 'problem' | 'attached' | 'location' | null;

function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

type FileData = {
  uri: string;
  name?: string;
  size?: number;
  mimeType?: string;
};

/** What the form holds, put back when Android closed the app behind a picker. */
type SavedForm = {
  step: number;
  service: string;
  categoryId?: string;
  contactName: string;
  contactPhone: string;
  problem: string;
  location: LocationSelection;
  photos: FileData[];
  video: FileData | null;
  videoSeconds?: number;
  requestId?: string;
};

export default function RequestScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.request;
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141416' : '#f8fafc';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const inputBg = isDark ? '#1e1e22' : '#ffffff';
  const inputBorder = isDark ? '#34343a' : '#cbd5e1';
  const chipBg = isDark ? '#202024' : '#ffffff';
  const chipBorder = isDark ? '#3a3a42' : '#cbd5e1';
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const narrow = width < 360;
  const router = useRouter();
  const { service: serviceParam, categoryId: categoryIdParam, emergency: emergencyParam } = useLocalSearchParams<{
    service?: string;
    categoryId?: string;
    emergency?: string;
  }>();
  const isEmergency = emergencyParam === 'true';
  const accentColor = isEmergency ? '#ef4444' : colors.primary;

  const { categories } = useCategories();
  const activeCategories = categories.length > 0 ? categories : SERVICES;

  // Opened from a service card, the service is already chosen. The picker is only for
  // requests that name none: "Emergency Service", or a general request.
  const needsServicePicker =
    !categoryIdParam && (isEmergency || !activeCategories.some((item) => item.label === serviceParam));
  const problemStep = needsServicePicker ? 2 : 1;

  const [recovery] = useState(() => takePickerRecovery(['request-photo', 'request-video']));
  const saved = recovery?.form as SavedForm | undefined;
  const mounted = useMounted();

  const [service, setService] = useState(
    saved?.service ?? (isEmergency
      ? (serviceParam || 'Emergency Service')
      : (serviceParam || SERVICES[0]?.label || 'General Maintenance'))
  );
  const [categoryId, setCategoryId] = useState<string | undefined>(saved?.categoryId ?? categoryIdParam);
  const { addRequest } = useFundi();
  const { account } = useAuth();
  const { profile, savedPlaces, preferences } = useProfile();
  const defaultPlace = savedPlaces.find((place) => place.id === preferences.defaultPlaceId);

  // Emergency contact info auto-fill
  const defaultContactName = profile?.name || account?.name || '';
  const defaultContactPhone = profile?.phone || account?.phone || '';
  const [contactName, setContactName] = useState(saved?.contactName ?? defaultContactName);
  const [contactPhone, setContactPhone] = useState(saved?.contactPhone ?? defaultContactPhone);

  useEffect(() => {
    if (defaultContactName && !contactName) setContactName(defaultContactName);
    if (defaultContactPhone && !contactPhone) setContactPhone(defaultContactPhone);
  }, [defaultContactName, defaultContactPhone]);

  const [step, setStep] = useState(saved?.step ?? 1);
  const [problem, setProblem] = useState(saved?.problem ?? '');
  
  const [photos, setPhotos] = useState<FileData[]>(saved?.photos ?? []);
  const [photoError, setPhotoError] = useState('');
  const [video, setVideo] = useState<FileData | null>(saved?.video ?? null);
  const [videoError, setVideoError] = useState('');
  const [videoSeconds, setVideoSeconds] = useState<number | undefined>(saved?.videoSeconds);
  const [isPickingVideo, setIsPickingVideo] = useState(false);

  const [locationSelection, setLocationSelection] = useState<LocationSelection>(saved?.location ?? {
    address: defaultPlace?.address ?? '',
    latitude: defaultPlace?.latitude ?? null,
    longitude: defaultPlace?.longitude ?? null,
  });
  const address = locationSelection.address;
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [problemError, setProblemError] = useState('');
  const [addressError, setAddressError] = useState('');
  const [error, setError] = useState('');
  const [restarted, setRestarted] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [photoSourceDialog, setPhotoSourceDialog] = useState<DialogRequest | null>(null);

  const [editing, setEditing] = useState<Editing>(null);
  const [draftService, setDraftService] = useState(service);
  const [draftProblem, setDraftProblem] = useState('');
  const [draftLocation, setDraftLocation] = useState<LocationSelection>({
    address: '',
    latitude: null,
    longitude: null,
  });
  const [draftPhotos, setDraftPhotos] = useState<FileData[]>([]);
  const [draftVideo, setDraftVideo] = useState<FileData | null>(null);
  const [draftError, setDraftError] = useState('');

  useEffect(() => {
    if (!defaultPlace || isEmergency) return;
    setLocationSelection((current) =>
      current.address.trim()
        ? current
        : {
            address: defaultPlace.address,
            latitude: defaultPlace.latitude ?? null,
            longitude: defaultPlace.longitude ?? null,
          },
    );
  }, [defaultPlace, isEmergency]);

  const hasAddress = address.trim().length > 0;
  const hasProgress =
    problem.trim().length > 0 ||
    photos.length > 0 ||
    !!video ||
    (hasAddress && address !== defaultPlace?.address);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const goBack = () => {
    setError('');
    if (editing) {
      closeEditor();
      return;
    }
    if (step > 1) {
      setStep(1);
      return;
    }
    if (hasProgress) setConfirmLeave(true);
    else leave();
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step > 1) return true;
      goBack();
      return true;
    });
    return () => subscription.remove();
  });

  /** Opens a picker; the form is noted first, in case Android closes the app meanwhile. */
  const pickKeepingForm = (
    slot: PickerSlot,
    source: MediaSource,
    media: Pick<SavedForm, 'photos' | 'video'>,
    pick: () => Promise<PickedFile[]>,
  ) => {
    const form: SavedForm = {
      step, service, categoryId, contactName, contactPhone, problem, location: locationSelection, videoSeconds,
      requestId: draftIdRef.current,
      ...media,
    };
    const params = Object.fromEntries(
      Object.entries({ service: serviceParam, categoryId: categoryIdParam, emergency: emergencyParam }).filter(
        (entry): entry is [string, string] => Boolean(entry[1]),
      ),
    );
    return pickRecoverably(
      { accountId: account?.id ?? '', slot, source, pathname: '/request', params, form },
      () => mounted.current,
      pick,
    );
  };

  // Add what was picked just before the app was closed.
  useEffect(() => {
    if (!recovery) return;
    void (async () => {
      // The picker's folder can be emptied at any time.
      const kept = new Set(await keptRequestMedia([...photos, video].map((file) => file?.uri)));
      const keptPhotos = photos.filter((photo) => kept.has(photo.uri));
      setPhotos(keptPhotos);
      if (video && !kept.has(video.uri)) setVideo(null);
      const files = await recoverPickedFiles(recovery);
      if (!files.length) setRestarted(true);
      else if (recovery.slot === 'request-video') await handleAddVideo(recovery.source, setVideo, setVideoError, async () => files);
      else await handleAddPhoto(recovery.source, keptPhotos, setPhotos, setPhotoError, async () => files);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Adds photos from the camera, the gallery or the files app.
   */
  const handleAddPhoto = async (
    source: MediaSource,
    currentPhotos: FileData[],
    setPhotoList: React.Dispatch<React.SetStateAction<FileData[]>>,
    setErr: (msg: string) => void,
    recoveredFiles?: () => Promise<PickedFile[]>,
  ) => {
    setErr('');
    setRestarted(false);
    const room = MAX_PHOTOS - currentPhotos.length;
    if (room <= 0) {
      setErr(tx.maxPhotos(MAX_PHOTOS));
      return;
    }
    try {
      const picked = recoveredFiles
        ? await recoveredFiles()
        : await pickKeepingForm('request-photo', source, { photos: currentPhotos, video: editing ? draftVideo : video }, () =>
            pickMedia(source, { multiple: true, selectionLimit: room }),
          );
      if (picked.length === 0) return;

      const newPhotos: FileData[] = [];
      for (const file of picked) {
        if (!file.uri) continue;
        const mimeType = inferUploadMimeType(file.name ?? file.uri, file.mimeType) ?? 'image/jpeg';
        if (!mimeType.startsWith('image/')) {
          setErr(tx.photoOpenFailed);
          continue;
        }
        if (file.size && file.size > MAX_UPLOAD_SIZE_BYTES) {
          setErr(tx.photoTooLarge(MAX_UPLOAD_SIZE_LABEL));
          continue;
        }
        newPhotos.push({ ...file, mimeType });
      }
      if (currentPhotos.length + newPhotos.length > MAX_PHOTOS) setErr(tx.maxPhotos(MAX_PHOTOS));
      setPhotoList((current) => [...current, ...newPhotos].slice(0, MAX_PHOTOS));
      if (newPhotos.length) await vibrate();
    } catch (error) {
      if (error instanceof CameraPermissionError) {
        setErr(tx.cameraPermission);
        return;
      }
      console.warn('Could not add a photo:', error);
      setErr(tx.photoOpenFailed);
    }
  };

  /** Asks where the photo comes from: camera, gallery or files. */
  const choosePhotoSource = (
    currentPhotos: FileData[],
    setPhotoList: React.Dispatch<React.SetStateAction<FileData[]>>,
    setErr: (msg: string) => void,
  ) => {
    const pick = (source: MediaSource) => () => {
      setPhotoSourceDialog(null);
      void handleAddPhoto(source, currentPhotos, setPhotoList, setErr);
    };
    setPhotoSourceDialog({
      title: tx.addPhoto,
      actions: [
        { label: tx.takePhoto, id: 'photo-camera', afterClose: true, onPress: pick('camera') },
        { label: tx.chooseFromGallery, id: 'photo-gallery', afterClose: true, onPress: pick('library') },
        { label: tx.chooseFromFiles, id: 'photo-files', afterClose: true, onPress: pick('files') },
        { label: t.common.cancel, style: 'cancel' },
      ],
    });
  };

  /** Records a video, or picks one from the gallery or the files app (as for photos). */
  const handleAddVideo = async (
    source: MediaSource,
    setVid: React.Dispatch<React.SetStateAction<FileData | null>>,
    setVidErr: (msg: string) => void,
    recoveredFiles?: () => Promise<PickedFile[]>,
  ) => {
    setVidErr('');
    setRestarted(false);
    const openPicker = async (): Promise<PickedFile[]> => {
      if (source === 'files') {
        const result = await DocumentPicker.getDocumentAsync({
          type: ['video/mp4', 'video/quicktime', 'video/x-m4v'],
          multiple: false,
          copyToCacheDirectory: true,
        });
        return result.canceled ? [] : result.assets.map(({ uri, name, size, mimeType }) => ({ uri, name, size, mimeType }));
      }
      if (source === 'camera' && Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new CameraPermissionError('camera');
      }
      // The gallery needs no permission (see pickMedia). Recording stops at the limit.
      const result =
        source === 'camera'
          ? await launchPhotoPicker('camera', {
              mediaTypes: ['videos'],
              videoMaxDuration: MAX_VIDEO_SECONDS,
              videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
            })
          : await launchPhotoPicker('library', { mediaTypes: ['videos'], quality: 1 });
      return result.canceled ? [] : filesFromAssets(result.assets);
    };
    try {
      const [asset] = recoveredFiles
        ? await recoveredFiles()
        : await pickKeepingForm('request-video', source, { photos: editing ? draftPhotos : photos, video: null }, openPicker);
      if (!asset?.uri) return;
      const mimeType = inferUploadMimeType(asset.name ?? asset.uri, asset.mimeType);
      if (!mimeType) {
        setVidErr(tx.videoTypeUnknown);
        return;
      }
      if (!isRequestVideoMimeType(mimeType)) {
        setVidErr(tx.videoTypeNotAllowed);
        return;
      }
      if (asset.size && asset.size > MAX_VIDEO_SIZE_BYTES) {
        setVidErr(tx.videoTooLarge(MAX_VIDEO_SIZE_LABEL));
        return;
      }
      const seconds = asset.durationMs ? asset.durationMs / 1000 : await readWebVideoSeconds(asset.uri);
      // Half a second of slack: pickers round, and a 120 s clip can report 120.02.
      if (seconds && seconds > MAX_VIDEO_SECONDS + 0.5) {
        setVidErr(tx.videoTooLong(MAX_VIDEO_MINUTES));
        return;
      }
      setVid({
        uri: asset.uri,
        name: asset.name,
        size: asset.size,
        mimeType,
      });
      setVideoSeconds(seconds);
      await vibrate();
    } catch (error) {
      if (error instanceof CameraPermissionError) {
        setVidErr(tx.cameraPermissionVideo);
        return;
      }
      console.warn('Could not add a video:', error);
      setVidErr(tx.videoOpenFailed);
    }
  };

  /** Asks where the video comes from: camera, gallery or files. */
  const chooseVideoSource = (
    setVid: React.Dispatch<React.SetStateAction<FileData | null>>,
    setVidErr: (msg: string) => void,
  ) => {
    const pick = (source: MediaSource) => () => {
      setPhotoSourceDialog(null);
      void handleAddVideo(source, setVid, setVidErr);
    };
    setPhotoSourceDialog({
      title: tx.addVideo(MAX_VIDEO_MINUTES),
      actions: [
        { label: tx.recordVideo, id: 'video-camera', afterClose: true, onPress: pick('camera') },
        { label: tx.chooseFromGallery, id: 'video-gallery', afterClose: true, onPress: pick('library') },
        { label: tx.chooseFromFiles, id: 'video-files', afterClose: true, onPress: pick('files') },
        { label: t.common.cancel, style: 'cancel' },
      ],
    });
  };

  // An emergency goes to technicians of one trade, so it needs a real catalog service.
  const [serviceError, setServiceError] = useState('');
  const checkDetails = (): boolean => {
    const pErr = problemIssue(problem);
    const aErr = addressIssue(address);
    const sErr = isEmergency && !categoryId ? tx.emergencyKindRequired : '';
    setProblemError(pErr);
    setAddressError(aErr);
    setServiceError(sErr);
    return !pErr && !aErr && !sErr;
  };

  const next = () => {
    setError('');
    if (step === 1) {
      if (!checkDetails()) {
        notify('warning');
        return;
      }
      setStep(2);
      return;
    }
    submit();
  };

  // A second tap while the first is still saving must not create a second request.
  const submittingRef = useRef(false);
  /** The request this screen already created; sending again updates it instead of adding one. */
  const draftIdRef = useRef<string | undefined>(saved?.requestId);
  const submit = async () => {
    if (submittingRef.current) return;
    if (!checkDetails()) {
      setStep(1);
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const selectedLocation = normalizeLocationSelection(locationSelection);
      const persistedPhotos = await persistRequestMedia(photos.map((photo) => ({
        uri: photo.uri,
        name: photo.name,
        mimeType: photo.mimeType,
      })));
      const persistedVideo = video
        ? (await persistRequestMedia([{ uri: video.uri, name: video.name, mimeType: video.mimeType }]))[0]
        : undefined;
      const formattedProblem = isEmergency
        ? `${problem.trim() || 'Immediate emergency service required.'}${
            contactPhone ? `\n[Emergency Contact: ${contactName || 'Primary Contact'} · ${contactPhone}]` : ''
          }`
        : problem.trim();

      const jobId = await addRequest({
        service: isEmergency ? (service || 'Emergency Service') : service,
        problem: formattedProblem,
        urgency: isEmergency ? 'Emergency' : 'Today',
        type: isEmergency ? 'SOS' : 'STANDARD',
        locationLabel: address.trim(),
        locationLatitude: selectedLocation.latitude,
        locationLongitude: selectedLocation.longitude,
        photos: photos.map((photo, index) => ({
          uri: persistedPhotos[index]!,
          sizeBytes: photo.size,
          mimeType: photo.mimeType,
        })),
        videos: video
          ? [{ uri: persistedVideo!, sizeBytes: video.size, mimeType: video.mimeType }]
          : [],
        photoUri: persistedPhotos[0],
        photoSizeBytes: photos[0]?.size,
        photoMimeType: photos[0]?.mimeType,
        videoUri: persistedVideo,
        videoSizeBytes: video?.size,
        videoMimeType: video?.mimeType,
      }, draftIdRef.current);
      draftIdRef.current = jobId;
      await notify('success');

      if (isEmergency) {
        // Pushed, not replaced: back from SOS payment returns step by step to this review.
        router.push({
          pathname: '/checkout/sos-dispatch' as any,
          params: { requestId: jobId, jobId, service, ...(categoryId ? { categoryId } : {}) },
        });
      } else {
        // Pushed, not replaced: back from the technician list returns to this review.
        router.push({
          pathname: '/select-technician',
          params: { jobId, service, ...(categoryId ? { categoryId } : {}) },
        });
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : tx.submitFailed);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const openEditor = (line: Editing) => {
    setError('');
    setDraftError('');
    setDraftService(service);
    setDraftProblem(problem);
    setDraftLocation(locationSelection);
    setDraftPhotos([...photos]);
    setDraftVideo(video);
    setEditing(line);
  };

  const closeEditor = () => {
    setDraftError('');
    setEditing(null);
  };

  const saveEditor = () => {
    if (editing === 'service') {
      if (draftService !== service) {
        setService(draftService);
        // The id decides which trade gets the request, so it must follow the name.
        setCategoryId(activeCategories.find((item) => item.label === draftService)?.id);
        setServiceError('');
      }
    } else if (editing === 'problem') {
      const issue = problemIssue(draftProblem);
      if (issue) return setDraftError(issue);
      setProblem(draftProblem);
      setProblemError('');
    } else if (editing === 'attached') {
      setPhotos([...draftPhotos]);
      setVideo(draftVideo);
    } else if (editing === 'location') {
      const issue = addressIssue(draftLocation.address);
      if (issue) return setDraftError(issue);
      setLocationSelection(draftLocation);
      setAddressError('');
    }
    vibrate();
    closeEditor();
  };

  const errorView = (msg: string, testID = 'request-error') =>
    msg ? (
      <View accessibilityLiveRegion="polite" style={styles.errorRow}>
        <Feather name="alert-circle" size={15} color={colors.destructive} />
        <Text testID={testID} style={[styles.error, { color: colors.destructive }]}>{msg}</Text>
      </View>
    ) : null;

  const renderMediaPicker = (currentPhotos: FileData[], setPhotoList: React.Dispatch<React.SetStateAction<FileData[]>>, currentVid: FileData | null, setVid: React.Dispatch<React.SetStateAction<FileData | null>>, errState: string, setErrState: (m: string) => void) => (
    <View style={styles.mediaContainer}>
      <View style={styles.photoGrid}>
        {currentPhotos.map((p, idx) => (
          <View key={idx} style={styles.thumbnailWrap}>
            <Image source={{ uri: p.uri }} style={styles.thumbnail} />
            <Pressable
              onPress={() => setPhotoList(currentPhotos.filter((_, i) => i !== idx))}
              style={[styles.removeThumb, { backgroundColor: colors.destructive }]}
            >
              <Feather name="x" size={12} color="#fff" />
            </Pressable>
          </View>
        ))}
        {currentPhotos.length < MAX_PHOTOS && (
          <Pressable
            testID="request-add-photo"
            onPress={() => choosePhotoSource(currentPhotos, setPhotoList, setErrState)}
            style={[styles.addThumbBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="camera-outline" size={20} color={colors.primary} />
            <Text style={[styles.addThumbText, { color: colors.primary }]}>{tx.addPhoto}</Text>
          </Pressable>
        )}
      </View>
      {errState ? <Text style={[styles.mediaError, { color: colors.destructive }]}>{errState}</Text> : null}

      <View style={{ marginTop: 10 }}>
        {currentVid ? (
          <View style={[styles.videoAttachedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons name="videocam" size={18} color={colors.primary} />
            <Text style={[styles.videoAttachedText, { color: colors.foreground }]} numberOfLines={1}>
              {tx.videoAttached} {videoSeconds ? `(${formatDuration(videoSeconds)})` : ''}
            </Text>
            <Pressable onPress={() => setVid(null)}>
              <Feather name="x" size={16} color={colors.destructive} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            testID="request-add-video"
            onPress={() => chooseVideoSource(setVid, setErrState)}
            style={[styles.addVideoBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="videocam-outline" size={18} color={colors.primary} />
            <Text style={[styles.addVideoText, { color: colors.primary }]}>{tx.addVideo(MAX_VIDEO_MINUTES)}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  const attachmentSummary = photos.length
    ? video
      ? tx.photosAndVideo(photos.length)
      : tx.photoCount(photos.length)
    : video
      ? tx.video
      : '';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 12 : insets.top + 8 }]}>
        <BackButton
          onPress={goBack}
          testID="request-back-button"
          accessibilityLabel={editing ? tx.closeEditor : step > 1 ? t.booking.goBack : tx.closeRequest}
        />
        {isEmergency ? (
          <View style={styles.sosInlineBadge} testID="emergency-priority-badge">
            <View style={styles.sosDot} />
            <Text style={styles.sosInlineBadgeText}>{tx.sosPriority}</Text>
          </View>
        ) : (
          <Text style={[styles.stepText, { color: colors.mutedForeground }]}>
            {tx.stepOf(step, LAST_STEP, tx[STEP_NAMES[step - 1]])}
          </Text>
        )}
        <View style={styles.topSpacer} />
      </View>
      <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
        <View
          style={[
            styles.progressFill,
            { backgroundColor: isEmergency ? '#ef4444' : colors.primary, width: `${(step / LAST_STEP) * 100}%` },
          ]}
        />
      </View>

      <KeyboardAwareScrollViewCompat
        footerHeight={FOOTER_HEIGHT}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {restarted ? <Notice tone="warning" icon="refresh-outline" text={t.common.pickerRestarted} /> : null}
        {step === 1 && (
          <View style={styles.stepStack}>
            <PageHeading
              eyebrow={isEmergency ? tx.emergencyEyebrow : tx.requestTitle}
              title={isEmergency ? tx.urgentTitle : service}
              subtitle={
                isEmergency
                  ? tx.urgentSubtitle
                  : tx.requestSubtitle
              }
            />

            {/* Service, only when the request was opened without one */}
            {needsServicePicker ? (
              <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                <View style={styles.sectionCardHead}>
                  <View style={[styles.stepCircle, { backgroundColor: accentColor }]}>
                    <Text style={styles.stepCircleText}>1</Text>
                  </View>
                  <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                    {tx.serviceType} <Text style={{ color: colors.destructive }}>*</Text>
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.serviceScroll}
                >
                  {activeCategories.map((s) => {
                    const selected = service === s.label;
                    return (
                      <Pressable
                        key={s.id || s.slug || s.label}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        onPress={() => {
                          setService(s.label);
                          setCategoryId(s.id);
                          setServiceError('');
                        }}
                        style={({ pressed }) => [
                          styles.requestChip,
                          {
                            backgroundColor: selected ? accentColor : chipBg,
                            borderColor: selected ? accentColor : chipBorder,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Feather
                          name={selected ? 'check-circle' : 'circle'}
                          size={14}
                          color={selected ? colors.primaryForeground : colors.mutedForeground}
                        />
                        <Text style={[styles.requestChipText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                          {s.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                {serviceError ? (
                  <Text style={[styles.serviceError, { color: colors.destructive }]} testID="request-service-error">
                    {serviceError}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* What is the problem? */}
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionCardHead}>
                <View style={[styles.stepCircle, { backgroundColor: accentColor }]}>
                  <Text style={styles.stepCircleText}>{problemStep}</Text>
                </View>
                <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                  {tx.whatProblem} <Text style={{ color: colors.destructive }}>*</Text>
                </Text>
              </View>

              {isEmergency && (
                <View style={styles.chipWrap}>
                  {[
                    tx.tagBurstPipe,
                    tx.tagElectrical,
                    tx.tagGas,
                    tx.tagLockout,
                    tx.tagHvac,
                  ].map((tag) => {
                    const isSelected = problem === tag;
                    return (
                      <Pressable
                        key={tag}
                        onPress={() => {
                          setProblem(tag);
                          if (problemError) setProblemError('');
                        }}
                        style={({ pressed }) => [
                          styles.quickTagPill,
                          {
                            backgroundColor: isSelected ? 'rgba(239, 68, 68, 0.14)' : chipBg,
                            borderColor: isSelected ? '#ef4444' : chipBorder,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Feather
                          name={isSelected ? 'check-circle' : 'zap'}
                          size={13}
                          color={isSelected ? '#ef4444' : colors.mutedForeground}
                        />
                        <Text
                          style={[
                            styles.quickTagPillText,
                            { color: isSelected ? '#ef4444' : colors.foreground },
                          ]}
                        >
                          {tag}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <TextInput
                accessibilityLabel={tx.describeProblem}
                testID="problem-input"
                value={problem}
                onChangeText={(val) => {
                  setProblem(val);
                  if (problemError) setProblemError('');
                }}
                placeholder={isEmergency ? tx.emergencyPlaceholder : tx.problemPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                multiline
                maxLength={PROBLEM_MAX_LENGTH}
                textAlignVertical="top"
                style={[
                  styles.problemInput,
                  { backgroundColor: inputBg, borderColor: problemError ? colors.destructive : inputBorder, color: colors.foreground },
                ]}
              />
              {problemError ? null : (
                <Text style={[styles.problemHint, { color: colors.mutedForeground }]} testID="problem-length-hint">
                  {problem.trim().length < PROBLEM_MIN_LENGTH
                    ? tx.minCharsHint(PROBLEM_MIN_LENGTH, problem.trim().length)
                    : tx.charCount(problem.trim().length)}
                </Text>
              )}
              {errorView(problemError, 'problem-error')}
            </View>

            {/* Location */}
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionCardHead}>
                <View style={[styles.stepCircle, { backgroundColor: accentColor }]}>
                  <Text style={styles.stepCircleText}>{problemStep + 1}</Text>
                </View>
                <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                  {tx.whereHelp} <Text style={{ color: colors.destructive }}>*</Text>
                </Text>
              </View>
              <LocationPicker
                purpose="job"
                hideMap
                value={locationSelection}
                savedPlaces={savedPlaces}
                hasError={Boolean(addressError)}
                onChange={(selection) => {
                  setLocationSelection(selection);
                  if (addressError) setAddressError('');
                }}
              />
              {errorView(addressError, 'address-error')}
            </View>

            {/* Callback Contact Card (Emergency) */}
            {isEmergency && (
              <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                <View style={styles.sectionCardHead}>
                  <View style={[styles.stepCircle, { backgroundColor: colors.muted }]}>
                    <Ionicons name="call" size={13} color="#ef4444" />
                  </View>
                  <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                    {tx.callbackContact}
                  </Text>
                  <View style={[styles.autoFillBadge, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.autoFillBadgeText, { color: colors.primary }]}>{tx.autoFilled}</Text>
                  </View>
                </View>
                <View style={styles.emergencyInputsStack}>
                  <View>
                    <Text style={[styles.inputMicroLabel, { color: colors.mutedForeground }]}>{tx.contactName}</Text>
                    <TextInput
                      accessibilityLabel={tx.contactNameLabel}
                      testID="emergency-contact-name-input"
                      value={contactName}
                      onChangeText={setContactName}
                      placeholder={tx.contactName}
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.contactTextInput,
                        { backgroundColor: inputBg, color: colors.foreground, borderColor: inputBorder },
                      ]}
                    />
                  </View>
                  <View>
                    <Text style={[styles.inputMicroLabel, { color: colors.mutedForeground }]}>{tx.callbackPhone}</Text>
                    <TextInput
                      accessibilityLabel={tx.callbackPhoneLabel}
                      testID="emergency-contact-phone-input"
                      value={contactPhone}
                      onChangeText={setContactPhone}
                      keyboardType="phone-pad"
                      placeholder="078..."
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.contactTextInput,
                        { backgroundColor: inputBg, color: colors.foreground, borderColor: inputBorder },
                      ]}
                    />
                  </View>
                </View>
              </View>
            )}

            {/* Optional Media Card */}
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionCardHead}>
                <View style={[styles.stepCircle, { backgroundColor: colors.muted }]}>
                  <Feather name="camera" size={13} color={colors.primary} />
                </View>
                <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                  {tx.photosVideo} <Text style={[styles.optionalTag, { color: colors.mutedForeground }]}>{tx.optional}</Text>
                </Text>
              </View>
              {renderMediaPicker(photos, setPhotos, video, setVideo, photoError, setPhotoError)}
            </View>

            {errorView(error)}
          </View>
        )}
        {step === 2 && (
          <>
            <PageHeading
              eyebrow={tx.almostThere}
              title={tx.reviewTitle}
              subtitle={tx.reviewSubtitle}
            />
            <View style={[styles.reviewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ReviewRow
                label={tx.service}
                value={service}
                onEdit={() => openEditor('service')}
                open={editing === 'service'}
                editor={
                  <View style={styles.editor}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.serviceScroll}>
                      {activeCategories.map((s) => {
                        const sel = draftService === s.label;
                        return (
                          <Pressable
                            key={s.id || s.slug || s.label}
                            onPress={() => setDraftService(s.label)}
                            style={[
                              styles.serviceChip,
                              { backgroundColor: sel ? colors.primary : colors.background, borderColor: sel ? colors.primary : colors.border },
                            ]}
                          >
                            <Text style={[styles.serviceChipText, { color: sel ? colors.primaryForeground : colors.foreground }]}>
                              {s.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                    <View style={styles.editorActions}>
                      <Button label={t.booking.cancel} variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label={t.booking.save} size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label={tx.problem}
                value={problem}
                onEdit={() => openEditor('problem')}
                open={editing === 'problem'}
                editor={
                  <View style={styles.editor}>
                    <TextInput
                      value={draftProblem}
                      onChangeText={(val) => setDraftProblem(val)}
                      multiline
                      maxLength={PROBLEM_MAX_LENGTH}
                      style={[styles.problemInput, styles.editorInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                    />
                    {errorView(draftError)}
                    <View style={styles.editorActions}>
                      <Button label={t.booking.cancel} variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label={t.booking.save} size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label={tx.attached}
                value={attachmentSummary || tx.nothingAttached}
                muted={!attachmentSummary}
                onEdit={() => openEditor('attached')}
                open={editing === 'attached'}
                editor={
                  <View style={styles.editor}>
                    {renderMediaPicker(draftPhotos, setDraftPhotos, draftVideo, setDraftVideo, '', () => {})}
                    <View style={styles.editorActions}>
                      <Button label={t.booking.cancel} variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label={t.booking.save} size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label={tx.addressLabel}
                value={address}
                onEdit={() => openEditor('location')}
                open={editing === 'location'}
                editor={
                  <View style={styles.editor}>
                    <LocationPicker
                      purpose="job"
                      value={draftLocation}
                      savedPlaces={savedPlaces}
                      onChange={setDraftLocation}
                      hasError={Boolean(draftError)}
                    />
                    <View style={styles.editorActions}>
                      <Button label={t.booking.cancel} variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label={t.booking.save} size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label={tx.currentAddress}
                value={
                  locationSelection.latitude !== null &&
                  locationSelection.longitude !== null
                    ? `${locationSelection.latitude.toFixed(5)}, ${locationSelection.longitude.toFixed(5)}`
                    : tx.addressOnly
                }
                muted={
                  locationSelection.latitude === null ||
                  locationSelection.longitude === null
                }
                last={!canOpenMapNavigation(locationSelection, undefined, address)}
              />
              {canOpenMapNavigation(locationSelection, undefined, address) ? (
                <View style={[styles.mapActionRow, { borderTopColor: colors.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={tx.navigateLabel}
                    testID="request-navigate-button"
                    onPress={() => void openMapNavigation(locationSelection, undefined, address)}
                    style={({ pressed }) => [
                      styles.mapActionButton,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Feather name="navigation" size={15} color={colors.primary} />
                    <Text style={[styles.mapActionText, { color: colors.primary }]}>{tx.navigateToLocation}</Text>
                    <Feather name="arrow-up-right" size={14} color={colors.mutedForeground} style={{ marginLeft: 'auto' }} />
                  </Pressable>
                </View>
              ) : null}
            </View>
            {isEmergency ? (
              <View style={{ marginTop: 14 }}>
                <Notice
                  tone="brand"
                  icon="flash-outline"
                  text={tx.sosNotice}
                />
              </View>
            ) : (
              <Notice tone="brand" icon="shield-checkmark-outline" text={tx.findNotice} />
            )}
            {editing ? null : errorView(error)}
          </>
        )}
      </KeyboardAwareScrollViewCompat>

      <KeyboardFooter safeBottom={insets.bottom}>
      <View
        style={[
          styles.footer,
          { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: Platform.OS === 'web' ? 18 : insets.bottom + 14 },
        ]}
      >
        <Button
          label={
            isEmergency
              ? step === LAST_STEP
                ? tx.proceedSos
                : tx.continueReview
              : step === LAST_STEP
                ? tx.findTechnician
                : t.continue
          }
          icon={narrow && step === LAST_STEP ? undefined : 'arrow-forward'}
          loading={isSubmitting}
          disabled={!!editing}
          onPress={next}
          // An emergency's one action is solid red in both themes.
          style={[styles.nextAction, isEmergency && { backgroundColor: colors.destructive, borderColor: colors.destructive }]}
          textColor={isEmergency ? '#ffffff' : undefined}
        />
      </View>
      </KeyboardFooter>

      <ActionDialog request={photoSourceDialog} onClose={() => setPhotoSourceDialog(null)} />

      <ConfirmDialog
        visible={confirmLeave}
        title={tx.discardTitle}
        message={tx.discardMessage}
        confirmLabel={tx.discard}
        cancelLabel={tx.keepEditing}
        destructive
        onConfirm={() => {
          setConfirmLeave(false);
          leave();
        }}
        onCancel={() => setConfirmLeave(false)}
      />
    </View>
  );
}

type ReviewRowProps = {
  label: string;
  value: string;
  onEdit?: () => void;
  muted?: boolean;
  last?: boolean;
  open?: boolean;
  editor?: React.ReactNode;
};

function ReviewRow({ label, value, onEdit, muted, last = false, open, editor }: ReviewRowProps) {
  const colors = useColors();
  const content = (
    <>
      <Text style={[styles.reviewLabel, { color: open ? colors.primary : colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.reviewValue, { color: muted ? colors.mutedForeground : colors.foreground }]} numberOfLines={open ? 1 : 3}>
        {value}
      </Text>
      {onEdit && !open ? <Feather name="edit-2" size={15} color={colors.primary} /> : null}
    </>
  );
  const border = !last ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null;
  if (!onEdit) return <View style={[styles.reviewRow, border]}>{content}</View>;
  return (
    <View style={border}>
      <Pressable
        onPress={open ? undefined : onEdit}
        style={({ pressed }) => [styles.reviewRow, { opacity: pressed && !open ? 0.6 : 1 }]}
      >
        {content}
      </Pressable>
      {open ? editor : null}
    </View>
  );
}

const styles = StyleSheet.create({
  serviceError: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 6 },
  screen: { flex: 1 },
  stepStack: { gap: 14 },
  sectionCard: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  sectionCardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepCircle: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  stepCircleText: { fontFamily: 'Inter_700Bold', fontSize: 12.5, color: '#ffffff' },
  sectionCardTitle: { fontFamily: 'Inter_700Bold', fontSize: 15.5, letterSpacing: -0.2, flex: 1 },
  optionalTag: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  requestChip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  requestChipText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  quickTagPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  quickTagPillText: { fontFamily: 'Inter_600SemiBold', fontSize: 12.5 },
  emergencyInputsStack: { gap: 10 },
  topBar: { paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topSpacer: { width: 34 },
  stepText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  progressTrack: { height: 3 },
  progressFill: { height: 3 },
  content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 28 },
  firstLabel: { marginTop: 22 },
  sectionLabel: { marginTop: 26 },
  serviceScroll: { gap: 8, paddingVertical: 4 },
  serviceChip: { minHeight: 38, borderRadius: 19, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center' },
  serviceChipText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  problemHint: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 6 },
  problemInput: { minHeight: 120, borderWidth: 1, borderRadius: 14, padding: 14, fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21 },
  mediaContainer: { gap: 8 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumbnailWrap: { position: 'relative', width: 64, height: 64, borderRadius: 10, overflow: 'hidden' },
  thumbnail: { width: '100%', height: '100%' },
  removeThumb: { position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  addThumbBtn: { width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 2 },
  addThumbText: { fontSize: 10, fontWeight: '600' },
  mediaError: { fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 15, marginTop: 2 },
  videoAttachedCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderWidth: 1, borderRadius: 10 },
  videoAttachedText: { fontSize: 13, flex: 1, marginLeft: 8, fontWeight: '500' },
  addVideoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, borderWidth: 1, borderStyle: 'dashed', borderRadius: 10 },
  addVideoText: { fontSize: 13, fontWeight: '600' },
  reviewCard: { borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, marginTop: 22, marginBottom: 14 },
  reviewRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  reviewLabel: { width: 95, fontFamily: 'Inter_500Medium', fontSize: 13 },
  reviewValue: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 20 },
  editor: { paddingBottom: 14, gap: 10 },
  editorInput: { minHeight: 100 },
  editorActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  editorAction: { flex: 1 },
  errorRow: { flexDirection: 'row', gap: 7, alignItems: 'flex-start', marginTop: 10 },
  error: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18 },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  backAction: { minWidth: 96 },
  backActionNarrow: { minWidth: 76 },
  nextAction: { flex: 1 },
  mapActionRow: { paddingVertical: 12, borderTopWidth: 1 },
  mapActionButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  mapActionText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  step1MapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 10,
  },
  step1MapText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
  },
  sosInlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  sosDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#ef4444',
  },
  sosInlineBadgeText: {
    color: '#ef4444',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  emergencyContactCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  emergencyContactHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emergencyContactTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    flex: 1,
  },
  autoFillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  autoFillBadgeText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 11,
  },
  emergencyContactHint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    lineHeight: 16,
    marginTop: 4,
    marginBottom: 12,
  },
  emergencyInputsRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  emergencyInputCol: {
    flex: 1,
    minWidth: 130,
  },
  inputMicroLabel: {
    fontFamily: 'Inter_500Medium',
    fontSize: 11,
    marginBottom: 4,
  },
  contactTextInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
  },
  emergencyQuickTagsWrap: {
    marginBottom: 10,
  },
  emergencyQuickLabel: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    marginBottom: 6,
  },
  quickTagsScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  emergencyQuickTag: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  emergencyQuickTagText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
  },
});
