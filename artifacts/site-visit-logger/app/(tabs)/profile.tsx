import { Feather, Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import { CameraType } from 'expo-image-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, type Href } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AppHeader } from '@/components/ui/AppHeader';
import { ModeSlider } from '@/components/ui/ModeSlider';
import { formatPhone, initialsOf } from '@/constants/auth';
import { isClosed } from '@/constants/jobs';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/context/AuthContext';
import { useFundi } from '@/context/FundiContext';
import { useWork } from '@/context/WorkContext';
import {
  MAX_TECHNICIAN_DOCUMENT_BYTES,
  technicianUploadFile,
} from '@/services/technician-document-file';

type Link = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  /** Omitted for the areas that arrive with the accounts release. */
  href?: Href;
};

const LINKS: Link[] = [
  { icon: 'person-outline', label: 'Edit profile', href: '/profile-edit' },
  { icon: 'briefcase-outline', label: 'My services', href: '/activity' },
  { icon: 'card-outline', label: 'Payments', href: '/payments' },
  { icon: 'notifications-outline', label: 'Notifications', href: '/notifications' },
  { icon: 'location-outline', label: 'Saved locations' },
  { icon: 'help-circle-outline', label: 'Help & support' },
  { icon: 'settings-outline', label: 'Settings' },
];

/** Which irreversible action is waiting on a confirmation. */
type PendingAction = 'signOut' | 'delete';

