import { Feather, Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { CameraType } from 'expo-image-picker';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatPhone, initialsOf } from '@/constants/auth';
import { formatCompactAmount, isClosed } from '@/constants/jobs';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage, type Translations } from '@/context/LanguageContext';
import { useTabScreenPadding } from '@/hooks/useTabScreenPadding';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { profileKey } from '@/constants/storage';
import { useAuth } from '@/context/AuthContext';
import { useProfile } from '@/context/ProfileContext';
import { useFundi } from '@/context/FundiContext';
import { useWork } from '@/context/WorkContext';
import { DocumentReviewList } from '@/components/work/DocumentReviewList';
import { isServiceRejected, isWorkPending, isWorkRejected, isWorkVerified } from '@/constants/work';
import { withdrawMyService } from '@/lib/technician-services-api';
import { pickProfilePhoto } from '@/lib/profilePhoto';
import { launchPhotoPicker, type MediaSource } from '@/lib/media-source';
import { useMediaSourceDialog } from '@/components/ui/MediaSourceDialog';
import { fetchMyCompany, type MyCompany } from '@/lib/companies-api';
import { fetchJobPhoneStatus } from '@/lib/jobs-api';
import { COMPANY_STATUS } from '@/components/work/CompanyFields';
import {
  MAX_TECHNICIAN_DOCUMENT_BYTES,
  technicianUploadFile,
} from '@/services/technician-document-file';

type Link = {
  icon: keyof typeof Ionicons.glyphMap;
  /** Fixed English name: the row's key and testID, whatever the app language. */
  label: string;
  /** The row's text in the current language. */
  text: (t: Translations) => string;
  /** Omitted for the areas that arrive with the accounts release. */
  href?: Href;
  /** Shown only to people with a technician profile. */
  technicianOnly?: boolean;
};

const LINKS: Link[] = [
  { icon: 'person-outline', label: 'Edit profile', text: (t) => t.editProfile, href: '/profile-edit' },
  { icon: 'briefcase-outline', label: 'My services', text: (t) => t.myServicesTitle, href: '/activity' },
  { icon: 'star-outline', label: 'My ratings & reviews', text: (t) => t.home.myRatings, href: '/my-ratings' as any, technicianOnly: true },
  { icon: 'shield-checkmark-outline', label: 'Disputes & Disagreements', text: (t) => t.home.disputes, href: '/disputes' as any },
  { icon: 'card-outline', label: 'Payments', text: (t) => t.payments, href: '/payments' },
  { icon: 'notifications-outline', label: 'Notifications', text: (t) => t.notifications, href: '/notifications' },
  { icon: 'location-outline', label: 'Saved locations', text: (t) => t.savedLocations, href: '/saved-locations' },
  { icon: 'help-circle-outline', label: 'Help & support', text: (t) => t.helpAndSupport, href: '/help' },
  { icon: 'settings-outline', label: 'Settings', text: (t) => t.settings, href: '/settings' },
];

/** Which irreversible action is waiting on a confirmation. */
type PendingAction = 'signOut' | 'delete';

