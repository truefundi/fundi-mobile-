import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { CameraType } from 'expo-image-picker';
import * as ImagePicker from 'expo-image-picker';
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
import { TechnicianLocationPicker } from '@/components/work/TechnicianLocationPicker';
import type { MapCoordinates } from '@/components/ui/LocationPickerMap';
import { nationalDigits, normaliseName, normalisePhone } from '@/constants/auth';
import { useAuth } from '@/context/AuthContext';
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
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { account, apiRequest, updateAccount, linkGoogleAccount } = useAuth();
  const {
    mode,
    technicianProfile,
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
    setBaseAddress(technicianProfile.location.address);
    setBaseLatitude(technicianProfile.location.latitude);
    setBaseLongitude(technicianProfile.location.longitude);
    setPublicLocationLabel(technicianProfile.location.publicLocationLabel ?? '');
    setPaymentNumber(technicianProfile.paymentNumber ?? '');
  }, [technicianProfile]);

  const choosePicture = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError('Camera access is needed to take your profile selfie.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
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
      setError(problem instanceof Error ? problem.message : 'Could not capture your profile selfie.');
    }
  };

  const connectGoogle = async () => {
    setError('');
    setGoogleLinkMessage('');
    const savedEmail = account?.email?.trim().toLowerCase();
    if (!savedEmail) {
      setError('Save your Google email on the profile before linking it.');
      return;
    }
    if (email.trim().toLowerCase() !== savedEmail) {
      setError('Save your profile changes before linking the Google account.');
      return;
    }

    setIsLinkingGoogle(true);
    try {
      await linkGoogleAccount();
      setGoogleLinkMessage(
        'Google account linked. You can now sign in with Continue with Google.',
      );
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : 'Could not link the Google account.',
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
      setError('Enter your first and last name.');
      return;
    }
    const phoneNumber = phone.trim() ? normalisePhone(phone) : undefined;
    if (phone.trim() && !phoneNumber) {
      setError('Enter a valid Rwanda mobile number.');
      return;
    }
    setIsSaving(true);
    try {
      await updateAccount({
        fullName,
        ...(phoneNumber ? { phoneNumber } : {}),
        email: email.trim() || null,
      });
      if (mode === 'working' && technicianProfile) {
        let nextLatitude = baseLatitude;
        let nextLongitude = baseLongitude;
        const locationChanged =
          baseAddress.trim() !== technicianProfile.location.address ||
          baseLatitude !== technicianProfile.location.latitude ||
          baseLongitude !== technicianProfile.location.longitude;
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
              `Could not locate the entered base address. Choose a search result, use your current location, or select a map pin. ${
                failure instanceof Error ? failure.message : ''
              }`.trim(),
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
      setError(failure instanceof Error ? failure.message : 'Your profile could not be updated.');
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
          accessibilityLabel="Go back"
          testID="profile-edit-back"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Feather name="arrow-left" size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Edit profile</Text>
        <View style={styles.backButton} />
      </View>
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom + 28,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.title, { color: colors.foreground }]}>Your account details</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Keep your contact information up to date so customers and Fundi can reach you.
        </Text>

        <Text style={[styles.label, { color: colors.foreground }]}>Full name</Text>
        <AppTextInput
          accessibilityLabel="Full name"
          testID="profile-edit-name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          placeholder="Your first and last name"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
        />

        <Text style={[styles.label, { color: colors.foreground }]}>Phone number (optional)</Text>
        <PhoneField
          value={phone}
          onChange={setPhone}
          invalid={!!error && !normalisePhone(phone)}
          testID="profile-edit-phone"
        />
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
          You can add this later. It must be verified before booking a job or applying as a technician.
        </Text>

        <Text style={[styles.label, { color: colors.foreground }]}>Email address</Text>
        <AppTextInput
          accessibilityLabel="Email address"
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
          Email is optional. Leave it blank to remove the email currently on your account.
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
            {isLinkingGoogle ? 'Connecting Google…' : 'Connect Google sign-in'}
          </Text>
        </Pressable>
        {googleLinkMessage ? (
          <Text style={[styles.helper, { color: colors.success }]}>
            {googleLinkMessage}
          </Text>
        ) : null}

        {mode === 'working' && technicianProfile ? (
          <>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Technician profile
            </Text>
            <Text style={[styles.label, { color: colors.foreground }]}>Profile picture</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose technician profile picture"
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
                {pictureFile ? 'Selfie captured' : 'Take or update your selfie'}
              </Text>
              <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
            </Pressable>

            <Text style={[styles.label, { color: colors.foreground }]}>Gender</Text>
            <View style={styles.choiceRow}>
              {([
                ['FEMALE', 'Female'],
                ['MALE', 'Male'],
                ['NON_BINARY', 'Non-binary'],
                ['PREFER_NOT_TO_SAY', 'Prefer not to say'],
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

            <TechnicianLocationPicker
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

            <Text style={[styles.label, { color: colors.foreground }]}>Public location label</Text>
            <AppTextInput
              accessibilityLabel="Technician public location"
              testID="technician-public-location"
              value={publicLocationLabel}
              onChangeText={setPublicLocationLabel}
              placeholder="Area shown to customers"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />

            <Text style={[styles.label, { color: colors.foreground }]}>Payout method</Text>
            <View style={styles.choiceRow}>
              {([
                ['MOMO', 'Mobile money'],
                ['BANK_TRANSFER', 'Bank transfer'],
                ['CASH', 'Cash'],
                ['OTHER', 'Other'],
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

            <Text style={[styles.label, { color: colors.foreground }]}>Payout phone or account number</Text>
            <AppTextInput
              accessibilityLabel="Payout phone or account number"
              testID="technician-payout-number"
              value={paymentNumber}
              onChangeText={setPaymentNumber}
              keyboardType="phone-pad"
              placeholder="Enter payout number"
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
            <Text style={[styles.saveText, { color: colors.primaryForeground }]}>Save changes</Text>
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