/** Spec 21 — the customer account hub. */
export default function ProfileScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { jobs } = useFundi();
  const {
    mode,
    setMode,
    status,
    profile,
    technicianProfile,
    documents,
    uploadNationalIdDocument,
    replaceDeniedDocument,
    mine,
    done,
  } = useWork();
  const { account, signOut, deleteAccount } = useAuth();
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [updatingDocumentId, setUpdatingDocumentId] = useState<string | null>(null);

  const completed = jobs.filter((job) => job.status === 'COMPLETED').length;
  const active = jobs.filter((job) => !isClosed(job.status)).length;

  // The tabs only exist behind the sign-in guard; this covers the frame in
  // which the session has gone but the screen has not been torn down yet.
  if (!account) return null;

  const confirm = async () => {
    if (!pendingAction) return;
    setIsBusy(true);
    setActionError('');
    try {
      if (pendingAction === 'delete') await deleteAccount();
      else await signOut();
      setPendingAction(null);
    } catch (problem) {
      setActionError(
        problem instanceof Error ? problem.message : 'The request could not be completed. Try again.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const submitReplacement = async (
    documentId: string,
    file: ReturnType<typeof technicianUploadFile>,
  ) => {
    setUpdatingDocumentId(documentId);
    try {
      await replaceDeniedDocument(documentId, file);
      Alert.alert('Document resubmitted', 'Your replacement has been sent for review.');
    } catch (problem) {
      Alert.alert(
        'Could not replace document',
        problem instanceof Error ? problem.message : 'Try again.',
      );
    } finally {
      setUpdatingDocumentId(null);
    }
  };

  const submitNationalId = async (file: ReturnType<typeof technicianUploadFile>) => {
    setUpdatingDocumentId('national-id');
    try {
      await uploadNationalIdDocument(file);
      Alert.alert('National ID submitted', 'Your document has been sent for review.');
    } catch (problem) {
      Alert.alert(
        'Could not upload National ID',
        problem instanceof Error ? problem.message : 'Try again.',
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
        'Could not upload National ID',
        problem instanceof Error ? problem.message : 'Try again.',
      );
    }
  };

  const takeNationalIdPhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access needed', 'Allow camera access to photograph your National ID.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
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
        'Could not upload National ID',
        problem instanceof Error ? problem.message : 'Try again.',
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
        throw new Error('The selected document must be 5 MB or smaller.');
      }
      const file = technicianUploadFile(asset, 'replacement-document.jpg');
      await submitReplacement(documentId, file);
    } catch (problem) {
      Alert.alert(
        'Could not replace document',
        problem instanceof Error ? problem.message : 'Try again.',
      );
    }
  };

  const takeReplacementPhoto = async (documentId: string) => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access needed', 'Allow camera access to photograph a replacement.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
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
        'Could not replace document',
        problem instanceof Error ? problem.message : 'Try again.',
      );
    }
  };

  const working = mode === 'working';
  const modeHint = !working
    ? 'Find and hire a technician'
    : status === 'verified'
      ? `Taking jobs${profile ? ` · ${profile.trade}` : ''}`
      : status === 'pending'
        ? 'Documents under review'
        : 'Documents needed before you can go online';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        // The tab bar floats over the content, so the last rows need room to clear it.
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: Platform.OS === 'web' ? 108 : insets.bottom + 92 }}
        showsVerticalScrollIndicator={false}
      >
      <Text style={[styles.eyebrow, { color: colors.primary }]}>YOUR FUNDI ACCOUNT</Text>
      <Text style={[styles.title, { color: colors.foreground }]}>Profile</Text>

      <View style={[styles.profileCard, { backgroundColor: colors.primary }]}>
        <View style={[styles.avatar, { backgroundColor: colors.primaryForeground }]}>
          {working && technicianProfile?.profilePictureUrl ? (
            <Image
              source={{ uri: technicianProfile.profilePictureUrl }}
              style={styles.avatarImage}
              contentFit="cover"
            />
          ) : (
            <Text style={[styles.avatarText, { color: colors.primary }]}>{initialsOf(account.name)}</Text>
          )}
        </View>
        <View style={styles.profileCopy}>
          <Text testID="profile-name" style={[styles.name, { color: colors.primaryForeground }]}>{account.name}</Text>
          <View style={styles.verifiedRow}>
            <Ionicons name="checkmark-circle" size={13} color={colors.primaryForeground} />
            <Text testID="profile-phone" style={[styles.contact, { color: colors.secondary }]}>{account.phone ? formatPhone(account.phone) : 'Add a phone number when you book or apply'}</Text>
          </View>
          <Text style={[styles.contact, { color: colors.secondary }]}>{account.location}</Text>
        </View>
      </View>

      {/* The role reads as a card here — what you are now, then the slider that
          moves you — so the same drag as the home screen sits under a label
          that spells out where it leaves you. */}
      <View style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.modeTop}>
          <View style={[styles.modeIcon, { backgroundColor: working ? colors.primary : colors.muted }]}>
            <Feather name={working ? 'tool' : 'search'} size={17} color={working ? colors.primaryForeground : colors.mutedForeground} />
          </View>
          <View style={styles.modeCopy}>
            <Text style={[styles.modeTitle, { color: colors.foreground }]}>{working ? 'Working' : 'Hiring'}</Text>
            <Text style={[styles.modeHintText, { color: colors.mutedForeground }]}>{modeHint}</Text>
          </View>
        </View>
        <ModeSlider testID="profile-mode-slider" />
      </View>

      {/* The numbers answer to the switch: jobs you asked for, or jobs you took. */}
      {working ? (
        <View style={styles.statRow}>
          <Stat value={String(mine.length + done.length)} label={mine.length + done.length === 1 ? 'Job taken' : 'Jobs taken'} />
          <Stat value={String(done.length)} label="Completed" />
          <Stat value={profile ? `${profile.yearsExperience}y` : '—'} label="Experience" />
        </View>
      ) : (
        <View style={styles.statRow}>
          <Stat value={String(active)} label={active === 1 ? 'Active job' : 'Active jobs'} />
          <Stat value={String(completed)} label="Completed" />
          <Stat value={String(jobs.length)} label="Total requests" />
        </View>
      )}

      {working ? (
        <>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Your trade</Text>
          <View style={[styles.tradeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.tradeTop}>
              <Text style={[styles.tradeName, { color: colors.foreground }]}>{profile?.trade ?? 'Not chosen yet'}</Text>
              <View style={[styles.statusTag, { backgroundColor: status === 'verified' ? colors.successMuted : colors.warningMuted }]}>
                <Feather
                  name={status === 'verified' ? 'check-circle' : 'clock'}
                  size={12}
                  color={status === 'verified' ? colors.success : colors.warning}
                />
                <Text style={[styles.statusText, { color: colors.foreground }]}>
                  {status === 'verified' ? 'Verified' : status === 'pending' ? 'Under review' : 'Not submitted'}
                </Text>
              </View>
            </View>
            <Text style={[styles.tradeMeta, { color: colors.mutedForeground }]}>
              {profile
                ? `${profile.certificateCount} ${profile.certificateCount === 1 ? 'certificate' : 'certificates'} on file`
                : 'Submit your ID and a certificate to start taking jobs.'}
            </Text>
          </View>
          {technicianProfile ? (
            <>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Technician details</Text>
                <View style={[styles.detailsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <ProfileDetail label="Phone" value={technicianProfile.user.phoneNumber ?? account.phone ?? 'Not added'} />
                  <ProfileDetail label="Email" value={technicianProfile.user.email ?? account.email ?? 'Not added'} />
                  <ProfileDetail
                    label="Gender"
                    value={technicianProfile.gender.replace(/_/gu, ' ').toLowerCase()}
                  />
                  <ProfileDetail label="Base address" value={technicianProfile.location.address || 'Not added'} />
                  <ProfileDetail
                    label="Public location"
                    value={technicianProfile.location.publicLocationLabel || 'Not added'}
                  />
                  <ProfileDetail
                    label="Payout"
                    value={
                      technicianProfile.paymentMethod
                        ? `${technicianProfile.paymentMethod.replace(/_/gu, ' ')}${technicianProfile.paymentNumber ? ` · ${technicianProfile.paymentNumber}` : ''}`
                        : 'Not added'
                    }
                  />
                </View>

                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Services</Text>
                <View style={[styles.detailsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  {technicianProfile.serviceExperiences.length ? (
                    technicianProfile.serviceExperiences.map((service) => (
                      <View key={service.id} style={styles.serviceRow}>
                        <View style={styles.serviceCopy}>
                          <Text style={[styles.detailValue, { color: colors.foreground }]}>
                            {service.category?.name ?? service.customName ?? 'Service'}
                          </Text>
                          <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>
                            {service.yearsOfExperience} years experience
                            {service.status ? ` · ${service.status.toLowerCase()}` : ''}
                          </Text>
                          {service.reviewNote ? (
                            <Text style={[styles.detailLabel, { color: colors.destructive }]}>
                              Review note: {service.reviewNote}
                            </Text>
                          ) : null}
                        </View>
                        <Feather
                          name={service.status === 'APPROVED' ? 'check-circle' : service.status === 'REJECTED' ? 'x-circle' : 'clock'}
                          size={17}
                          color={service.status === 'APPROVED' ? colors.success : service.status === 'REJECTED' ? colors.destructive : colors.warning}
                        />
                      </View>
                    ))
                  ) : (
                    <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>No services added yet.</Text>
                  )}
                </View>

                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Verification documents</Text>
                <View style={[styles.detailsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  {documents.length ? (
                    documents.map((document) => (
                      <View key={document.id} style={styles.serviceRow}>
                        <View style={styles.serviceCopy}>
                          <Text style={[styles.detailValue, { color: colors.foreground }]}>{document.title}</Text>
                          <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>
                            {document.type.replace(/_/gu, ' ')} · {document.status.toLowerCase()}
                          </Text>
                          {document.reviewNote ? (
                            <Text style={[styles.detailLabel, { color: colors.destructive }]}>
                              Review note: {document.reviewNote}
                            </Text>
                          ) : null}
                          {document.status === 'DENIED' ? (
                            <View style={styles.replaceActions}>
                              {updatingDocumentId === document.id ? (
                                <ActivityIndicator size="small" color={colors.primary} />
                              ) : (
                                <>
                                  <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Upload replacement for ${document.title}`}
                                    testID={`replace-document-${document.id}`}
                                    disabled={updatingDocumentId !== null}
                                    onPress={() => void uploadReplacement(document.id)}
                                    style={({ pressed }) => [
                                      styles.replaceDocument,
                                      { opacity: pressed || updatingDocumentId !== null ? 0.7 : 1 },
                                    ]}
                                  >
                                    <Feather name="upload-cloud" size={14} color={colors.primary} />
                                    <Text style={[styles.replaceDocumentText, { color: colors.primary }]}>
                                      Upload file
                                    </Text>
                                  </Pressable>
                                  <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Photograph replacement for ${document.title}`}
                                    testID={`photograph-replacement-${document.id}`}
                                    disabled={updatingDocumentId !== null}
                                    onPress={() => void takeReplacementPhoto(document.id)}
                                    style={({ pressed }) => [
                                      styles.replaceDocument,
                                      { opacity: pressed || updatingDocumentId !== null ? 0.7 : 1 },
                                    ]}
                                  >
                                    <Feather name="camera" size={14} color={colors.primary} />
                                    <Text style={[styles.replaceDocumentText, { color: colors.primary }]}>
                                      Take photo
                                    </Text>
                                  </Pressable>
                                </>
                              )}
                            </View>
                          ) : null}
                        </View>
                        <Feather
                          name={document.status === 'ACCEPTED' ? 'check-circle' : document.status === 'DENIED' ? 'x-circle' : 'clock'}
                          size={17}
                          color={document.status === 'ACCEPTED' ? colors.success : document.status === 'DENIED' ? colors.destructive : colors.warning}
                        />
                      </View>
                    ))
                  ) : (
                    <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>No documents submitted yet.</Text>
                  )}
                  {!documents.some((document) => document.type === 'NATIONAL_ID') ? (
                    <View style={[styles.serviceRow, { borderBottomWidth: 0 }]}>
                      <View style={styles.serviceCopy}>
                        <Text style={[styles.detailValue, { color: colors.foreground }]}>
                          National ID required
                        </Text>
                        <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>
                          Submit a clear photo or a JPEG, PNG, WebP, or PDF file (maximum 5 MB).
                        </Text>
                        {updatingDocumentId === 'national-id' ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <View style={styles.replaceActions}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Upload National ID from device"
                              testID="upload-national-id"
                              disabled={updatingDocumentId !== null}
                              onPress={() => void uploadNationalId()}
                              style={({ pressed }) => [
                                styles.replaceDocument,
                                { opacity: pressed || updatingDocumentId !== null ? 0.7 : 1 },
                              ]}
                            >
                              <Feather name="upload-cloud" size={14} color={colors.primary} />
                              <Text style={[styles.replaceDocumentText, { color: colors.primary }]}>
                                Upload file
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Photograph National ID"
                              testID="photograph-national-id"
                              disabled={updatingDocumentId !== null}
                              onPress={() => void takeNationalIdPhoto()}
                              style={({ pressed }) => [
                                styles.replaceDocument,
                                { opacity: pressed || updatingDocumentId !== null ? 0.7 : 1 },
                              ]}
                            >
                              <Feather name="camera" size={14} color={colors.primary} />
                              <Text style={[styles.replaceDocumentText, { color: colors.primary }]}>
                                Take photo
                              </Text>
                            </Pressable>
                          </View>
                        )}
                      </View>
                      <Feather name="alert-circle" size={17} color={colors.warning} />
                    </View>
                  ) : null}
                </View>
            </>
          ) : null}
        </>
      ) : null}

      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Account</Text>
      <View style={[styles.linkCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {LINKS.map((link, index) => {
          const available = !!link.href;
          const row = (
            <>
              <Ionicons name={link.icon} size={20} color={available ? colors.primary : colors.mutedForeground} />
              <Text style={[styles.linkText, { color: available ? colors.foreground : colors.mutedForeground }]}>{link.label}</Text>
              {available ? (
                <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
              ) : (
                <View style={[styles.soonTag, { backgroundColor: colors.muted }]}>
                  <Text style={[styles.soonText, { color: colors.mutedForeground }]}>Soon</Text>
                </View>
              )}
            </>
          );
          const border = index < LINKS.length - 1 ? { borderBottomColor: colors.border, borderBottomWidth: 1 } : null;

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
              accessibilityLabel={link.label}
              testID={`profile-${link.label}`}
              onPress={() => router.push(link.href!)}
              style={({ pressed }) => [styles.linkRow, border, { opacity: pressed ? 0.65 : 1 }]}
            >
              {row}
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Session</Text>
      <View style={[styles.linkCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log out"
          testID="profile-logout-button"
          onPress={() => {
            setActionError('');
            setPendingAction('signOut');
          }}
          style={({ pressed }) => [styles.linkRow, { borderBottomColor: colors.border, borderBottomWidth: 1, opacity: pressed ? 0.65 : 1 }]}
        >
          <Feather name="log-out" size={19} color={colors.foreground} />
          <Text style={[styles.linkText, { color: colors.foreground }]}>Log out</Text>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete account"
          testID="profile-delete-button"
          onPress={() => {
            setActionError('');
            setPendingAction('delete');
          }}
          style={({ pressed }) => [styles.linkRow, { opacity: pressed ? 0.65 : 1 }]}
        >
          <Feather name="trash-2" size={19} color={colors.destructive} />
          <Text style={[styles.linkText, { color: colors.destructive }]}>Delete account</Text>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
      </View>
      <Text style={[styles.sectionNote, { color: colors.mutedForeground }]}>
        Logging out keeps this account and its jobs on the device — log back in with {account.phone ? formatPhone(account.phone) : 'your Google account'}. Deleting removes both.
      </Text>

      <Text style={[styles.legal, { color: colors.mutedForeground }]}>Fundi · Terms & Privacy</Text>

      <ConfirmDialog
        visible={pendingAction === 'signOut'}
        title="Log out?"
        message={actionError || (account.phone
          ? 'You will need the code sent to your phone number to log back in. Your account and jobs stay on this device.'
          : 'You can log back in with your Google account. Your account and jobs stay on this device.')}
        confirmLabel="Log out"
        busy={isBusy}
        onConfirm={confirm}
        onCancel={() => setPendingAction(null)}
      />
      <ConfirmDialog
        visible={pendingAction === 'delete'}
        title="Delete your account?"
        message={actionError || 'This permanently deletes your Fundi account and local requests, invoices and ratings. It cannot be undone.'}
        confirmLabel="Delete account"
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
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.5, marginBottom: 7 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 29, letterSpacing: -0.8 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 18, padding: 18, marginTop: 20 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: '100%', height: '100%', borderRadius: 28 },
  avatarText: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  profileCopy: { flex: 1 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 19 },
  verifiedRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  contact: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 3 },
  modeCard: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 13, marginTop: 14 },
  modeTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modeIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  modeCopy: { flex: 1, gap: 3 },
  modeTitle: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  modeHintText: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  stat: { flex: 1, borderRadius: 14, borderWidth: 1, padding: 13, alignItems: 'center' },
  statValue: { fontFamily: 'Inter_700Bold', fontSize: 21 },
  statLabel: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 3, textAlign: 'center' },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.25, marginTop: 24, marginBottom: 11 },
  tradeCard: { borderRadius: 16, borderWidth: 1, padding: 15, gap: 6 },
  tradeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tradeName: { fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: -0.3, flex: 1 },
  statusTag: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 5 },
  statusText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  tradeMeta: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  detailsCard: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 5 },
  detailRow: { paddingVertical: 10 },
  detailLabel: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16 },
  detailValue: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19, textTransform: 'capitalize' },
  serviceRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  serviceCopy: { flex: 1, gap: 2 },
  replaceActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 7 },
  replaceDocument: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  replaceDocumentText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  linkCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 15 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 54 },
  linkText: { fontFamily: 'Inter_500Medium', fontSize: 14, flex: 1 },
  soonTag: { borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
  soonText: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 0.4 },
  sectionNote: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginTop: 10 },
  legal: { fontFamily: 'Inter_400Regular', fontSize: 11, textAlign: 'center', marginTop: 22 },
});