/** Spec 21 — the customer account hub. */
export default function ProfileScreen() {
  const colors = useColors();
  const { isDark, toggleTheme } = useTheme();
  const { t } = useLanguage();
  const bottomPadding = useTabScreenPadding();
  // No app header here, so the page clears the status bar itself.
  const { safeTop, gutter } = useResponsive();
  const topInset = safeTop;
  const router = useRouter();
  const { jobs } = useFundi();
  const {
    mode,
    setMode,
    status,
    profile,
    verificationChecklist,
    applicationError,
    resubmitDocument,
    uploadVerificationDocument,
    mine,
    done,
    earnings,
    refreshApplication,
  } = useWork();
  const missingApprovalItems = verificationChecklist?.items.filter((item) => !item.satisfied) ?? [];
  const hasTechnicianProfile = Boolean(profile);
  const links = LINKS.filter((link) => !link.technicianOnly || hasTechnicianProfile);
  // Only approved services get jobs.
  const approvedTrades = (profile?.serviceExperiences ?? []).filter((exp) => exp.status === 'APPROVED').length;
  // Approved technicians add services one at a time; each is reviewed on its own.
  const [serviceBusy, setServiceBusy] = useState<string | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<{ id: string; name: string } | null>(null);
  const [updatingDocumentId, setUpdatingDocumentId] = useState<string | null>(null);
  const runServiceAction = async (id: string, action: () => Promise<unknown>) => {
    setServiceBusy(id);
    setServiceError(null);
    try {
      await action();
      await refreshApplication();
    } catch (err) {
      setServiceError(err instanceof Error ? err.message : t.home.actionFailed);
    } finally {
      setServiceBusy(null);
    }
  };
  // Opening Profile re-reads the application, so an admin's latest decision shows here.
  useFocusEffect(
    useCallback(() => {
      if (hasTechnicianProfile || status !== 'none') void refreshApplication().catch(() => undefined);
    }, [hasTechnicianProfile, status, refreshApplication]),
  );
  // Whether the number is verified: requests skip the code step when it is.
  const [phoneVerified, setPhoneVerified] = useState<boolean | null>(null);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchJobPhoneStatus()
        .then((status) => {
          if (!cancelled) setPhoneVerified(status.verified);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, []),
  );
  // A company owner sees their company's review status next to their trades.
  const [company, setCompany] = useState<MyCompany | null>(null);
  useFocusEffect(
    useCallback(() => {
      // Asked straight away (no company answers 404 -> null) rather than after
      // the application reloads, so the card shows as soon as Profile opens.
      if (profile?.businessType !== 'COMPANY') {
        setCompany(null);
        return;
      }
      let cancelled = false;
      fetchMyCompany()
        .then((found) => {
          if (!cancelled) setCompany(found);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, [profile?.businessType]),
  );
  const { signOut, deleteAccount } = useAuth();
  const { profile: account, updateProfile } = useProfile();
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [imageError, setImageError] = useState(false);
  const effectivePhotoUri = account?.photoUri || profile?.profilePictureUrl;

  const completed = jobs.filter((job) => job.status === 'COMPLETED').length;
  const active = jobs.filter((job) => !isClosed(job.status)).length;

  // Hooks run before the early return below.
  const photoSource = useMediaSourceDialog();
  // The tabs only exist behind the sign-in guard; this covers the frame in
  // which the session has gone but the screen has not been torn down yet.
  if (!account) return null;

  const confirm = async () => {
    if (!pendingAction) return;
    setIsBusy(true);
    setActionError('');
    try {
      // Both paths clear the session, so the router drops back to sign-in.
      if (pendingAction === 'delete') {
        const phone = account.phone;
        await deleteAccount();
        // The server account is gone, so this device's picture, places and settings go with it.
        await AsyncStorage.removeItem(profileKey(phone)).catch(() => undefined);
      } else await signOut();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t.home.couldNotCompleteAction,
      );
    } finally {
      setIsBusy(false);
    }
  };

  const submitReplacement = async (
    documentId: string,
    file: ReturnType<typeof technicianUploadFile>,
  ) => {
    if (updatingDocumentId) return;
    setUpdatingDocumentId(documentId);
    try {
      await resubmitDocument(documentId, file);
      Alert.alert(t.home.documentResubmittedTitle, t.home.documentResubmittedBody);
    } catch (problem) {
      Alert.alert(
        t.home.couldNotReplaceDocument,
        problem instanceof Error ? problem.message : t.tryAgain,
      );
    } finally {
      setUpdatingDocumentId(null);
    }
  };

  const submitNationalId = async (file: ReturnType<typeof technicianUploadFile>) => {
    if (updatingDocumentId) return;
    setUpdatingDocumentId('national-id');
    try {
      await uploadVerificationDocument(file);
      Alert.alert(t.home.nationalIdSubmittedTitle, t.home.nationalIdSubmittedBody);
    } catch (problem) {
      Alert.alert(
        t.home.couldNotUploadNationalId,
        problem instanceof Error ? problem.message : t.tryAgain,
      );
    } finally {
      setUpdatingDocumentId(null);
    }
  };

  const uploadNationalId = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        copyToCacheDirectory: true,
        multiple: false,
        base64: false,
      });
      if (result.canceled || !result.assets[0]) return;
      await submitNationalId(
        technicianUploadFile(result.assets[0], 'national-id.jpg'),
      );
    } catch (problem) {
      Alert.alert(
        t.home.couldNotUploadNationalId,
        problem instanceof Error ? problem.message : t.tryAgain,
      );
    }
  };

  const takeNationalIdPhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t.home.cameraAccessNeeded, t.home.cameraForNationalId);
        return;
      }
      const result = await launchPhotoPicker('camera', {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        cameraType: CameraType.back,
        quality: 0.78,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.uri) return;
      await submitNationalId(technicianUploadFile(asset, 'national-id.jpg'));
    } catch (problem) {
      Alert.alert(
        t.home.couldNotUploadNationalId,
        problem instanceof Error ? problem.message : t.tryAgain,
      );
    }
  };

  const uploadReplacement = async (documentId: string) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        copyToCacheDirectory: true,
        multiple: false,
        base64: false,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      if (asset.size !== undefined && asset.size > MAX_TECHNICIAN_DOCUMENT_BYTES) {
        throw new Error(t.home.documentTooLarge);
      }
      const file = technicianUploadFile(asset, 'replacement-document.jpg');
      await submitReplacement(documentId, file);
    } catch (problem) {
      Alert.alert(
        t.home.couldNotReplaceDocument,
        problem instanceof Error ? problem.message : t.tryAgain,
      );
    }
  };

  const takeReplacementPhoto = async (documentId: string) => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t.home.cameraAccessNeeded, t.home.cameraForReplacement);
        return;
      }
      const result = await launchPhotoPicker('camera', {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        cameraType: CameraType.back,
        quality: 0.78,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.uri) return;
      await submitReplacement(
        documentId,
        technicianUploadFile(asset, 'replacement-document.jpg'),
      );
    } catch (problem) {
      Alert.alert(
        t.home.couldNotReplaceDocument,
        problem instanceof Error ? problem.message : t.tryAgain,
      );
    }
  };

  /** The camera on the avatar: pick a picture and save it straight away. */
  const changePhoto = async (source: MediaSource) => {
    setPhotoError('');
    try {
      const result = await pickProfilePhoto(source);
      if ('denied' in result) setPhotoError(source === 'camera' ? t.common.cameraPermission : t.home.allowPhotosForProfile);
      if (!('uri' in result)) return;
      setIsSavingPhoto(true);
      await updateProfile({ name: account.name, location: account.location, photoUri: result.uri });
    } catch {
      setPhotoError(t.home.pictureNotSaved);
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const working = mode === 'working';
  const workStatusLabel =
    isWorkVerified(status) ? t.home.statusVerified :
      isWorkPending(status) ? t.home.statusUnderReview :
        isWorkRejected(status) ? t.home.statusActionRequired : t.home.statusNotSubmitted;
  const workStatusColor =
    isWorkVerified(status) ? colors.success :
      isWorkRejected(status) ? colors.destructive :
        isWorkPending(status) ? colors.warning : colors.mutedForeground;
  
  const modeHint = !working
    ? t.hiringHint
    : isWorkVerified(status)
      ? t.home.takingJobs(approvedTrades)
      : isWorkPending(status)
        ? t.home.documentsUnderReview
        : isWorkRejected(status)
          ? t.home.updateDocumentsToContinue
          : t.home.documentsNeeded;

  const surfaceBg = isDark ? '#1c1c1e' : '#f1f5f9';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {photoSource.dialog}
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: topInset + 20, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
      >
      <View style={styles.heroWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={effectivePhotoUri ? t.home.changePhotoA11y : t.home.addPhotoA11y}
          accessibilityState={{ busy: isSavingPhoto }}
          testID="profile-photo-button"
          onPress={isSavingPhoto ? undefined : () => photoSource.choose(t.home.changePhoto, (source) => void changePhoto(source))}
          hitSlop={6}
          style={({ pressed }) => [styles.avatarButton, { opacity: pressed ? 0.85 : 1 }]}
        >
          <View style={[styles.avatar, { backgroundColor: colors.secondary, borderWidth: 2.5, borderColor: colors.primary }]}>
            {effectivePhotoUri && !imageError ? (
              <Image
                testID="profile-photo"
                source={{ uri: effectivePhotoUri }}
                style={styles.avatarImage}
                contentFit="cover"
                onError={() => setImageError(true)}
              />
            ) : (
              <Text style={[styles.avatarInitialText, { color: colors.primary }]}>
                {initialsOf(account.name)}
              </Text>
            )}
            {isSavingPhoto ? (
              <View style={[styles.avatarBusy, { backgroundColor: colors.background }]}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : null}
          </View>
          <View
            style={[
              styles.cameraBadge,
              {
                backgroundColor: colors.primary,
                borderColor: colors.background,
              },
            ]}
          >
            <Ionicons name="camera" size={13} color="#ffffff" />
          </View>
        </Pressable>
        <Text testID="profile-name" numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>
          {account.name}
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={phoneVerified ? t.home.phoneVerifiedA11y : t.home.verifyPhoneA11y}
          testID="profile-phone-row"
          onPress={() => router.push('/verify-number' as Href)}
          hitSlop={4}
          style={({ pressed }) => [styles.metaRow, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons
            name={phoneVerified ? 'checkmark-circle' : 'call-outline'}
            size={15}
            color={colors.primary}
          />
          <Text testID="profile-phone" style={[styles.contact, { color: colors.mutedForeground }]}>
            {formatPhone(account.phone)}
          </Text>
          {phoneVerified === false ? (
            <View
              testID="profile-verify-phone"
              style={[styles.verifyChip, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.verifyChipText, { color: colors.primaryForeground }]}>{t.verify}</Text>
            </View>
          ) : null}
        </Pressable>

        {account.email ? (
          <View style={styles.locationRow}>
            <Ionicons name="mail-outline" size={14} color={colors.primary} />
            <Text testID="profile-email" numberOfLines={1} style={[styles.contact, { color: colors.mutedForeground }]}>
              {account.email}
            </Text>
          </View>
        ) : null}

        <View style={styles.locationRow}>
          <Ionicons name="location-sharp" size={14} color={colors.primary} />
          <Text numberOfLines={1} style={[styles.contact, { color: colors.mutedForeground }]}>
            {account.location}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.updateProfile}
          testID="profile-edit-button"
          onPress={() => router.push('/edit-profile')}
          hitSlop={6}
          style={({ pressed }) => [
            styles.editPill,
            { backgroundColor: surfaceBg, opacity: pressed ? 0.76 : 1 },
          ]}
        >
          <Feather name="edit-2" size={13} color={colors.primary} />
          <Text style={[styles.editText, { color: colors.foreground }]}>{t.editProfile}</Text>
        </Pressable>
      </View>
      {photoError ? (
        <View style={styles.photoErrorRow} accessibilityLiveRegion="polite">
          <Feather name="alert-circle" size={15} color={colors.destructive} />
          <Text testID="profile-photo-error" style={[styles.photoError, { color: colors.destructive }]}>{photoError}</Text>
        </View>
      ) : null}

      {profile ? (
        <View style={[styles.technicianProfileCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.technicianProfileHeader}>
            <View style={styles.technicianProfileCopy}>
              <Text style={[styles.technicianProfileTitle, { color: colors.foreground }]}>{t.home.technicianProfile}</Text>
              <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]}>{workStatusLabel}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.home.editTechnicianProfileA11y}
              onPress={() => router.push('/profile-edit')}
              style={[styles.technicianEditButton, { borderColor: colors.primary }]}
              testID="edit-technician-profile"
            >
              <Feather name="edit-2" size={13} color={colors.primary} />
              <Text style={[styles.editText, { color: colors.primary }]}>{t.home.editDetails}</Text>
            </Pressable>
          </View>
          {missingApprovalItems.length ? (
            <View style={[styles.approvalNeeds, { backgroundColor: colors.warningMuted }]}>
              <Text style={[styles.approvalNeedsTitle, { color: colors.foreground }]}>
                {t.home.stillNeededForApproval}
              </Text>
              {missingApprovalItems.map((item) => (
                <Text key={item.key} style={[styles.tradeMeta, { color: colors.foreground }]}>
                  • {item.label} — {item.detail}
                </Text>
              ))}
            </View>
          ) : verificationChecklist?.complete ? (
            <Text style={[styles.tradeMeta, { color: colors.success }]}>
              {t.home.approvalDocsComplete}
            </Text>
          ) : null}
          {applicationError ? (
            <Text style={[styles.tradeMeta, { color: colors.destructive }]}>{applicationError}</Text>
          ) : null}
          <DocumentReviewList documents={profile.documents ?? []} />
        </View>
      ) : null}

      <View
        style={[
          styles.modeCard,
          {
            backgroundColor: working ? (isDark ? '#181108' : '#fff7ed') : surfaceBg,
            borderColor: working ? colors.primary + '55' : 'transparent',
          },
        ]}
      >
        <View style={styles.modeTop}>
          <View style={[styles.modeIcon, { backgroundColor: working ? colors.primary : colors.card }]}>
            <Feather name={working ? 'tool' : 'search'} size={18} color={working ? colors.primaryForeground : colors.primary} />
          </View>
          <View style={styles.modeCopy}>
            <Text style={[styles.modeTitle, { color: colors.foreground }]}>{working ? t.workingMode : t.hiringMode}</Text>
            <Text style={[styles.modeHintText, { color: colors.mutedForeground }]}>{modeHint}</Text>
          </View>
          <View style={[styles.modeBadge, { backgroundColor: colors.primary + '1F' }]}>
            <View style={[styles.modeDot, { backgroundColor: colors.primary }]} />
            <Text style={[styles.modeBadgeText, { color: colors.primary }]}>{t.activeBadge}</Text>
          </View>
        </View>
      </View>

      {/* The numbers answer to the switch: jobs you asked for, or jobs you took. */}
      {working ? (
        <View style={styles.statRow}>
          <Stat value={String(mine.length + done.length)} label={mine.length + done.length === 1 ? t.jobTakenSingular : t.jobsTakenPlural} />
          {/* The currency sits in the label so the figure stays on one line in the small tile. */}
          <Stat value={formatCompactAmount(earnings)} label={t.earnedRwf} />
          <Stat value={profile ? t.home.yearsShort(profile.yearsExperience) : '—'} label={t.experience} />
        </View>
      ) : (
        <View style={styles.statRow}>
          <Stat value={String(active)} label={active === 1 ? t.activeJobSingular : t.activeJobsPlural} />
          <Stat value={String(completed)} label={t.completed} />
          <Stat value={String(jobs.length)} label={t.totalRequests} />
        </View>
      )}

      {profile ? (
        <>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t.home.yourTrades}</Text>
          {profile?.serviceExperiences && profile.serviceExperiences.length > 0 ? (
            profile.serviceExperiences.map((exp, index) => {
              // Each service carries its own review status from the API.
              const expStatus = exp.status ?? (isWorkRejected(status) ? 'REJECTED' : 'PENDING');
              const isApproved = expStatus === 'APPROVED';
              const isRejected = isServiceRejected(expStatus);
              const name = exp.trade || exp.customName;
              // After approval a service is managed on its own; before, it goes with the application.
              const manage = isWorkVerified(status) && exp.id && !isApproved;
              const busy = serviceBusy === exp.id;

              const tagBg = isApproved ? colors.successMuted : isRejected ? colors.destructiveMuted : colors.warningMuted;
              const tagColor = isApproved ? colors.success : isRejected ? colors.destructive : colors.warning;
              const iconName = isApproved ? 'check-circle' : isRejected ? 'alert-circle' : 'clock';
              const statusLabel = isApproved ? t.home.approved : isRejected ? t.home.notApproved : t.home.statusUnderReview;

              return (
                <View key={`${exp.trade}-${index}`} style={[styles.tradeCard, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 10 }]}>
                  <View style={styles.tradeTop}>
                    <Text style={[styles.tradeName, { color: colors.foreground }]}>{exp.trade || exp.customName}</Text>
                    <View style={[styles.statusTag, { backgroundColor: tagBg }]}>
                      <Feather name={iconName} size={12} color={tagColor} />
                      <Text style={[styles.statusText, { color: colors.foreground }]}>{statusLabel}</Text>
                    </View>
                  </View>
                  <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]}>
                    {t.home.yearsExperience(exp.yearsOfExperience)}
                  </Text>
                  {exp.reviewNote ? (
                    <Text style={[styles.tradeMeta, { color: colors.destructive, marginTop: 4 }]}>
                      {t.home.reviewReason(exp.reviewNote)}
                    </Text>
                  ) : null}
                  {manage && !isRejected ? (
                    <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]}>
                      {t.home.noJobsUntilApproved(name)}
                    </Text>
                  ) : null}
                  {manage ? (
                    <View style={styles.serviceActions}>
                      {isRejected ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy}
                          onPress={() => router.push({ pathname: '/add-service', params: { serviceId: exp.id! } })}
                          style={[styles.serviceAction, { backgroundColor: colors.primary }]}
                          testID={`service-resubmit-${index}`}
                        >
                          <Feather name="refresh-cw" size={13} color={colors.primaryForeground} />
                          <Text style={[styles.serviceActionText, { color: colors.primaryForeground }]}>
                            {t.home.sendAgain}
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => setWithdrawing({ id: exp.id!, name })}
                        style={[styles.serviceAction, { borderWidth: 1, borderColor: colors.border }]}
                        testID={`service-withdraw-${index}`}
                      >
                        <Feather name="x" size={13} color={colors.foreground} />
                        <Text style={[styles.serviceActionText, { color: colors.foreground }]}>{t.home.withdraw}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })
          ) : (
            <View style={[styles.tradeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.tradeTop}>
                <Text style={[styles.tradeName, { color: colors.foreground }]}>{t.home.notChosenYet}</Text>
                <View style={[styles.statusTag, { backgroundColor: status === 'verified' ? colors.successMuted : status === 'rejected' ? colors.destructiveMuted : colors.warningMuted }]}>
                  <Feather
                    name={status === 'verified' ? 'check-circle' : status === 'rejected' ? 'alert-circle' : 'clock'}
                    size={12}
                    color={workStatusColor}
                  />
                  <Text style={[styles.statusText, { color: colors.foreground }]}>
                    {workStatusLabel}
                  </Text>
                </View>
              </View>
              <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]}>
                {t.home.submitIdToStart}
              </Text>
            </View>
          )}

          {serviceError ? (
            <Text style={[styles.tradeMeta, { color: colors.destructive, marginBottom: 8 }]}>{serviceError}</Text>
          ) : null}
          {isWorkVerified(status) && (profile?.serviceExperiences?.length ?? 0) < 10 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/add-service')}
              style={({ pressed }) => [
                styles.addService,
                { borderColor: colors.primary, backgroundColor: colors.primary + '10', opacity: pressed ? 0.8 : 1 },
              ]}
              testID="profile-add-service"
            >
              <Feather name="plus-circle" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.addServiceTitle, { color: colors.primary }]}>{t.home.addService}</Text>
                <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]}>
                  {t.home.addServiceHint}
                </Text>
              </View>
              <Feather name="chevron-right" size={18} color={colors.primary} />
            </Pressable>
          ) : null}

          {company ? (
            <>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t.home.yourCompany}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${company.name}, ${COMPANY_STATUS[company.verificationStatus].label}`}
                onPress={() => router.push('/company' as Href)}
                testID="profile-company-card"
                style={({ pressed }) => [
                  styles.tradeCard,
                  { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <View style={styles.tradeTop}>
                  <Text style={[styles.tradeName, { color: colors.foreground }]} numberOfLines={1}>{company.name}</Text>
                  <View
                    style={[
                      styles.statusTag,
                      { backgroundColor: colors[`${COMPANY_STATUS[company.verificationStatus].tone}Muted` as 'successMuted'] },
                    ]}
                  >
                    <Feather
                      name={COMPANY_STATUS[company.verificationStatus].icon}
                      size={12}
                      color={colors[COMPANY_STATUS[company.verificationStatus].tone]}
                    />
                    <Text style={[styles.statusText, { color: colors.foreground }]}>
                      {COMPANY_STATUS[company.verificationStatus].label}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {company.location} · {company.email}
                </Text>
              </Pressable>
            </>
          ) : null}
        </>
      ) : null}

      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t.appearanceSection}</Text>
      <View style={[styles.linkCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isDark ? t.home.switchToLightA11y : t.home.switchToDarkA11y}
          testID="profile-theme-toggle"
          onPress={() => void toggleTheme()}
          style={({ pressed }) => [styles.linkRow, { opacity: pressed ? 0.65 : 1 }]}
        >
          <Ionicons name={isDark ? 'moon' : 'sunny'} size={20} color={colors.primary} />
          <Text style={[styles.linkText, { color: colors.foreground }]}>
            {isDark ? t.darkMode : t.lightMode}
          </Text>
          <View style={{ backgroundColor: colors.secondary, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.secondaryForeground }}>
              {isDark ? t.darkShort : t.lightShort}
            </Text>
          </View>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t.accountSection}</Text>
      <View style={[styles.linkCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {links.map((link, index) => {
          const available = !!link.href;
          const localizedLabel = link.text(t);
          const row = (
            <>
              <Ionicons name={link.icon} size={20} color={available ? colors.primary : colors.mutedForeground} />
              <Text style={[styles.linkText, { color: available ? colors.foreground : colors.mutedForeground }]}>{localizedLabel}</Text>
              {available ? (
                <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
              ) : (
                <View style={[styles.soonTag, { backgroundColor: colors.muted }]}>
                  <Text style={[styles.soonText, { color: colors.mutedForeground }]}>{t.soon}</Text>
                </View>
              )}
            </>
          );
          const border = index < links.length - 1 ? { borderBottomColor: colors.border, borderBottomWidth: 1 } : null;

          // Rows without a destination stay visibly inert rather than silently doing nothing.
          if (!available) {
            return (
              <View key={link.label} testID={`profile-${link.label}`} accessibilityState={{ disabled: true }} style={[styles.linkRow, border]}>
                {row}
              </View>
            );
          }
          return (
            <Pressable
              key={link.label}
              accessibilityRole="button"
              accessibilityLabel={localizedLabel}
              testID={`profile-${link.label}`}
              onPress={() => router.push(link.href!)}
              style={({ pressed }) => [styles.linkRow, border, { opacity: pressed ? 0.65 : 1 }]}
            >
              {row}
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t.sessionSection}</Text>
      <View style={[styles.linkCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.logOut}
          testID="profile-logout-button"
          onPress={() => {
            setActionError('');
            setPendingAction('signOut');
          }}
          style={({ pressed }) => [styles.linkRow, { borderBottomColor: colors.border, borderBottomWidth: 1, opacity: pressed ? 0.65 : 1 }]}
        >
          <Feather name="log-out" size={19} color={colors.foreground} />
          <Text style={[styles.linkText, { color: colors.foreground }]}>{t.logOut}</Text>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.deleteAccount}
          testID="profile-delete-button"
          onPress={() => {
            setActionError('');
            setPendingAction('delete');
          }}
          style={({ pressed }) => [styles.linkRow, { opacity: pressed ? 0.65 : 1 }]}
        >
          <Feather name="trash-2" size={19} color={colors.destructive} />
          <Text style={[styles.linkText, { color: colors.destructive }]}>{t.deleteAccount}</Text>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
      </View>
      <Text style={[styles.sectionNote, { color: colors.mutedForeground }]}>
        {t.sessionNote}
      </Text>

      <Text style={[styles.legal, { color: colors.mutedForeground }]}>{t.legalFooter}</Text>

      <ConfirmDialog
        visible={Boolean(withdrawing)}
        title={t.home.withdrawTitle(withdrawing?.name ?? t.home.thisService)}
        message={t.home.withdrawMessage}
        confirmLabel={t.home.withdraw}
        busy={Boolean(withdrawing && serviceBusy === withdrawing.id)}
        onConfirm={() => {
          if (!withdrawing) return;
          const { id } = withdrawing;
          void runServiceAction(id, () => withdrawMyService(id)).finally(() => setWithdrawing(null));
        }}
        onCancel={() => setWithdrawing(null)}
      />
      <ConfirmDialog
        visible={pendingAction === 'signOut'}
        title={t.home.logOutTitle}
        message={actionError || t.home.logOutMessage(formatPhone(account.phone))}
        confirmLabel={t.logOut}
        busy={isBusy}
        onConfirm={confirm}
        onCancel={() => setPendingAction(null)}
      />
      <ConfirmDialog
        visible={pendingAction === 'delete'}
        title={t.home.deleteTitle}
        message={actionError || t.home.deleteMessage}
        confirmLabel={t.deleteAccount}
        destructive
        busy={isBusy}
        onConfirm={confirm}
        onCancel={() => setPendingAction(null)}
      />
      </ScrollView>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  const colors = useColors();
  const { isDark, toggleTheme } = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.statValue, { color: colors.foreground }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

function ProfileDetail({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.foreground }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  heroWrap: { alignItems: 'center', paddingTop: 4, paddingBottom: 4 },
  avatarButton: { width: 88, height: 88 },
  avatar: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: 88, height: 88 },
  avatarInitialText: { fontFamily: 'Inter_700Bold', fontSize: 28 },
  avatarBusy: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', opacity: 0.85 },
  cameraBadge: { position: 'absolute', right: -1, bottom: -1, width: 28, height: 28, borderRadius: 14, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: 'Inter_700Bold', fontSize: 24, letterSpacing: -0.4, marginTop: 14, textAlign: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 },
  locationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 4 },
  contact: { fontFamily: 'Inter_400Regular', fontSize: 13.5 },
  verifyChip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 2 },
  verifyChipText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  editPill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingHorizontal: 16, height: 36, marginTop: 14 },
  editText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  photoErrorRow: { flexDirection: 'row', gap: 7, alignItems: 'flex-start', marginTop: 10 },
  photoError: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18 },
  technicianProfileCard: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 12, marginTop: 14 },
  technicianProfileHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  technicianProfileCopy: { flex: 1, gap: 3 },
  technicianProfileTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  technicianEditButton: { minHeight: 34, borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  approvalNeeds: { borderRadius: 12, padding: 11, gap: 4 },
  approvalNeedsTitle: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6 },
  detailLabel: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  detailValue: { fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'right', flexShrink: 1 },
  modeCard: { borderRadius: 18, borderWidth: 1, padding: 15, marginTop: 20 },
  modeTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modeIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  modeCopy: { flex: 1, gap: 2 },
  modeTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: -0.2 },
  modeBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  modeDot: { width: 6, height: 6, borderRadius: 3 },
  modeBadgeText: { fontFamily: 'Inter_600SemiBold', fontSize: 11.5 },
  modeHintText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18 },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  stat: { flex: 1, borderRadius: 14, borderWidth: 1, padding: 13, alignItems: 'center' },
  statValue: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  statLabel: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 3, textAlign: 'center' },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.25, marginTop: 24, marginBottom: 11 },
  tradeCard: { borderRadius: 16, borderWidth: 1, padding: 15, gap: 6 },
  tradeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tradeName: { fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: -0.3, flex: 1 },
  statusTag: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 5 },
  statusText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  tradeMeta: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18 },
  serviceActions: { flexDirection: 'row', gap: 8, marginTop: 6 },
  serviceAction: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7 },
  serviceActionText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  addService: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderStyle: 'dashed', borderRadius: 16, padding: 14 },
  addServiceTitle: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  linkCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 15 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 54 },
  linkText: { fontFamily: 'Inter_500Medium', fontSize: 14, flex: 1 },
  soonTag: { borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
  soonText: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 0.4 },
  sectionNote: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, marginTop: 10 },
  legal: { fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center', marginTop: 22 },
});