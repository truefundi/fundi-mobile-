import { vibrate, notify } from '@/lib/haptics';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Image, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FieldLabel } from '@/components/ui/FieldLabel';
import { Notice } from '@/components/ui/Notice';
import { PageHeading } from '@/components/ui/PageHeading';
import { useColors } from '@/hooks/useColors';
import { SERVICES } from '@/constants/services';
import { useCategories } from '@/lib/categories-api';
import { PLACE_ICON, type SavedPlace } from '@/constants/places';
import { useAuth } from '@/context/AuthContext';
import { useProfile } from '@/context/ProfileContext';
import { useFundi } from '@/context/FundiContext';
import { inferUploadMimeType, MAX_UPLOAD_SIZE_BYTES, MAX_UPLOAD_SIZE_LABEL } from '@/constants/uploads';
import { normalizeLocationSelection, canOpenMapNavigation, openMapNavigation } from '@/lib/location';
import { persistRequestMedia } from '@/lib/requestMedia';
import { geocodeLocation } from '@/lib/jobs-api';

const MAX_VIDEO_SECONDS = 120;
const MAX_PHOTOS = 5;

const STEP_NAMES = ['Details', 'Review'] as const;
const LAST_STEP = STEP_NAMES.length;

const PROBLEM_REQUIRED = 'Tell us what happened so we can find the right technician.';
// The API refuses a job whose description or address is shorter than these.
const PROBLEM_MIN_LENGTH = 10;
const PROBLEM_MAX_LENGTH = 5000;
const ADDRESS_MIN_LENGTH = 3;
const PROBLEM_TOO_SHORT = `Describe the problem in at least ${PROBLEM_MIN_LENGTH} characters.`;
const ADDRESS_REQUIRED = 'Add the address where the service is needed.';
const ADDRESS_TOO_SHORT = `Add a fuller address (at least ${ADDRESS_MIN_LENGTH} characters).`;

/** Why a problem description cannot be sent, or '' when it can. */
function problemIssue(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return PROBLEM_REQUIRED;
  if (trimmed.length < PROBLEM_MIN_LENGTH) return PROBLEM_TOO_SHORT;
  return '';
}

/** Why an address cannot be sent, or '' when it can. */
function addressIssue(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return ADDRESS_REQUIRED;
  if (trimmed.length < ADDRESS_MIN_LENGTH) return ADDRESS_TOO_SHORT;
  return '';
}
const LOCATION_NOT_FOUND =
  "We couldn't find this address on the map. Use your current location or choose a saved place so nearby technicians can be matched.";

