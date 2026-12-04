import { Feather, Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { CameraType } from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import { useWork } from '@/context/WorkContext';
import { TechnicianLocationPicker } from '@/components/work/TechnicianLocationPicker';
import {
  MAX_TECHNICIAN_DOCUMENT_BYTES,
  technicianUploadFile,
  type TechnicianUploadFile,
} from '@/services/technician-document-file';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';

type CatalogCategory = { id: string; name: string };
type CatalogService = {
  id: string;
  name: string;
  categoryId: string;
  category?: CatalogCategory;
  description?: string | null;
  keywords?: string | null;
};

/** Captured identity and certificate images use the rear camera. */
async function captureDocument(): Promise<TechnicianUploadFile | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return null;
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    cameraType: CameraType.back,
    quality: 0.78,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset?.uri) return null;
  return technicianUploadFile(asset, 'technician-document.jpg');
}

/**
 * What someone fills in before they can be hired.
 *
 * Fundi promises customers a *qualified* technician, so the trade claimed here
 * has to be backed by a certificate for it. Nothing on this screen turns the
 * account into a technician — it only submits the claim for review.
 */
export function WorkApplication() {
  const colors = useColors();
  const { account, apiRequest, updateVerifiedPhone } = useAuth();
  const { apply } = useWork();
  const [years, setYears] = useState('');
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [services, setServices] = useState<CatalogService[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [serviceSearch, setServiceSearch] = useState('');
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [gender, setGender] = useState<'FEMALE' | 'MALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY'>();
  const [nationalIdNumber, setNationalIdNumber] = useState('');
  const [baseAddress, setBaseAddress] = useState('');
  const [baseLatitude, setBaseLatitude] = useState<number | null>(null);
  const [baseLongitude, setBaseLongitude] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'MOMO' | 'BANK_TRANSFER' | 'CASH' | 'OTHER'>();
  const [paymentNumber, setPaymentNumber] = useState(account?.phone ?? '');
  const [profilePictureFile, setProfilePictureFile] = useState<TechnicianUploadFile>();
  const [idPhotoFile, setIdPhotoFile] = useState<TechnicianUploadFile>();
  const [certificateFiles, setCertificateFiles] = useState<TechnicianUploadFile[]>([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verificationVisible, setVerificationVisible] = useState(false);
  const [verificationPhone, setVerificationPhone] = useState(account?.phone ?? '');
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [developmentOtp, setDevelopmentOtp] = useState<string | null>(null);
  const [phoneDeliveryMethod, setPhoneDeliveryMethod] = useState<'email' | 'sms' | 'development' | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState('');
  const [isVerifyingPhone, setIsVerifyingPhone] = useState(false);

  useEffect(() => {
    let active = true;
    setIsCatalogLoading(true);
    void Promise.all([
      apiRequest<CatalogCategory[]>('/api/v1/catalog/categories', { method: 'GET' }),
      apiRequest<CatalogService[]>('/api/v1/catalog/services', { method: 'GET' }),
    ])
      .then(([loadedCategories, loadedServices]) => {
        if (!active) return;
        setCategories(loadedCategories);
        setServices(loadedServices);
        setCatalogError('');
      })
      .catch((requestError: unknown) => {
        if (active) {
          setCatalogError(
            requestError instanceof Error ? requestError.message : 'Could not load service categories.',
          );
        }
      })
      .finally(() => {
        if (active) setIsCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiRequest]);

  const visibleServices = useMemo(() => {
    const query = serviceSearch.trim().toLocaleLowerCase();
    return services.filter((service) => {
      const matchesCategory = !selectedCategoryId || service.categoryId === selectedCategoryId;
      const searchableText = [
        service.name,
        service.category?.name,
        service.description,
        service.keywords,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase();
      return matchesCategory && (!query || searchableText.includes(query));
    });
  }, [selectedCategoryId, serviceSearch, services]);

  const selectedServices = useMemo(
    () => services.filter((service) => selectedServiceIds.includes(service.id)),
    [selectedServiceIds, services],
  );

  const ready =
    selectedServiceIds.length > 0 &&
    selectedServiceIds.length <= 10 &&
    !!gender &&
    nationalIdNumber.length === 16 &&
    baseAddress.trim().length >= 3 &&
    baseLatitude !== null &&
    baseLongitude !== null &&
    !!paymentMethod &&
    paymentNumber.trim().length >= 7 &&
    !!profilePictureFile &&
    !!idPhotoFile &&
    certificateFiles.length > 0;

  const addId = async () => {
    setError('');
    try {
      const file = await captureDocument();
      if (file) setIdPhotoFile(file);
      else setError('Camera access is needed to photograph your ID.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not photograph your ID.');
    }
  };

  const chooseProfilePicture = async () => {
    setError('');
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError('Camera access is needed to take a profile selfie.');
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
      setProfilePictureFile(technicianUploadFile(asset, 'profile-selfie.jpg'));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not capture your profile selfie.');
    }
  };

  const addCertificate = async () => {
    setError('');
    try {
      const file = await captureDocument();
      if (file) setCertificateFiles([file]);
      else setError('Camera access is needed to photograph a certificate.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not photograph your certificate.');
    }
  };

  const uploadDocument = async (kind: 'id' | 'certificate') => {
    setError('');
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
      const file = technicianUploadFile(asset, `${kind === 'id' ? 'national-id' : 'certificate'}.jpg`);
      if (kind === 'id') setIdPhotoFile(file);
      else setCertificateFiles([file]);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not select that document.');
    }
  };

  const toggleService = (service: CatalogService) => {
    setError('');
    if (selectedServiceIds.includes(service.id)) {
      setSelectedServiceIds((current) => current.filter((id) => id !== service.id));
      return;
    }
    if (selectedServiceIds.length >= 10) {
      setError('You can select up to 10 services.');
      return;
    }
    setSelectedServiceIds((current) => [...current, service.id]);
  };

  const submitApplication = async () => {
    if (
      !ready ||
      !idPhotoFile ||
      !gender ||
      !paymentMethod ||
      !profilePictureFile ||
      baseLatitude === null ||
      baseLongitude === null
    ) return;
    setError('');
    setSubmitting(true);
    try {
      await apply({
        services: selectedServices.map(({ id, name }) => ({ id, name })),
        yearsExperience: Number(years) || 0,
        idPhotoFile,
        certificateFiles,
        gender,
        nationalIdNumber,
        baseAddress,
        baseLatitude,
        baseLongitude,
        profilePictureFile,
        paymentMethod,
        paymentNumber,
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not submit your application.');
    } finally {
      setSubmitting(false);
    }
  };

  const submit = async () => {
    if (!ready) return;
    setError('');
    setSubmitting(true);
    try {
      const status = await apiRequest<{
        phoneNumber: string | null;
        verified: boolean;
        emailAddress: string | null;
      }>('/api/v1/jobs/phone-verification/status', { method: 'GET' });
      if (!status.verified) {
        setVerificationPhone(status.phoneNumber ?? '');
        setVerificationVisible(true);
        setVerificationError('');
        return;
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not check phone verification.');
      return;
    } finally {
      setSubmitting(false);
    }
    await submitApplication();
  };

  const requestPhoneCode = async () => {
    const phoneNumber = verificationPhone.trim();
    if (!phoneNumber) {
      setVerificationError('Enter the phone number you want to verify.');
      return;
    }
    setVerificationError('');
    setIsVerifyingPhone(true);
    try {
      const response = await apiRequest<{
        verificationId?: string;
        phoneNumber: string;
        deliveryMethod?: 'email' | 'sms' | 'development';
        emailAddress?: string;
        developmentOtp?: string;
        verified?: boolean;
      }>('/api/v1/jobs/phone-verification/request', { body: { phoneNumber } });
      if (response.verified) {
        await updateVerifiedPhone(response.phoneNumber);
        setVerificationVisible(false);
        await submitApplication();
        return;
      }
      if (!response.verificationId) {
        throw new Error('The phone verification request did not return a verification ID.');
      }
      setVerificationPhone(response.phoneNumber);
      setVerificationId(response.verificationId);
      setPhoneDeliveryMethod(response.deliveryMethod ?? 'sms');
      setDevelopmentOtp(response.developmentOtp ?? null);
      setVerificationEmail(response.emailAddress ?? null);
      setVerificationCode('');
    } catch (requestError) {
      setVerificationError(
        requestError instanceof Error ? requestError.message : 'Could not request a verification code.',
      );
    } finally {
      setIsVerifyingPhone(false);
    }
  };

  const verifyPhoneAndSubmit = async () => {
    if (!verificationId) {
      setVerificationError('Request a verification code first.');
      return;
    }
    const otp = verificationCode.replace(/\D/gu, '');
    if (!/^\d{6}$/u.test(otp)) {
      setVerificationError('Enter the 6-digit verification code.');
      return;
    }
    setVerificationError('');
    setIsVerifyingPhone(true);
    try {
      const verified = await apiRequest<{ phoneNumber: string; verifiedAt: string }>(
        '/api/v1/jobs/phone-verification/verify',
        { body: { verificationId, otp } },
      );
      await updateVerifiedPhone(verified.phoneNumber);
      setVerificationPhone(verified.phoneNumber);
      setVerificationId(null);
      setVerificationCode('');
      setDevelopmentOtp(null);
      setVerificationVisible(false);
      await submitApplication();
    } catch (requestError) {
      setVerificationError(
        requestError instanceof Error ? requestError.message : 'Could not verify this phone number.',
      );
    } finally {
      setIsVerifyingPhone(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={[styles.intro, { backgroundColor: colors.secondary }]}>
        <Ionicons name="shield-checkmark-outline" size={22} color={colors.primary} />
        <Text style={[styles.introText, { color: colors.secondaryForeground }]}>
          Customers are promised a qualified technician. Show us your trade papers once, and you can start taking jobs.
        </Text>
      </View>

      <View style={styles.sectionHeading}>
        <View style={styles.sectionHeadingText}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Services you offer</Text>
          <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
            Choose all that match your experience.
          </Text>
        </View>
        <View style={[styles.selectionCount, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.selectionCountText, { color: colors.secondaryForeground }]}>
            {selectedServiceIds.length}/10
          </Text>
        </View>
      </View>

      <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Feather name="search" size={18} color={colors.mutedForeground} />
        <AppTextInput
          accessibilityLabel="Search services"
          testID="service-search-input"
          value={serviceSearch}
          onChangeText={setServiceSearch}
          placeholder="Search services"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.searchInput, { color: colors.foreground }]}
        />
        {!!serviceSearch && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear service search"
            onPress={() => setServiceSearch('')}
            hitSlop={8}
          >
            <Feather name="x-circle" size={17} color={colors.mutedForeground} />
          </Pressable>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryFilters}
        accessibilityLabel="Filter services by category"
      >
        {[
          { id: null, name: 'All services' },
          ...categories.map(({ id, name }) => ({ id, name })),
        ].map((category) => {
          const selected = category.id === selectedCategoryId;
          return (
            <Pressable
              key={category.id ?? 'all'}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setSelectedCategoryId(category.id)}
              style={[
                styles.categoryChip,
                {
                  borderColor: selected ? colors.primary : colors.border,
                  backgroundColor: selected ? colors.primary : colors.card,
                },
              ]}
            >
              <Text style={[styles.categoryChipText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                {category.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {selectedServices.length > 0 ? (
        <View style={[styles.selectedSummary, { backgroundColor: colors.secondary }]}>
          <Feather name="check-circle" size={16} color={colors.primary} />
          <Text style={[styles.selectedSummaryText, { color: colors.secondaryForeground }]}>
            {selectedServices.map((service) => service.name).join(' · ')}
          </Text>
        </View>
      ) : null}

      {isCatalogLoading ? (
        <View style={[styles.catalogMessage, { borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.catalogMessageText, { color: colors.mutedForeground }]}>Loading services…</Text>
        </View>
      ) : catalogError ? (
        <View style={[styles.catalogMessage, { borderColor: colors.destructive }]}>
          <Feather name="alert-circle" size={18} color={colors.destructive} />
          <Text style={[styles.catalogMessageText, { color: colors.destructive }]}>{catalogError}</Text>
        </View>
      ) : visibleServices.length > 0 ? (
        <View style={styles.serviceList}>
          {visibleServices.map((service) => {
            const selected = selectedServiceIds.includes(service.id);
            return (
              <Pressable
                key={service.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                testID={`service-option-${service.id}`}
                onPress={() => toggleService(service)}
                style={[
                  styles.serviceCard,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.secondary : colors.card,
                  },
                ]}
              >
                <View style={[styles.serviceIcon, { backgroundColor: selected ? colors.primary : colors.secondary }]}>
                  <Feather name={selected ? 'check' : 'tool'} size={17} color={selected ? colors.primaryForeground : colors.primary} />
                </View>
                <View style={styles.serviceText}>
                  <Text style={[styles.serviceName, { color: colors.foreground }]}>{service.name}</Text>
                  <Text style={[styles.serviceCategory, { color: colors.mutedForeground }]}>
                    {service.category?.name ?? 'Other services'}
                  </Text>
                </View>
                <Feather
                  name={selected ? 'check-circle' : 'circle'}
                  size={20}
                  color={selected ? colors.primary : colors.border}
                />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={[styles.catalogMessage, { borderColor: colors.border }]}>
          <Feather name="search" size={18} color={colors.mutedForeground} />
          <Text style={[styles.catalogMessageText, { color: colors.mutedForeground }]}>
            No services match your search in this category.
          </Text>
        </View>
      )}

      <Text style={[styles.label, { color: colors.foreground }]}>Years of experience</Text>
      <AppTextInput
        accessibilityLabel="Years of experience"
        testID="years-input"
        value={years}
        onChangeText={(value) => setYears(value.replace(/\D/g, '').slice(0, 2))}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor={colors.mutedForeground}
        style={[styles.yearsInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
      />

      <Text style={[styles.label, { color: colors.foreground }]}>Gender</Text>
      <View style={styles.tradeRow}>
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
                styles.trade,
                { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : colors.card },
              ]}
            >
              <Text style={[styles.tradeText, { color: selected ? colors.primaryForeground : colors.foreground }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.label, { color: colors.foreground }]}>National ID number (16 digits)</Text>
      <AppTextInput
        accessibilityLabel="National ID number"
        value={nationalIdNumber}
        onChangeText={(value) => setNationalIdNumber(value.replace(/\D/gu, '').slice(0, 16))}
        keyboardType="number-pad"
        maxLength={16}
        placeholder="Enter your national ID number"
        placeholderTextColor={colors.mutedForeground}
        style={[styles.yearsInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
      />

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

      <Text style={[styles.label, { color: colors.foreground }]}>Payout method</Text>
      <View style={styles.tradeRow}>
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
                styles.trade,
                { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : colors.card },
              ]}
            >
              <Text style={[styles.tradeText, { color: selected ? colors.primaryForeground : colors.foreground }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.label, { color: colors.foreground }]}>Payout phone or account number</Text>
      <AppTextInput
        accessibilityLabel="Payout phone or account number"
        value={paymentNumber}
        onChangeText={setPaymentNumber}
        keyboardType="phone-pad"
        placeholder="Enter payout number"
        placeholderTextColor={colors.mutedForeground}
        style={[styles.yearsInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
      />

      <Text style={[styles.label, { color: colors.foreground }]}>Profile picture</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Take a profile selfie"
        testID="choose-technician-profile-picture"
        onPress={() => void chooseProfilePicture()}
        style={[styles.upload, { borderColor: profilePictureFile ? colors.success : colors.border, backgroundColor: colors.card }]}
      >
        {profilePictureFile ? (
          <Image source={{ uri: profilePictureFile.uri }} style={styles.thumbnail} contentFit="cover" />
        ) : (
          <Ionicons name="person-circle-outline" size={24} color={colors.primary} />
        )}
        <Text style={[styles.uploadText, { color: colors.foreground }]}>
          {profilePictureFile ? 'Selfie captured' : 'Take a selfie with your camera'}
        </Text>
        {profilePictureFile ? <Feather name="check-circle" size={18} color={colors.success} /> : null}
      </Pressable>

      <Text style={[styles.label, { color: colors.foreground }]}>National ID</Text>
      <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
        Photograph it or upload a JPEG, PNG, WebP, or PDF (maximum 5 MB).
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Photograph your national ID"
        testID="add-id-button"
        onPress={addId}
        style={[styles.upload, { borderColor: idPhotoFile ? colors.success : colors.border, backgroundColor: colors.card }]}
      >
        {idPhotoFile?.mimeType.startsWith('image/') ? (
          <Image source={{ uri: idPhotoFile.uri }} style={styles.thumbnail} contentFit="cover" />
        ) : idPhotoFile ? (
          <Ionicons name="document-text-outline" size={22} color={colors.primary} />
        ) : (
          <Ionicons name="card-outline" size={21} color={colors.primary} />
        )}
        <Text style={[styles.uploadText, { color: colors.foreground }]}>
          {idPhotoFile ? idPhotoFile.name : 'Photograph your ID'}
        </Text>
        {idPhotoFile ? <Feather name="check-circle" size={18} color={colors.success} /> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Upload national ID from device"
        testID="upload-id-button"
        onPress={() => void uploadDocument('id')}
        style={[styles.upload, styles.uploadDashed, { borderColor: colors.border }]}
      >
        <Feather name="upload-cloud" size={19} color={colors.primary} />
        <Text style={[styles.uploadText, { color: colors.foreground }]}>Upload ID from device</Text>
      </Pressable>

      <Text style={[styles.label, { color: colors.foreground }]}>Supporting certificate</Text>
      <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
        One certificate can be linked to all selected services. Photos and PDFs up to 5 MB are supported.
      </Text>
      {certificateFiles.map((file, index) => (
        <View key={file.uri} style={[styles.upload, { borderColor: colors.success, backgroundColor: colors.card }]}>
          {file.mimeType.startsWith('image/') ? (
            <Image source={{ uri: file.uri }} style={styles.thumbnail} contentFit="cover" />
          ) : (
            <Ionicons name="document-text-outline" size={22} color={colors.primary} />
          )}
          <Text style={[styles.uploadText, { color: colors.foreground }]} numberOfLines={1}>
            {file.name || `Certificate ${index + 1}`}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove certificate ${index + 1}`}
            testID={`remove-certificate-${index}`}
            onPress={() => setCertificateFiles((current) => current.filter((item) => item.uri !== file.uri))}
          >
            <Feather name="x" size={18} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Photograph a certificate"
        testID="add-certificate-button"
        onPress={addCertificate}
        style={[styles.upload, styles.uploadDashed, { borderColor: colors.border }]}
      >
        <Ionicons name="document-attach-outline" size={21} color={colors.primary} />
        <Text style={[styles.uploadText, { color: colors.foreground }]}>
          {certificateFiles.length ? 'Replace certificate with photo' : 'Photograph a certificate'}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Upload certificate from device"
        testID="upload-certificate-button"
        onPress={() => void uploadDocument('certificate')}
        style={[styles.upload, styles.uploadDashed, { borderColor: colors.border }]}
      >
        <Feather name="upload-cloud" size={19} color={colors.primary} />
        <Text style={[styles.uploadText, { color: colors.foreground }]}>
          {certificateFiles.length ? 'Replace with a file from device' : 'Upload certificate from device'}
        </Text>
      </Pressable>

      {error ? <Text testID="application-error" style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Submit for review"
        accessibilityState={{ disabled: !ready || submitting }}
        testID="submit-application-button"
        onPress={() => void submit()}
        disabled={!ready || submitting}
        style={({ pressed }) => [
          styles.submit,
          { backgroundColor: ready && !submitting ? colors.primary : colors.muted, opacity: pressed ? 0.82 : 1 },
        ]}
      >
        <Text style={[styles.submitText, { color: ready ? colors.primaryForeground : colors.mutedForeground }]}>
          {submitting ? 'Submitting…' : 'Submit for review'}
        </Text>
      </Pressable>
      <Text style={[styles.note, { color: colors.mutedForeground }]}>
        A profile picture, national ID, and certificate are required for verification. Your national ID number is encrypted by Fundi and not saved on this device.
      </Text>

      <Modal
        visible={verificationVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setVerificationVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.verificationCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.verificationHeader}>
              <View style={[styles.verificationIcon, { backgroundColor: colors.secondary }]}>
                <Feather name="shield" size={20} color={colors.primary} />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close phone verification"
                onPress={() => setVerificationVisible(false)}
                hitSlop={10}
                style={styles.closeButton}
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <Text style={[styles.verificationTitle, { color: colors.foreground }]}>Verify your phone number</Text>
            <Text style={[styles.verificationDescription, { color: colors.mutedForeground }]}>
              Technician applications require a verified phone. Verify it to continue submitting your application.
            </Text>

            <Text style={[styles.verificationLabel, { color: colors.foreground }]}>Phone number</Text>
            <AppTextInput
              accessibilityLabel="Phone number to verify"
              testID="application-verification-phone-input"
              value={verificationPhone}
              onChangeText={(value) => {
                setVerificationPhone(value);
                setVerificationId(null);
                setVerificationCode('');
                setDevelopmentOtp(null);
                setPhoneDeliveryMethod(null);
              }}
              keyboardType="phone-pad"
              placeholder="+250 78 000 0000"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.yearsInput, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
            />

            {verificationId ? (
              <>
                {developmentOtp ? (
                  <View style={[styles.otpNotice, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.otpNoticeLabel, { color: colors.secondaryForeground }]}>
                      Development verification code
                    </Text>
                    <Text selectable style={[styles.otpValue, { color: colors.secondaryForeground }]}>
                      {developmentOtp}
                    </Text>
                  </View>
                ) : (
                  <Text style={[styles.verificationDescription, { color: colors.mutedForeground }]}>
                    {phoneDeliveryMethod === 'email' && verificationEmail
                      ? `Enter the 6-digit code sent to ${verificationEmail}.`
                      : 'Enter the 6-digit code sent to your phone.'}
                  </Text>
                )}
                <Text style={[styles.verificationLabel, { color: colors.foreground }]}>6-digit code</Text>
                <AppTextInput
                  accessibilityLabel="Phone verification code"
                  testID="application-verification-code-input"
                  value={verificationCode}
                  onChangeText={(value) => setVerificationCode(value.replace(/\D/gu, '').slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="000000"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.yearsInput, styles.otpInput, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
                />
              </>
            ) : null}

            {!!verificationError ? (
              <Text testID="application-verification-error" style={[styles.error, { color: colors.destructive }]}>
                {verificationError}
              </Text>
            ) : null}

            <Pressable
              accessibilityRole="button"
              testID="application-phone-verification-action"
              onPress={() => void (verificationId ? verifyPhoneAndSubmit() : requestPhoneCode())}
              disabled={isVerifyingPhone}
              style={({ pressed }) => [
                styles.submit,
                styles.verificationAction,
                {
                  backgroundColor: colors.primary,
                  opacity: isVerifyingPhone || pressed ? 0.75 : 1,
                },
              ]}
            >
              {isVerifyingPhone ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text style={[styles.submitText, { color: colors.primaryForeground }]}>
                  {verificationId ? 'Verify and submit application' : 'Send verification code'}
                </Text>
              )}
            </Pressable>

            {verificationId ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void requestPhoneCode()}
                disabled={isVerifyingPhone}
                style={styles.resendAction}
              >
                <Text style={[styles.resendText, { color: colors.primary }]}>Resend code</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { gap: 9 },
  intro: { flexDirection: 'row', gap: 11, alignItems: 'center', borderRadius: 16, padding: 15 },
  introText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 },
  sectionHeadingText: { gap: 3 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.3 },
  sectionHint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  selectionCount: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  selectionCountText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  searchBox: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14 },
  searchInput: { flex: 1, minHeight: 48, fontFamily: 'Inter_400Regular', fontSize: 14 },
  categoryFilters: { gap: 8, paddingVertical: 2 },
  categoryChip: { minHeight: 36, borderRadius: 18, borderWidth: 1, justifyContent: 'center', paddingHorizontal: 14 },
  categoryChipText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  selectedSummary: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 12, padding: 11 },
  selectedSummaryText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  catalogMessage: { minHeight: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderWidth: 1, borderRadius: 14, padding: 14 },
  catalogMessageText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18 },
  serviceList: { gap: 8 },
  serviceCard: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 12 },
  serviceIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  serviceText: { flex: 1, gap: 3 },
  serviceName: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  serviceCategory: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 13 },
  tradeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  trade: { minHeight: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  tradeText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  yearsInput: { minHeight: 54, borderRadius: 14, borderWidth: 1, paddingHorizontal: 15, fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  upload: { minHeight: 62, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 14 },
  uploadDashed: { borderStyle: 'dashed' },
  uploadText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  thumbnail: { width: 38, height: 38, borderRadius: 9 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17, marginTop: 4 },
  submit: { minHeight: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  submitText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  note: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 10 },
  modalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.48)', padding: 20 },
  verificationCard: { width: '100%', maxWidth: 440, borderWidth: 1, borderRadius: 22, padding: 20, gap: 10 },
  verificationHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  verificationIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  closeButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  verificationTitle: { fontFamily: 'Inter_700Bold', fontSize: 21, letterSpacing: -0.5, marginTop: 3 },
  verificationDescription: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  verificationLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 4 },
  otpNotice: { alignItems: 'center', borderRadius: 14, padding: 14, gap: 6, marginTop: 3 },
  otpNoticeLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  otpValue: { fontFamily: 'Inter_700Bold', fontSize: 24, letterSpacing: 4 },
  otpInput: { textAlign: 'center', letterSpacing: 6, fontSize: 19 },
  verificationAction: { marginTop: 8 },
  resendAction: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  resendText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});
