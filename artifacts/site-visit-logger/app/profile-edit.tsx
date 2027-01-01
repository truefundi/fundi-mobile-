import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { CameraType } from 'expo-image-picker';
import * as ImagePicker from 'expo-image-picker';
import { launchPhotoPicker } from '@/lib/media-source';
import { Stack, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { PhoneField } from '@/components/auth/PhoneField';
import { LocationPicker } from '@/components/ui/LocationPicker';
import type { MapCoordinates } from '@/components/ui/LocationPickerMap';
import { nationalDigits, normaliseName, normalisePhone } from '@/constants/auth';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { useWork } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';
import {
  technicianUploadFile,
  type TechnicianUploadFile,
} from '@/services/technician-document-file';

type TechnicianGender = 'FEMALE' | 'MALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY';
type PaymentMethod = 'MOMO' | 'BANK_TRANSFER' | 'CASH' | 'OTHER';

export default function ProfileEditScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { account, apiRequest, updateAccount, linkGoogleAccount } = useAuth();
  const {
    profile: technicianProfile,
    updateTechnicianProfile,
    uploadProfilePicture,
  } = useWork();
  const [name, setName] = useState(account?.name ?? '');
  const [phone, setPhone] = useState(nationalDigits(account?.phone ?? ''));
  const [email, setEmail] = useState(account?.email ?? '');
  const [gender, setGender] = useState<TechnicianGender>('PREFER_NOT_TO_SAY');
  const [baseAddress, setBaseAddress] = useState('');
  const [baseLatitude, setBaseLatitude] = useState<number | null>(null);
  const [baseLongitude, setBaseLongitude] = useState<number | null>(null);
  const [publicLocationLabel, setPublicLocationLabel] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('MOMO');
  const [paymentNumber, setPaymentNumber] = useState('');
  const [pictureFile, setPictureFile] = useState<TechnicianUploadFile | null>(null);
  const [error, setError] = useState('');
  const [googleLinkMessage, setGoogleLinkMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);

  useEffect(() => {
    if (!account) return;
    setName(account.name);
    setPhone(nationalDigits(account.phone ?? ''));
    setEmail(account.email ?? '');
  }, [account]);

  useEffect(() => {
    if (!technicianProfile) return;
    const knownGenders: TechnicianGender[] = [
      'FEMALE',
      'MALE',
      'NON_BINARY',
      'PREFER_NOT_TO_SAY',
    ];
    const knownPaymentMethods: PaymentMethod[] = [
      'MOMO',
      'BANK_TRANSFER',
      'CASH',
      'OTHER',
    ];
    if (knownGenders.includes(technicianProfile.gender as TechnicianGender)) {
      setGender(technicianProfile.gender as TechnicianGender);
    }
    if (knownPaymentMethods.includes(technicianProfile.paymentMethod as PaymentMethod)) {
      setPaymentMethod(technicianProfile.paymentMethod as PaymentMethod);
    }
    setBaseAddress(technicianProfile.baseAddress ?? '');
    setBaseLatitude(technicianProfile.baseLatitude ?? null);
    setBaseLongitude(technicianProfile.baseLongitude ?? null);
    setPublicLocationLabel(technicianProfile.publicLocationLabel ?? '');
    setPaymentNumber(technicianProfile.paymentNumber ?? '');
  }, [technicianProfile]);

  const choosePicture = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError(t.home.cameraForSelfie);
        return;
      }
      const result = await launchPhotoPicker('camera', {
        mediaTypes: ['images'],
        cameraType: CameraType.front,
        quality: 0.8,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.uri) return;
      setPictureFile(technicianUploadFile(asset, 'profile-selfie.jpg'));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.home.couldNotCaptureSelfie);
    }
  };

  const connectGoogle = async () => {
    setError('');
    setGoogleLinkMessage('');
    const savedEmail = account?.email?.trim().toLowerCase();
    if (!savedEmail) {
      setError(t.home.saveGoogleEmailFirst);
      return;
    }
    if (email.trim().toLowerCase() !== savedEmail) {
      setError(t.home.saveChangesBeforeGoogle);
      return;
    }

    setIsLinkingGoogle(true);
    try {
      await linkGoogleAccount();
      setGoogleLinkMessage(t.home.googleLinked);
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : t.home.couldNotLinkGoogle,
      );
    } finally {
      setIsLinkingGoogle(false);
    }
  };

  const save = async () => {
    if (!account || isSaving) return;
    setError('');
    const fullName = normaliseName(name);
    if (!fullName) {
      setError(t.home.enterFirstLastName);
      return;
    }
    const phoneNumber = phone.trim() ? normalisePhone(phone) : undefined;
    if (phone.trim() && !phoneNumber) {
      setError(t.home.enterValidRwandaNumber);
      return;
    }
    setIsSaving(true);
    try {
      await updateAccount({
        fullName,
        ...(phoneNumber ? { phoneNumber } : {}),
        email: email.trim() || null,
      });
      if (technicianProfile) {
        let nextLatitude = baseLatitude;
        let nextLongitude = baseLongitude;
        const locationChanged =
          baseAddress.trim() !== technicianProfile.baseAddress ||
          baseLatitude !== technicianProfile.baseLatitude ||
          baseLongitude !== technicianProfile.baseLongitude;
        if (
          locationChanged &&
          (nextLatitude === null || nextLongitude === null)
        ) {
          try {
            const resolved = await apiRequest<MapCoordinates>(
              '/api/v1/jobs/geocode-location',
              { body: { location: baseAddress.trim() } },
            );
            nextLatitude = resolved.latitude;
            nextLongitude = resolved.longitude;
            setBaseLatitude(nextLatitude);
            setBaseLongitude(nextLongitude);
          } catch (failure) {
            throw new Error(
              `${t.home.couldNotLocateBase} ${failure instanceof Error ? failure.message : ''}`.trim(),
            );
          }
        }
        await updateTechnicianProfile({
          gender,
          baseAddress,
          baseLatitude: nextLatitude,
          baseLongitude: nextLongitude,
          publicLocationLabel,
          paymentMethod,
          paymentNumber,
        });
        if (pictureFile) await uploadProfilePicture(pictureFile);
      }
      router.back();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t.home.profileNotUpdated);
    } finally {
      setIsSaving(false);
    }
  };

  if (!account) return null;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 67 : insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.home.goBack}
          testID="profile-edit-back"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Feather name="arrow-left" size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>{t.editProfile}</Text>
        <View style={styles.backButton} />
      </View>
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom + 28,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.title, { color: colors.foreground }]}>{t.home.yourAccountDetails}</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {t.home.accountDetailsSubtitle}
        </Text>

        <Text style={[styles.label, { color: colors.foreground }]}>{t.fullNamePlaceholder}</Text>
        <AppTextInput
          accessibilityLabel={t.fullNamePlaceholder}
          testID="profile-edit-name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          placeholder={t.home.firstLastPlaceholder}
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
        />

        <Text style={[styles.label, { color: colors.foreground }]}>{t.home.phoneOptional}</Text>
        <PhoneField
          value={phone}
          onChange={setPhone}
          invalid={!!error && !normalisePhone(phone)}
          testID="profile-edit-phone"
        />
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
          {t.home.phoneOptionalHelp}
        </Text>

        <Text style={[styles.label, { color: colors.foreground }]}>{t.home.emailAddress}</Text>
        <AppTextInput
          accessibilityLabel={t.home.emailAddress}
          testID="profile-edit-email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          placeholder="you@example.com"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
        />
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
          {t.home.emailHelp}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isLinkingGoogle, busy: isLinkingGoogle }}
          testID="link-google-account"
          onPress={() => void connectGoogle()}
          disabled={isLinkingGoogle || isSaving}
          style={({ pressed }) => [
            styles.googleLinkButton,
            {
              borderColor: colors.border,
              backgroundColor: colors.card,
              opacity: isLinkingGoogle || isSaving ? 0.65 : pressed ? 0.8 : 1,
            },
          ]}
        >
          {isLinkingGoogle ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : null}
          <Text style={[styles.googleLinkText, { color: colors.primary }]}>
            {isLinkingGoogle ? t.home.connectingGoogle : t.home.connectGoogle}
          </Text>
        </Pressable>
        {googleLinkMessage ? (
          <Text style={[styles.helper, { color: colors.success }]}>
            {googleLinkMessage}
          </Text>
        ) : null}

        {technicianProfile ? (
          <>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              {t.home.technicianProfile}
            </Text>
            <Text style={[styles.label, { color: colors.foreground }]}>{t.home.profilePicture}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.home.chooseTechPictureA11y}
              testID="technician-profile-picture-picker"
              onPress={() => void choosePicture()}
              style={[styles.picturePicker, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              {pictureFile || technicianProfile.profilePictureUrl ? (
                <Image
                  source={{ uri: pictureFile?.uri ?? technicianProfile.profilePictureUrl! }}
                  style={styles.picturePreview}
                  contentFit="cover"
                />
              ) : (
                <Feather name="user" size={22} color={colors.primary} />
              )}
              <Text style={[styles.pictureText, { color: colors.foreground }]}>
                {pictureFile ? t.home.selfieCaptured : t.home.takeSelfie}
              </Text>
              <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
            </Pressable>

            <Text style={[styles.label, { color: colors.foreground }]}>{t.home.gender}</Text>
            <View style={styles.choiceRow}>
              {([
                ['FEMALE', t.home.female],
                ['MALE', t.home.male],
                ['NON_BINARY', t.home.nonBinary],
                ['PREFER_NOT_TO_SAY', t.home.preferNotToSay],
              ] as const).map(([value, label]) => {
                const selected = gender === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setGender(value)}
                    style={[
                      styles.choice,
                      {
                        backgroundColor: selected ? colors.primary : colors.card,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.choiceText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <LocationPicker
              purpose="technician"
              value={{
                address: baseAddress,
                latitude: baseLatitude,
                longitude: baseLongitude,
              }}
              onChange={(location) => {
                setBaseAddress(location.address);
                setBaseLatitude(location.latitude);
                setBaseLongitude(location.longitude);
              }}
            />

            <Text style={[styles.label, { color: colors.foreground }]}>{t.home.publicLocationLabel}</Text>
            <AppTextInput
              accessibilityLabel={t.home.publicLocationA11y}
              testID="technician-public-location"
              value={publicLocationLabel}
              onChangeText={setPublicLocationLabel}
              placeholder={t.home.publicLocationPlaceholder}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />

            <Text style={[styles.label, { color: colors.foreground }]}>{t.home.payoutMethod}</Text>
            <View style={styles.choiceRow}>
              {([
                ['MOMO', t.home.mobileMoney],
                ['BANK_TRANSFER', t.home.bankTransfer],
                ['CASH', t.home.cash],
                ['OTHER', t.home.other],
              ] as const).map(([value, label]) => {
                const selected = paymentMethod === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setPaymentMethod(value)}
                    style={[
                      styles.choice,
                      {
                        backgroundColor: selected ? colors.primary : colors.card,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.choiceText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.foreground }]}>{t.home.payoutNumber}</Text>
            <AppTextInput
              accessibilityLabel={t.home.payoutNumber}
              testID="technician-payout-number"
              value={paymentNumber}
              onChangeText={setPaymentNumber}
              keyboardType="phone-pad"
              placeholder={t.home.payoutNumberPlaceholder}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />
          </>
        ) : null}

        {!!error && <Text testID="profile-edit-error" style={[styles.error, { color: colors.destructive }]}>{error}</Text>}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isSaving, busy: isSaving }}
          testID="profile-edit-save"
          onPress={() => void save()}
          disabled={isSaving}
          style={({ pressed }) => [
            styles.saveButton,
            { backgroundColor: colors.primary, opacity: isSaving ? 0.7 : pressed ? 0.82 : 1 },
          ]}
        >
          {isSaving ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.saveText, { color: colors.primaryForeground }]}>{t.home.saveChanges}</Text>
          )}
        </Pressable>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 59, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  topTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 27, letterSpacing: -0.6, marginTop: 27 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, marginTop: 8 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 21, marginBottom: 8 },
  input: { minHeight: 58, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, fontFamily: 'Inter_500Medium', fontSize: 14 },
  helper: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginTop: 7 },
  googleLinkButton: { minHeight: 44, borderWidth: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 },
  googleLinkText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 18, marginTop: 29 },
  picturePicker: { minHeight: 68, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  picturePreview: { width: 44, height: 44, borderRadius: 22 },
  pictureText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 38, borderRadius: 20, borderWidth: 1, justifyContent: 'center', paddingHorizontal: 12 },
  choiceText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17, marginTop: 15 },
  saveButton: { minHeight: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginTop: 25 },
  saveText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
});