/** Looks up coordinates for a typed address. Returns null when it cannot be placed. */
async function geocodeTypedAddress(address: string): Promise<{ latitude: number; longitude: number } | null> {
  if (!address) return null;
  if (Platform.OS !== 'web') {
    try {
      const results = await Location.geocodeAsync(address);
      const first = results?.[0];
      if (first && Number.isFinite(first.latitude) && Number.isFinite(first.longitude)) {
        return { latitude: first.latitude, longitude: first.longitude };
      }
    } catch {
      // Use the backend geocoder when the device provider is unavailable.
    }
  }
  try {
    const result = await geocodeLocation(address);
    return Number.isFinite(result.latitude) && Number.isFinite(result.longitude)
      ? { latitude: result.latitude, longitude: result.longitude }
      : null;
  } catch {
    return null;
  }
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

export default function RequestScreen() {
  const colors = useColors();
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

  const { categories } = useCategories();
  const activeCategories = categories.length > 0 ? categories : SERVICES;

  const [service, setService] = useState(
    isEmergency
      ? (serviceParam || 'Emergency Service')
      : (serviceParam || SERVICES[0]?.label || 'General Maintenance')
  );
  const [categoryId, setCategoryId] = useState<string | undefined>(categoryIdParam);
  const { addRequest } = useFundi();
  const { account } = useAuth();
  const { profile, savedPlaces, preferences } = useProfile();
  const defaultAddress = savedPlaces.find((place) => place.id === preferences.defaultPlaceId)?.address;

  // Emergency contact info auto-fill
  const defaultContactName = profile?.name || account?.name || '';
  const defaultContactPhone = profile?.phone || account?.phone || '';
  const [contactName, setContactName] = useState(defaultContactName);
  const [contactPhone, setContactPhone] = useState(defaultContactPhone);

  useEffect(() => {
    if (defaultContactName && !contactName) setContactName(defaultContactName);
    if (defaultContactPhone && !contactPhone) setContactPhone(defaultContactPhone);
  }, [defaultContactName, defaultContactPhone]);

  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState('');
  
  const [photos, setPhotos] = useState<FileData[]>([]);
  const [photoError, setPhotoError] = useState('');
  const [video, setVideo] = useState<FileData | null>(null);
  const [videoError, setVideoError] = useState('');
  const [videoSeconds, setVideoSeconds] = useState<number>();
  const [isPickingVideo, setIsPickingVideo] = useState(false);

  const [address, setAddress] = useState(defaultAddress ?? '');
  const [currentAddressCoords, setCurrentAddressCoords] = useState<string>('');
  const [isUsingCurrentLocation, setIsUsingCurrentLocation] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [problemError, setProblemError] = useState('');
  const [addressError, setAddressError] = useState('');
  const [error, setError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);

  const [editing, setEditing] = useState<Editing>(null);
  const [draftService, setDraftService] = useState(service);
  const [draftProblem, setDraftProblem] = useState('');
  const [draftAddress, setDraftAddress] = useState('');
  const [draftCoords, setDraftCoords] = useState('');
  const [draftPhotos, setDraftPhotos] = useState<FileData[]>([]);
  const [draftVideo, setDraftVideo] = useState<FileData | null>(null);
  const [draftError, setDraftError] = useState('');

  useEffect(() => {
    if (defaultAddress && !isEmergency) setAddress((current) => (current.trim() ? current : defaultAddress));
  }, [defaultAddress, isEmergency]);

  // Auto-fill current GPS location in emergency flow
  useEffect(() => {
    if (!isEmergency) return;
    let active = true;

    const autoFetchGpsLocation = async () => {
      setIsLocating(true);
      try {
        if (Platform.OS === 'web') {
          if (typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                if (!active) return;
                const coords = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
                setCurrentAddressCoords(coords);
                setIsUsingCurrentLocation(true);
                setAddress((prev) => (prev && prev !== defaultAddress ? prev : `Current Location (${coords})`));
                setIsLocating(false);
              },
              () => {
                if (active) setIsLocating(false);
              },
              { enableHighAccuracy: true, timeout: 8000 }
            );
          } else {
            if (active) setIsLocating(false);
          }
        } else {
          const perm = await Location.requestForegroundPermissionsAsync();
          if (perm.granted) {
            const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            if (!active) return;
            const coords = `${current.coords.latitude.toFixed(6)}, ${current.coords.longitude.toFixed(6)}`;
            setCurrentAddressCoords(coords);
            setIsUsingCurrentLocation(true);
            try {
              const geocoded = await Location.reverseGeocodeAsync({
                latitude: current.coords.latitude,
                longitude: current.coords.longitude,
              });
              if (!active) return;
              if (geocoded && geocoded.length > 0) {
                const place = geocoded[0];
                const parts = [place.name, place.street, place.district || place.subregion, place.city].filter(Boolean);
                const resolved = parts.join(', ') || `Current GPS Location (${coords})`;
                setAddress(resolved);
              } else {
                setAddress(`Current GPS Location (${coords})`);
              }
            } catch {
              if (active) setAddress(`Current GPS Location (${coords})`);
            }
          }
          if (active) setIsLocating(false);
        }
      } catch {
        if (active) setIsLocating(false);
      }
    };

    void autoFetchGpsLocation();

    return () => {
      active = false;
    };
  }, [isEmergency, defaultAddress]);

  const hasAddress = address.trim().length > 0;
  const hasProgress = problem.trim().length > 0 || photos.length > 0 || !!video || (hasAddress && address !== defaultAddress);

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

  const handleAddPhoto = async (currentPhotos: FileData[], setPhotoList: React.Dispatch<React.SetStateAction<FileData[]>>, setErr: (msg: string) => void) => {
    setErr('');
    if (currentPhotos.length >= MAX_PHOTOS) {
      setErr(`You can attach a maximum of ${MAX_PHOTOS} photos.`);
      return;
    }
    try {
      let result: ImagePicker.ImagePickerResult;
      if (Platform.OS === 'web') {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.78, allowsMultipleSelection: true });
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setErr('Allow access to your photos to attach one.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.78, allowsMultipleSelection: true });
      }
      const assets = result.canceled ? [] : result.assets;
      if (assets.length === 0) return;

      const newPhotos: FileData[] = [];
      for (const asset of assets) {
        if (!asset.uri) continue;
        const mimeType = inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType) ?? 'image/jpeg';
        if (asset.fileSize && asset.fileSize > MAX_UPLOAD_SIZE_BYTES) {
          setErr(`Each photo must be no larger than ${MAX_UPLOAD_SIZE_LABEL}.`);
          continue;
        }
        newPhotos.push({
          uri: asset.uri,
          name: asset.fileName ?? undefined,
          size: asset.fileSize ?? undefined,
          mimeType,
        });
      }

      setPhotoList((current) => [...current, ...newPhotos].slice(0, MAX_PHOTOS));
      await vibrate();
    } catch {
      setErr('We could not open that photo. Please try again.');
    }
  };

  const handleAddVideo = async (setVid: React.Dispatch<React.SetStateAction<FileData | null>>, setVidErr: (msg: string) => void) => {
    setVidErr('');
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setVidErr('Allow access to your videos to attach one.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
      const asset = result.canceled ? undefined : result.assets[0];
      if (!asset?.uri) return;
      const mimeType = inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType);
      if (!mimeType) {
        setVidErr('We could not verify this video type.');
        return;
      }
      if (asset.fileSize && asset.fileSize > MAX_UPLOAD_SIZE_BYTES) {
        setVidErr(`Video must be under ${MAX_UPLOAD_SIZE_LABEL}.`);
        return;
      }
      const seconds = asset.duration ? asset.duration / 1000 : undefined;
      if (seconds && seconds > MAX_VIDEO_SECONDS) {
        setVidErr(`Video is too long. Max duration is ${MAX_VIDEO_SECONDS / 60} minutes.`);
        return;
      }
      setVid({
        uri: asset.uri,
        name: asset.fileName ?? undefined,
        size: asset.fileSize ?? undefined,
        mimeType,
      });
      setVideoSeconds(seconds);
      await vibrate();
    } catch {
      setVidErr('Could not open video.');
    }
  };

  const handleLocationAction = async (applyCoords: (val: string) => void, failVal: (msg: string) => void) => {
    if (isUsingCurrentLocation) {
      setIsUsingCurrentLocation(false);
      applyCoords('');
      return;
    }

    failVal('');
    setIsLocating(true);
    try {
      let coordsText = '';
      if (Platform.OS === 'web') {
        await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              coordsText = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
              resolve(null);
            },
            () => reject(new Error('Permission denied'))
          );
        });
      } else {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) {
          failVal('Location permission required.');
          setIsLocating(false);
          return;
        }
        const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        coordsText = `${current.coords.latitude.toFixed(6)}, ${current.coords.longitude.toFixed(6)}`;
      }
      setIsUsingCurrentLocation(true);
      applyCoords(coordsText);
    } catch {
      failVal('Could not fetch coordinates.');
    } finally {
      setIsLocating(false);
    }
  };

  // An emergency goes to technicians of one trade, so it needs a real catalog service.
  const [serviceError, setServiceError] = useState('');
  const checkDetails = (): boolean => {
    const pErr = problemIssue(problem);
    const aErr = addressIssue(address);
    const sErr = isEmergency && !categoryId ? 'Choose the kind of emergency so the right technicians are alerted.' : '';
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
  const draftIdRef = useRef<string | undefined>(undefined);
  const submit = async () => {
    if (submittingRef.current) return;
    if (!checkDetails()) {
      setStep(1);
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      let selectedLocation = normalizeLocationSelection({
        coordinates: currentAddressCoords,
        address: address.trim(),
      });
      // Technicians are matched by distance, so the request needs a real map
      // position. Look the typed address up; if that fails, ask for one rather
      // than guessing.
      if (selectedLocation.latitude === undefined || selectedLocation.longitude === undefined) {
        const found = await geocodeTypedAddress(address.trim());
        if (!found) {
          setAddressError(LOCATION_NOT_FOUND);
          setStep(1);
          await notify('warning');
          return;
        }
        selectedLocation = { ...selectedLocation, ...found };
      }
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
        locationLabel: address.trim() || 'Current GPS Location',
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
        router.replace({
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
      setError(submitError instanceof Error ? submitError.message : 'Your request could not be sent. Please try again.');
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
    setDraftAddress(address);
    setDraftCoords(currentAddressCoords);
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
      setService(draftService);
    } else if (editing === 'problem') {
      const issue = problemIssue(draftProblem);
      if (issue) return setDraftError(issue);
      setProblem(draftProblem);
      setProblemError('');
    } else if (editing === 'attached') {
      setPhotos([...draftPhotos]);
      setVideo(draftVideo);
    } else if (editing === 'location') {
      const issue = addressIssue(draftAddress);
      if (issue) return setDraftError(issue);
      setAddress(draftAddress);
      setCurrentAddressCoords(draftCoords);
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
            onPress={() => handleAddPhoto(currentPhotos, setPhotoList, setErrState)}
            style={[styles.addThumbBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="camera-outline" size={20} color={colors.primary} />
            <Text style={[styles.addThumbText, { color: colors.primary }]}>Add Photo</Text>
          </Pressable>
        )}
      </View>
      {errState ? <Text style={[styles.mediaError, { color: colors.destructive }]}>{errState}</Text> : null}

      <View style={{ marginTop: 10 }}>
        {currentVid ? (
          <View style={[styles.videoAttachedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons name="videocam" size={18} color={colors.primary} />
            <Text style={[styles.videoAttachedText, { color: colors.foreground }]} numberOfLines={1}>
              Video attached {videoSeconds ? `(${formatDuration(videoSeconds)})` : ''}
            </Text>
            <Pressable onPress={() => setVid(null)}>
              <Feather name="x" size={16} color={colors.destructive} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => handleAddVideo(setVid, setErrState)}
            style={[styles.addVideoBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="videocam-outline" size={18} color={colors.primary} />
            <Text style={[styles.addVideoText, { color: colors.primary }]}>Add Video (max 2 mins)</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  const attachmentSummary = [photos.length ? `${photos.length} photo(s)` : null, video ? 'Video' : null].filter(Boolean).join(' and ');

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 12 : insets.top + 8 }]}>
        <BackButton
          onPress={goBack}
          testID="request-back-button"
          accessibilityLabel={editing ? 'Close editor' : step > 1 ? 'Go back' : 'Close request'}
        />
        {isEmergency ? (
          <View style={styles.sosInlineBadge} testID="emergency-priority-badge">
            <View style={styles.sosDot} />
            <Text style={styles.sosInlineBadgeText}>SOS Priority</Text>
          </View>
        ) : (
          <Text style={[styles.stepText, { color: colors.mutedForeground }]}>
            Step {step} of {LAST_STEP} · {STEP_NAMES[step - 1]}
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

      <KeyboardAwareScrollViewCompat contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {step === 1 && (
          <>
            <PageHeading
              eyebrow={isEmergency ? 'Emergency SOS' : service}
              title={isEmergency ? 'Urgent Request Details' : 'Tell us what you need'}
              subtitle={
                isEmergency
                  ? 'Nearest verified specialist dispatched directly upon confirmation.'
                  : 'Fill in the required fields to connect with a verified technician.'
              }
            />

            {isEmergency && (
              <View style={[styles.emergencyContactCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.emergencyContactHeader}>
                  <Ionicons name="call-outline" size={16} color="#ef4444" />
                  <Text style={[styles.emergencyContactTitle, { color: colors.foreground }]}>
                    Emergency Callback Info
                  </Text>
                  <View style={[styles.autoFillBadge, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.autoFillBadgeText, { color: colors.mutedForeground }]}>Auto-filled</Text>
                  </View>
                </View>
                <Text style={[styles.emergencyContactHint, { color: colors.mutedForeground }]}>
                  Direct callback contact for the responding specialist.
                </Text>
                <View style={styles.emergencyInputsRow}>
                  <View style={styles.emergencyInputCol}>
                    <Text style={[styles.inputMicroLabel, { color: colors.mutedForeground }]}>Contact Name</Text>
                    <TextInput
                      accessibilityLabel="Emergency contact name"
                      testID="emergency-contact-name-input"
                      value={contactName}
                      onChangeText={setContactName}
                      placeholder="Contact Name"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.contactTextInput,
                        { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border },
                      ]}
                    />
                  </View>
                  <View style={styles.emergencyInputCol}>
                    <Text style={[styles.inputMicroLabel, { color: colors.mutedForeground }]}>Callback Phone</Text>
                    <TextInput
                      accessibilityLabel="Emergency callback phone"
                      testID="emergency-contact-phone-input"
                      value={contactPhone}
                      onChangeText={setContactPhone}
                      keyboardType="phone-pad"
                      placeholder="078..."
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.contactTextInput,
                        { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border },
                      ]}
                    />
                  </View>
                </View>
              </View>
            )}

            <FieldLabel label="Service Type" required style={styles.firstLabel} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.serviceScroll}>
              {activeCategories.map((s) => {
                const selected = service === s.label;
                return (
                  <Pressable
                    key={s.id || s.slug || s.label}
                    onPress={() => {
                      setService(s.label);
                      setCategoryId(s.id);
                      setServiceError('');
                    }}
                    style={[
                      styles.serviceChip,
                      {
                        backgroundColor: selected ? (isEmergency ? '#ef4444' : colors.primary) : colors.card,
                        borderColor: selected ? (isEmergency ? '#ef4444' : colors.primary) : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.serviceChipText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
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

            <FieldLabel label="What is the problem?" required style={styles.sectionLabel} />
            {isEmergency && (
              <View style={styles.emergencyQuickTagsWrap}>
                <Text style={[styles.emergencyQuickLabel, { color: colors.mutedForeground }]}>
                  Quick Problem Select:
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickTagsScroll}>
                  {[
                    'Burst Pipe / Flooding',
                    'Electrical Sparking / Outage',
                    'Gas Odor / Hazard',
                    'Door Lockout / Break-in',
                    'HVAC Breakdown',
                  ].map((tag) => {
                    const isSelected = problem === tag;
                    return (
                      <Pressable
                        key={tag}
                        onPress={() => {
                          setProblem(tag);
                          if (problemError) setProblemError('');
                        }}
                        style={[
                          styles.emergencyQuickTag,
                          {
                            backgroundColor: isSelected ? 'rgba(239, 68, 68, 0.08)' : colors.card,
                            borderColor: isSelected ? '#ef4444' : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.emergencyQuickTagText,
                            { color: isSelected ? '#ef4444' : colors.foreground },
                          ]}
                        >
                          {tag}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}
            <TextInput
              accessibilityLabel="Describe the problem"
              testID="problem-input"
              value={problem}
              onChangeText={(val) => {
                setProblem(val);
                if (problemError) setProblemError('');
              }}
              placeholder={isEmergency ? "Describe emergency details (e.g., flooding in kitchen, main switch tripped)..." : "For example: the kitchen tap has been leaking..."}
              placeholderTextColor={colors.mutedForeground}
              maxLength={5000}
              multiline
              maxLength={PROBLEM_MAX_LENGTH}
              textAlignVertical="top"
              style={[
                styles.problemInput,
                { backgroundColor: colors.card, borderColor: problemError ? colors.destructive : colors.border, color: colors.foreground },
              ]}
            />
            {problemError ? null : (
              <Text style={[styles.problemHint, { color: colors.mutedForeground }]} testID="problem-length-hint">
                {problem.trim().length < PROBLEM_MIN_LENGTH
                  ? `At least ${PROBLEM_MIN_LENGTH} characters (${problem.trim().length}/${PROBLEM_MIN_LENGTH})`
                  : `${problem.trim().length} characters`}
              </Text>
            )}
            {errorView(problemError, 'problem-error')}

            <FieldLabel label={`Photos (up to ${MAX_PHOTOS}) & Video (1 max)`} optional style={styles.sectionLabel} />
            {renderMediaPicker(photos, setPhotos, video, setVideo, photoError, setPhotoError)}

            <FieldLabel label="Where is the service needed?" required style={styles.sectionLabel} />
            {isLocating && (
              <View style={[styles.emergencyGpsBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <ActivityIndicator size="small" color="#ef4444" />
                <Text style={[styles.emergencyGpsBannerText, { color: colors.mutedForeground }]}>
                  Auto-detecting current GPS coordinates...
                </Text>
              </View>
            )}
            {isUsingCurrentLocation && !isLocating && (
              <View style={[styles.emergencyGpsBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="location" size={16} color="#ef4444" />
                <Text style={[styles.emergencyGpsBannerText, { color: colors.foreground }]}>
                  Current GPS location auto-filled
                </Text>
              </View>
            )}
            <AddressFields
              value={address}
              onChange={(val) => {
                setAddress(val);
                if (addressError) setAddressError('');
              }}
              places={savedPlaces}
              hasError={!!addressError}
              isLocating={isLocating}
              isUsingCurrentLocation={isUsingCurrentLocation}
              onLocationAction={() => handleLocationAction(setCurrentAddressCoords, setError)}
            />
            {canOpenMapNavigation(currentAddressCoords, undefined, address) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Show address on map"
                testID="address-show-map-button"
                onPress={() => void openMapNavigation(currentAddressCoords, undefined, address)}
                style={({ pressed }) => [
                  styles.step1MapBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Feather name="map-pin" size={14} color={colors.primary} />
                <Text style={[styles.step1MapText, { color: colors.foreground }]}>Show on Map / Preview Route</Text>
                <Feather name="navigation" size={13} color={colors.mutedForeground} style={{ marginLeft: 'auto' }} />
              </Pressable>
            ) : null}
            {errorView(addressError, 'address-error')}
            {errorView(error)}
          </>
        )}
        {step === 2 && (
          <>
            <PageHeading
              eyebrow="Almost there"
              title="Review your request"
              subtitle="Tap any line to change details before proceeding."
            />
            <View style={[styles.reviewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ReviewRow
                label="Service"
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
                      <Button label="Cancel" variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label="Save" size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label="Problem"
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
                      <Button label="Cancel" variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label="Save" size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label="Attached"
                value={attachmentSummary || 'Nothing attached'}
                muted={!attachmentSummary}
                onEdit={() => openEditor('attached')}
                open={editing === 'attached'}
                editor={
                  <View style={styles.editor}>
                    {renderMediaPicker(draftPhotos, setDraftPhotos, draftVideo, setDraftVideo, '', () => {})}
                    <View style={styles.editorActions}>
                      <Button label="Cancel" variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label="Save" size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label="Address Label"
                value={address}
                onEdit={() => openEditor('location')}
                open={editing === 'location'}
                editor={
                  <View style={styles.editor}>
                    <AddressFields
                      value={draftAddress}
                      onChange={(val) => setDraftAddress(val)}
                      places={savedPlaces}
                      hasError={false}
                      isLocating={isLocating}
                      isUsingCurrentLocation={isUsingCurrentLocation}
                      onLocationAction={() => handleLocationAction(setDraftCoords, setError)}
                      inputBackground={colors.background}
                    />
                    <View style={styles.editorActions}>
                      <Button label="Cancel" variant="outline" size="small" onPress={closeEditor} style={styles.editorAction} />
                      <Button label="Save" size="small" icon="checkmark" onPress={saveEditor} style={styles.editorAction} />
                    </View>
                  </View>
                }
              />
              <ReviewRow
                label="Current Address"
                value={currentAddressCoords || 'Not enabled'}
                muted={!currentAddressCoords}
                last={!canOpenMapNavigation(currentAddressCoords, undefined, address)}
              />
              {canOpenMapNavigation(currentAddressCoords, undefined, address) ? (
                <View style={[styles.mapActionRow, { borderTopColor: colors.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Navigate to request location"
                    testID="request-navigate-button"
                    onPress={() => void openMapNavigation(currentAddressCoords, undefined, address)}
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
                    <Text style={[styles.mapActionText, { color: colors.primary }]}>Navigate to Location</Text>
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
                  text="SOS Dispatch: Request broadcasts immediately to nearby verified specialists upon confirmation."
                />
              </View>
            ) : (
              <Notice tone="brand" icon="shield-checkmark-outline" text="Find technician to dispatch a nearby verified specialist." />
            )}
            {editing ? null : errorView(error)}
          </>
        )}
      </KeyboardAwareScrollViewCompat>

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
                ? 'Proceed to SOS Dispatch'
                : 'Continue to Review'
              : step === LAST_STEP
                ? 'Find technician'
                : 'Continue'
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

      <ConfirmDialog
        visible={confirmLeave}
        title="Discard this request?"
        message="What you have entered so far will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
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

type AddressFieldsProps = {
  value: string;
  onChange: (value: string) => void;
  places: SavedPlace[];
  hasError: boolean;
  isLocating: boolean;
  isUsingCurrentLocation: boolean;
  onLocationAction: () => void;
  inputBackground?: string;
};

function AddressFields({ value, onChange, places, hasError, isLocating, isUsingCurrentLocation, onLocationAction, inputBackground }: AddressFieldsProps) {
  const colors = useColors();

  return (
    <>
      <Button
        label={isUsingCurrentLocation ? 'Remove Location' : 'Add Location'}
        variant="outline"
        icon={isUsingCurrentLocation ? 'close-outline' : 'navigate-outline'}
        onPress={onLocationAction}
        loading={isLocating}
        style={{ marginBottom: 12 }}
      />

      {places.length > 0 && !isUsingCurrentLocation ? (
        <View style={styles.placeRow}>
          {places.map((place) => {
            const selected = value === place.address;
            return (
              <Pressable
                key={place.id}
                onPress={() => onChange(place.address)} // Sets the address label / landmark into the request field
                style={[
                  styles.placeChip,
                  { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : colors.card },
                ]}
              >
                <Ionicons name={PLACE_ICON[place.kind] || 'location-outline'} size={15} color={selected ? colors.primaryForeground : colors.primary} />
                <Text numberOfLines={1} style={[styles.placeChipText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                  {place.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View
        style={[
          styles.addressCard,
          { backgroundColor: inputBackground ?? colors.card, borderColor: hasError ? colors.destructive : colors.border },
        ]}
      >
        <Ionicons name="location-outline" size={22} color={colors.primary} />
        <TextInput
          accessibilityLabel="Service address"
          value={value}
          onChangeText={onChange}
          placeholder="Street, area or landmark"
          placeholderTextColor={colors.mutedForeground}
          multiline
          style={[styles.addressText, { color: colors.foreground }]}
        />
      </View>
    </>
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
  placeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  placeChip: { minHeight: 38, maxWidth: '100%', borderRadius: 19, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13 },
  placeChipText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, flexShrink: 1 },
  addressCard: { minHeight: 56, borderWidth: 1, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 6 },
  addressText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 20, paddingTop: Platform.OS === 'ios' ? 0 : 4, paddingBottom: 0, textAlignVertical: 'center' },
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
  emergencyGpsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  emergencyGpsBannerText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
  },
});
