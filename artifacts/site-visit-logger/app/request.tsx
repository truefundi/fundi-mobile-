import { vibrate, notify } from '@/lib/haptics';
import * as ImagePicker from 'expo-image-picker';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Image, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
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
  MAX_VIDEO_SECONDS,
  MAX_VIDEO_SIZE_BYTES,
  MAX_VIDEO_SIZE_LABEL,
} from '@/constants/uploads';
import { normalizeLocationSelection, canOpenMapNavigation, openMapNavigation } from '@/lib/location';
import { persistRequestMedia } from '@/lib/requestMedia';
import { LocationPicker, type LocationSelection } from '@/components/ui/LocationPicker';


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

  const [service, setService] = useState(
    isEmergency
      ? (serviceParam || 'Emergency Service')
      : (serviceParam || SERVICES[0]?.label || 'General Maintenance')
  );
  const [categoryId, setCategoryId] = useState<string | undefined>(categoryIdParam);
  const { addRequest } = useFundi();
  const { account } = useAuth();
  const { profile, savedPlaces, preferences } = useProfile();
  const defaultPlace = savedPlaces.find((place) => place.id === preferences.defaultPlaceId);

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

  const [locationSelection, setLocationSelection] = useState<LocationSelection>({
    address: defaultPlace?.address ?? '',
    latitude: defaultPlace?.latitude ?? null,
    longitude: defaultPlace?.longitude ?? null,
  });
  const address = locationSelection.address;
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [problemError, setProblemError] = useState('');
  const [addressError, setAddressError] = useState('');
  const [error, setError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);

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
      if (!isRequestVideoMimeType(mimeType)) {
        setVidErr('Choose an MP4 or MOV video. Other video types cannot be attached.');
        return;
      }
      if (asset.fileSize && asset.fileSize > MAX_VIDEO_SIZE_BYTES) {
        setVidErr(`Video must be under ${MAX_VIDEO_SIZE_LABEL}.`);
        return;
      }
      const seconds = asset.duration ? asset.duration / 1000 : await readWebVideoSeconds(asset.uri);
      // Half a second of slack: pickers round, and a 30 s clip can report 30.02.
      if (seconds && seconds > MAX_VIDEO_SECONDS + 0.5) {
        setVidErr(`Video is too long. It can be up to ${MAX_VIDEO_SECONDS} seconds.`);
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
            <Text style={[styles.addVideoText, { color: colors.primary }]}>Add Video (max {MAX_VIDEO_SECONDS} sec)</Text>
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
          <View style={styles.stepStack}>
            <PageHeading
              eyebrow={isEmergency ? 'Emergency SOS' : service}
              title={isEmergency ? 'Urgent Request' : 'Request a technician'}
              subtitle={
                isEmergency
                  ? 'Complete the 3 required steps below for immediate dispatch.'
                  : 'Complete the steps below to match with a nearby technician.'
              }
            />

            {/* Step 1 Card: Service Type */}
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionCardHead}>
                <View style={[styles.stepCircle, { backgroundColor: accentColor }]}>
                  <Text style={styles.stepCircleText}>1</Text>
                </View>
                <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                  Service type <Text style={{ color: colors.destructive }}>*</Text>
                </Text>
              </View>
              <View style={styles.chipWrap}>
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
              </View>
              {serviceError ? (
                <Text style={[styles.serviceError, { color: colors.destructive }]} testID="request-service-error">
                  {serviceError}
                </Text>
              ) : null}
            </View>

            {/* Step 2 Card: What is the problem? */}
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionCardHead}>
                <View style={[styles.stepCircle, { backgroundColor: accentColor }]}>
                  <Text style={styles.stepCircleText}>2</Text>
                </View>
                <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                  What is the problem? <Text style={{ color: colors.destructive }}>*</Text>
                </Text>
              </View>

              {isEmergency && (
                <View style={styles.chipWrap}>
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
                accessibilityLabel="Describe the problem"
                testID="problem-input"
                value={problem}
                onChangeText={(val) => {
                  setProblem(val);
                  if (problemError) setProblemError('');
                }}
                placeholder={isEmergency ? 'Describe what happened (e.g. burst pipe in kitchen)...' : 'Describe the issue briefly...'}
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
                    ? `At least ${PROBLEM_MIN_LENGTH} characters (${problem.trim().length}/${PROBLEM_MIN_LENGTH})`
                    : `${problem.trim().length} characters`}
                </Text>
              )}
              {errorView(problemError, 'problem-error')}
            </View>

            {/* Step 3 Card: Location */}
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionCardHead}>
                <View style={[styles.stepCircle, { backgroundColor: accentColor }]}>
                  <Text style={styles.stepCircleText}>3</Text>
                </View>
                <Text style={[styles.sectionCardTitle, { color: colors.foreground }]}>
                  Where do you need help? <Text style={{ color: colors.destructive }}>*</Text>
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
                    Callback contact
                  </Text>
                  <View style={[styles.autoFillBadge, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.autoFillBadgeText, { color: colors.primary }]}>Auto-filled</Text>
                  </View>
                </View>
                <View style={styles.emergencyInputsStack}>
                  <View>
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
                        { backgroundColor: inputBg, color: colors.foreground, borderColor: inputBorder },
                      ]}
                    />
                  </View>
                  <View>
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
                  Photos & video <Text style={[styles.optionalTag, { color: colors.mutedForeground }]}>(optional)</Text>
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
                    <LocationPicker
                      purpose="job"
                      value={draftLocation}
                      savedPlaces={savedPlaces}
                      onChange={setDraftLocation}
                      hasError={Boolean(draftError)}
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
                value={
                  locationSelection.latitude !== null &&
                  locationSelection.longitude !== null
                    ? `${locationSelection.latitude.toFixed(5)}, ${locationSelection.longitude.toFixed(5)}`
                    : 'Address only'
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
                    accessibilityLabel="Navigate to request location"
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
