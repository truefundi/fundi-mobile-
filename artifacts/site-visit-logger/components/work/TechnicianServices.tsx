import { Feather, Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';
import {
  addMyService,
  fetchMyCertificates,
  fetchMyServices,
  reuseCertificate,
  uploadServiceCertificate,
  type MyCertificate,
  type TechnicianService,
} from '@/lib/technician-services-api';
import { launchPhotoPicker } from '@/lib/media-source';
import { SkeletonLines } from '@/components/ui/Skeleton';

type CatalogService = { id: string; name: string };

export function TechnicianServices() {
  const colors = useColors();
  const { t } = useLanguage();
  const { apiRequest } = useAuth();
  const [catalog, setCatalog] = useState<CatalogService[]>([]);
  const [services, setServices] = useState<TechnicianService[]>([]);
  const [documents, setDocuments] = useState<MyCertificate[]>([]);
  const [serviceId, setServiceId] = useState('');
  const [search, setSearch] = useState('');
  const [years, setYears] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [certificateUri, setCertificateUri] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<CatalogService[]>('/api/v1/catalog/services', { method: 'GET' }),
      fetchMyServices(),
      fetchMyCertificates(),
    ])
      .then(([serviceCatalog, technicianServices, certificates]) => {
        if (!active) return;
        setCatalog(serviceCatalog);
        setServices(technicianServices);
        setDocuments(certificates);
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : tr().work.loadServicesFailed);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiRequest]);

  const existingServiceIds = useMemo(
    () => new Set(services.map((service) => service.categoryId).filter((id): id is string => !!id)),
    [services],
  );
  const availableServices = catalog.filter(
    (service) =>
      !existingServiceIds.has(service.id) &&
      service.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const reusableCertificates = documents.filter(
    (document) => document.status !== 'DENIED',
  );

  const addCertificate = async () => {
    setError('');
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError(t.work.cameraNeededForCertificate);
      return;
    }
    const result = await launchPhotoPicker('camera', {
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.78,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setCertificateUri(result.assets[0].uri);
      setDocumentId('');
    }
  };

  const submit = async () => {
    if (!serviceId || (!documentId && !certificateUri)) {
      setError(t.work.chooseServiceAndCertificate);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const service = await addMyService({
        categoryId: serviceId,
        yearsOfExperience: Number(years) || 0,
      });
      if (documentId) {
        await reuseCertificate(documentId, serviceId);
      } else if (certificateUri) {
        await uploadServiceCertificate(service, { uri: certificateUri }, 'OTHER');
      }
      const [technicianServices, certificates] = await Promise.all([
        fetchMyServices(),
        fetchMyCertificates(),
      ]);
      setServices(technicianServices);
      setDocuments(certificates);
      setServiceId('');
      setSearch('');
      setYears('');
      setDocumentId('');
      setCertificateUri(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t.work.addServiceFailed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View>
        <Text style={[styles.heading, { color: colors.foreground }]}>{t.work.yourServices}</Text>
        <Text style={[styles.help, { color: colors.mutedForeground }]}>
          {t.work.yourServicesHelp}
        </Text>
      </View>

      {services.map((service) => {
        const name = service.category?.name ?? service.customName ?? t.work.serviceFallback;
        const status = service.status === 'APPROVED' ? t.work.serviceApproved : service.status === 'PENDING' ? t.work.serviceUnderReview : t.work.serviceNeedsChanges;
        return (
          <View key={service.id} style={[styles.serviceRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.serviceCopy}>
              <Text style={[styles.serviceName, { color: colors.foreground }]}>{name}</Text>
              <Text style={[styles.help, { color: colors.mutedForeground }]}>
                {status} · {t.work.yearsExperience(service.yearsOfExperience)}
              </Text>
              {service.reviewNote ? <Text style={[styles.reviewNote, { color: colors.destructive }]}>{service.reviewNote}</Text> : null}
            </View>
            <Ionicons
              name={service.status === 'APPROVED' ? 'checkmark-circle' : service.status === 'REJECTED' ? 'alert-circle' : 'time'}
              size={20}
              color={service.status === 'APPROVED' ? colors.success : service.status === 'REJECTED' ? colors.destructive : colors.mutedForeground}
            />
          </View>
        );
      })}

      <Text style={[styles.subheading, { color: colors.foreground }]}>{t.work.addAnotherService}</Text>
      <AppTextInput
        accessibilityLabel={t.work.searchServices}
        value={search}
        onChangeText={setSearch}
        placeholder={t.work.searchFundiServices}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
      />
      {loading ? <SkeletonLines count={3} label={t.work.loadingServices} /> : null}
      <View style={styles.options}>
        {availableServices.slice(0, 30).map((service) => {
          const selected = service.id === serviceId;
          return (
            <Pressable
              key={service.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                setServiceId(service.id);
                setDocumentId('');
                setCertificateUri(undefined);
              }}
              style={[styles.option, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.secondary : colors.card }]}
            >
              <Text style={[styles.optionText, { color: colors.foreground }]}>{service.name}</Text>
              {selected ? <Feather name="check" size={16} color={colors.primary} /> : null}
            </Pressable>
          );
        })}
      </View>
      {!loading && availableServices.length === 0 ? (
        <Text style={[styles.help, { color: colors.mutedForeground }]}>
          {catalog.length === 0 ? t.work.noCatalogServices : t.work.noMoreMatchingServices}
        </Text>
      ) : null}

      <AppTextInput
        accessibilityLabel={t.work.yearsInServiceLabel}
        value={years}
        onChangeText={(value) => setYears(value.replace(/\D/gu, '').slice(0, 2))}
        keyboardType="number-pad"
        placeholder={t.work.yearsOptionalPlaceholder}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
      />

      <Text style={[styles.help, { color: colors.mutedForeground }]}>
        {t.work.reuseOrUploadCertificate}
      </Text>
      {reusableCertificates.map((document) => {
        const linked = document.serviceCategories.some((category) => category.id === serviceId);
        const selected = document.id === documentId;
        return (
          <Pressable
            key={document.id}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: linked || !serviceId }}
            disabled={linked || !serviceId}
            onPress={() => {
              setDocumentId(document.id);
              setCertificateUri(undefined);
            }}
            style={[styles.documentRow, { borderColor: selected ? colors.primary : colors.border, opacity: linked || !serviceId ? 0.45 : 1 }]}
          >
            <Ionicons name="document-text-outline" size={18} color={colors.primary} />
            <Text style={[styles.optionText, { color: colors.foreground }]}>{document.title} · {t.work.certificateStatus(document.status)}</Text>
            {linked ? <Text style={[styles.help, { color: colors.mutedForeground }]}>{t.work.alreadyLinked}</Text> : selected ? <Feather name="check-circle" size={17} color={colors.success} /> : null}
          </Pressable>
        );
      })}
      <Pressable
        accessibilityRole="button"
        testID="add-service-certificate"
        onPress={() => void addCertificate()}
        style={[styles.documentRow, { borderColor: certificateUri ? colors.success : colors.border }]}
      >
        <Ionicons name="camera-outline" size={18} color={colors.primary} />
        <Text style={[styles.optionText, { color: colors.foreground }]}>
          {certificateUri ? t.work.newCertificateSelected : t.work.photographNewCertificate}
        </Text>
        {certificateUri ? <Feather name="check-circle" size={17} color={colors.success} /> : null}
      </Pressable>

      {error ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        testID="submit-add-service"
        onPress={() => void submit()}
        disabled={submitting || !serviceId || (!documentId && !certificateUri)}
        style={[styles.submit, { backgroundColor: serviceId && (documentId || certificateUri) && !submitting ? colors.primary : colors.muted }]}
      >
        <Text style={[styles.submitText, { color: serviceId && (documentId || certificateUri) && !submitting ? colors.primaryForeground : colors.mutedForeground }]}>
          {submitting ? t.work.submitting : t.work.submitServiceForReview}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  heading: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  subheading: { fontFamily: 'Inter_700Bold', fontSize: 15, marginTop: 10 },
  help: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 },
  serviceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 13, padding: 12 },
  serviceCopy: { flex: 1, gap: 3 },
  serviceName: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  reviewNote: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontFamily: 'Inter_400Regular', fontSize: 13 },
  options: { gap: 7 },
  option: { minHeight: 42, borderWidth: 1, borderRadius: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  optionText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12 },
  documentRow: { minHeight: 43, borderWidth: 1, borderRadius: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 18 },
  submit: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  submitText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});
