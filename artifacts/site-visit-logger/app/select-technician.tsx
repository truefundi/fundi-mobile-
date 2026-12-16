import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useTheme } from '@/context/ThemeContext';
import { BackButton } from '@/components/ui/BackButton';
import { PageHeading } from '@/components/ui/PageHeading';
import { reviewsLabel, type MarketplaceTechnician } from '@/constants/technicians';
import { fetchAllPublicTechnicians } from '@/lib/technicians-api';
import {
  previewMatchingTechnicians,
  previewMatchingTechniciansByLocationName,
  rememberRequestRoute,
  type MatchingTechnicianItem,
} from '@/lib/jobs-api';
import { useFundi } from '@/context/FundiContext';
import { useBookTechnician } from '@/hooks/useBookTechnician';
import { Notice } from '@/components/ui/Notice';
import { distanceMeters, formatDistance } from '@/lib/location';
import { getServiceIcon, resolveServiceCategoryId } from '@/lib/categories-api';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { SkeletonCards } from '@/components/ui/Skeleton';
import { useLanguage } from '@/context/LanguageContext';


type SortKey = 'distance' | 'rating' | 'jobs' | 'experience';
type FilterKey = 'near' | 'rated' | 'experienced';

/** "Within 5 km" (straight line). */
const NEAR_METERS = 5000;

const SORTS: Array<{ key: SortKey; icon: keyof typeof Ionicons.glyphMap }> = [
  { key: 'distance', icon: 'navigate-outline' },
  { key: 'rating', icon: 'star-outline' },
  { key: 'jobs', icon: 'checkmark-done-outline' },
  { key: 'experience', icon: 'briefcase-outline' },
];

const FILTERS: Array<{ key: FilterKey }> = [{ key: 'near' }, { key: 'rated' }, { key: 'experienced' }];

/** A card built from the matching answer alone, which has no ratings or finished jobs. */
function technicianFromMatch(match: MatchingTechnicianItem, fallbackService: string): MarketplaceTechnician {
  const services = match.serviceExperiences
    .map((row) => row.category?.name ?? row.customName ?? '')
    .filter(Boolean);
  return {
    id: match.technicianId,
    name: match.fullName,
    service: services[0] ?? fallbackService,
    services,
    rating: null,
    reviewsCount: 0,
    jobsCompleted: 0,
    etaMinutes: 0,
    yearsExperience: match.yearsOfExperience,
    location: undefined,
    isAvailable: true,
    phoneNumber: '',
    avatarUrl: match.profilePictureUrl ?? undefined,
  };
}

export default function SelectTechnicianScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.technicians;
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141416' : '#f8fafc';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const chipBg = isDark ? '#1c1c1e' : '#f1f5f9';
  const chipBorder = isDark ? '#2e2e34' : '#e2e8f0';
  const noneButtonText = isDark ? colors.primary : colors.primaryForeground;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    jobId,
    category,
    service: serviceParam,
    description,
    problem: problemParam,
    location: locationParam,
    address: addressParam,
    latitude: latParam,
    longitude: lngParam,
    categoryId,
  } = useLocalSearchParams<{
    jobId?: string;
    category?: string;
    categoryId?: string;
    service?: string;
    description?: string;
    problem?: string;
    location?: string;
    address?: string;
    latitude?: string;
    longitude?: string;
  }>();
  const { getJob } = useFundi();
  const requestJob = jobId ? getJob(jobId) : undefined;
  // The list only holds technicians who can take the job now; these narrow and order it.
  const [sortBy, setSortBy] = useState<SortKey>('distance');
  const [only, setOnly] = useState<Record<FilterKey, boolean>>({ near: false, rated: false, experienced: false });
  const activeFilters = (Object.keys(only) as FilterKey[]).filter((key) => only[key]);
  const toggleFilter = (key: FilterKey) => setOnly((current) => ({ ...current, [key]: !current[key] }));
  const clearFilters = () => setOnly({ near: false, rated: false, experienced: false });
  const [apiTechnicians, setApiTechnicians] = useState<MarketplaceTechnician[]>([]);
  const [loadingTechs, setLoadingTechs] = useState(true);

  const service = requestJob?.service ?? category ?? serviceParam;
  const problem = requestJob?.problem ?? description ?? problemParam;
  const locationLabel = requestJob?.locationLabel ?? locationParam ?? addressParam;
  const locationLatitude =
    requestJob?.locationLatitude ?? (latParam ? parseFloat(latParam) : undefined);
  const locationLongitude =
    requestJob?.locationLongitude ?? (lngParam ? parseFloat(lngParam) : undefined);

  // The backend only accepts a request for technicians it considers eligible for this job
  // (right service, within range, online). Ask it for that list so the client can't pick
  // someone the request would never reach.
  const categoryHint = requestJob?.serviceCategoryId || categoryId;
  const [onlineMatches, setOnlineMatches] = useState<MatchingTechnicianItem[] | null>(null);
  // Bumped by "No technician available" to ask again.
  const [attempt, setAttempt] = useState(0);
  // Until this answer is in, the list is not known: showing the public list first
  // made cards appear and then vanish once the eligible set arrived.
  const [loadingMatches, setLoadingMatches] = useState(true);
  // Offline technicians can still be sent a request; they have two hours to reply.
  const [offlineMatches, setOfflineMatches] = useState<MatchingTechnicianItem[]>([]);
  // Technicians who work as an approved company: the request goes to the company.
  const [companies, setCompanies] = useState<Map<string, { id: string; name: string }>>(new Map());
  useEffect(() => {
    if (
      !service ||
      (locationLatitude === undefined &&
        locationLongitude === undefined &&
        !locationLabel?.trim())
    ) {
      setOnlineMatches(null);
      setOfflineMatches([]);
      setLoadingMatches(false);
      return;
    }
    let mounted = true;
    setLoadingMatches(true);
    resolveServiceCategoryId(service, categoryHint)
      .then((serviceCategoryId) =>
        locationLatitude !== undefined && locationLongitude !== undefined
          ? previewMatchingTechnicians(
              serviceCategoryId,
              locationLatitude,
              locationLongitude,
              { includeOffline: true },
            )
          : previewMatchingTechniciansByLocationName(
              serviceCategoryId,
              locationLabel!,
            ),
      )
      .then((matches) => {
        if (!mounted) return;
        const offline = (match: MatchingTechnicianItem) => match.availabilityStatus === 'OFFLINE';
        setOnlineMatches(matches.filter((match) => !offline(match)));
        setOfflineMatches(matches.filter(offline));
        setCompanies(
          new Map(
            matches.flatMap((match) => (match.company ? [[match.technicianId, match.company] as const] : [])),
          ),
        );
      })
      .catch((err) => {
        // Fall back to the public list; the chat reports it if routing then fails.
        console.warn('Could not load eligible technicians:', err);
        if (mounted) {
          setOnlineMatches(null);
          setOfflineMatches([]);
        }
      })
      .finally(() => {
        if (mounted) setLoadingMatches(false);
      });
    return () => {
      mounted = false;
    };
  }, [service, categoryHint, locationLatitude, locationLongitude, locationLabel, attempt]);

  useEffect(() => {
    let mounted = true;
    setLoadingTechs(true);
    fetchAllPublicTechnicians()
      .then((techs) => {
        if (!mounted) return;
        setApiTechnicians(techs);
      })
      .catch((err) => {
        console.warn('Could not fetch public technicians:', err);
      })
      .finally(() => {
        if (mounted) setLoadingTechs(false);
      });
    return () => {
      mounted = false;
    };
  }, [attempt]);

  const technicians = useMemo(() => {
    const requestedService = (service ?? '').toLowerCase().trim();
    const matchesService = (tech: MarketplaceTechnician) => {
      if (!requestedService) return true;
      // 1. Direct match in offered services
      const directMatch = tech.services.some((offered) => {
        const offNorm = offered.toLowerCase().trim();
        return (
          offNorm === requestedService ||
          offNorm.includes(requestedService) ||
          requestedService.includes(offNorm)
        );
      });
      if (directMatch) return true;

      // 2. Skill/trade title match (e.g. "HVAC & Appliance Specialist" matches "HVAC & Refrigeration")
      const titleNorm = tech.service.toLowerCase().trim();
      if (titleNorm.includes(requestedService) || requestedService.includes(titleNorm)) {
        return true;
      }

      // 3. Emergency / SOS fallback
      if (requestedService.includes('emergency') || requestedService.includes('sos')) {
        return tech.services.includes('General Maintenance') || tech.services.includes('Home Repair');
      }

      return false;
    };

    const distanceTo = (technician: MarketplaceTechnician) =>
      locationLatitude !== undefined && locationLongitude !== undefined
        ? distanceMeters({ latitude: locationLatitude, longitude: locationLongitude }, technician.location)
        : null;

    // Every technician the API matched gets a card; the public list only adds their
    // ratings and finished jobs. Without that answer, match by service name.
    const publicById = new Map(apiTechnicians.map((tech) => [tech.id, tech]));
    const rows = onlineMatches
      ? onlineMatches.map((match) => {
          const technician =
            publicById.get(match.technicianId) ?? technicianFromMatch(match, service ?? tx.technician);
          return { technician, distance: distanceTo(technician) ?? match.distanceMeters };
        })
      : (() => {
          const direct = apiTechnicians.filter(matchesService);
          const pool = direct.length > 0 ? direct : apiTechnicians;
          return pool.map((technician) => ({ technician, distance: distanceTo(technician) }));
        })();

    const filtered = rows.filter(({ technician, distance }) => {
      if (only.near && (distance === null || distance > NEAR_METERS)) return false;
      if (only.rated && (technician.rating === null || technician.rating < 4 || !technician.reviewsCount)) return false;
      if (only.experienced && technician.yearsExperience < 5) return false;
      return true;
    });

    const byDistance = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
      if (a.distance === null) return b.distance === null ? 0 : 1;
      if (b.distance === null) return -1;
      return a.distance - b.distance;
    };
    return filtered.sort((a, b) => {
      if (sortBy === 'rating') {
        return (
          (b.technician.rating ?? -1) - (a.technician.rating ?? -1) ||
          b.technician.reviewsCount - a.technician.reviewsCount ||
          byDistance(a, b)
        );
      }
      if (sortBy === 'jobs') return b.technician.jobsCompleted - a.technician.jobsCompleted || byDistance(a, b);
      if (sortBy === 'experience') return b.technician.yearsExperience - a.technician.yearsExperience || byDistance(a, b);
      return byDistance(a, b);
    });
  }, [apiTechnicians, onlineMatches, only, locationLatitude, locationLongitude, service, sortBy, tx]);

  const offlineTechnicians = useMemo(
    () =>
      offlineMatches
        .map((match) => ({
          technician: technicianFromMatch(match, service ?? tx.technician),
          distance: match.distanceMeters,
        }))
        .filter(({ technician, distance }) => {
          if (only.near && (distance === null || distance > NEAR_METERS)) return false;
          if (only.rated) return false; // no ratings shown for these
          if (only.experienced && technician.yearsExperience < 5) return false;
          return true;
        })
        .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)),
    [offlineMatches, only, service, tx],
  );

  const loading = loadingTechs || loadingMatches;

  // Booking goes through one shared path so a request is never created twice.
  const { book, booking, error: bookingError } = useBookTechnician();
  const handleSelectTech = (tech: MarketplaceTechnician, offline = false) => {
    // The request goes to their company, or as the two-hour offline request.
    const company = companies.get(tech.id);
    rememberRequestRoute(tech.id, company ? { companyId: company.id } : { offline });
    const requestLocation =
      locationLatitude !== undefined && locationLongitude !== undefined
        ? { latitude: locationLatitude, longitude: locationLongitude }
        : undefined;
    const meters = requestLocation && tech.location ? distanceMeters(requestLocation, tech.location) : null;
    void book({
      requestId: jobId || requestJob?.id,
      technician: tech,
      distanceKm: meters !== null ? Math.round((meters / 1000) * 10) / 10 : undefined,
      service,
      categoryId: categoryHint,
    });
  };

  /** One technician card; offline ones get the two-hour request. */
  const renderCard = (item: MarketplaceTechnician, distance: number | null, offline = false) => {
    const company = companies.get(item.id);
    return (
          <Pressable
            disabled={!item.isAvailable || booking}
            onPress={() => handleSelectTech(item, offline)}
            testID={offline ? `offline-tech-${item.id}` : `tech-card-${item.id}`}
            style={({ pressed }) => [
              styles.card,
              {
                backgroundColor: cardBg,
                borderColor: pressed ? colors.primary : cardBorder,
                opacity: !item.isAvailable ? 0.6 : pressed ? 0.9 : 1,
              },
            ]}
          >
            <View style={styles.cardHeader}>
              <ProfileAvatar
                uri={item.avatarUrl}
                name={item.name}
                size={44}
              />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[styles.techName, { color: colors.foreground }]}>{item.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 }}>
                  <MaterialCommunityIcons
                    name={getServiceIcon(item.service) as any}
                    size={13}
                    color={colors.primary}
                  />
                  <Text style={[styles.techService, { color: colors.mutedForeground }]}>{item.service}</Text>
                </View>
                {company ? (
                  <View style={styles.companyRow} testID={`tech-company-${item.id}`}>
                    <Ionicons name="business-outline" size={12} color={colors.primary} />
                    <Text style={[styles.companyText, { color: colors.primary }]} numberOfLines={1}>
                      {tx.company(company.name)}
                    </Text>
                  </View>
                ) : null}
              </View>
              {offline ? (
                <View style={[styles.statusBadge, { backgroundColor: colors.muted }]}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, fontWeight: '600' }}>{tx.offline}</Text>
                </View>
              ) : (
                <View style={[styles.statusBadge, { backgroundColor: item.isAvailable ? colors.success + '20' : colors.muted }]}>
                  <Text style={{ color: item.isAvailable ? colors.success : colors.mutedForeground, fontSize: 11, fontWeight: '600' }}>
                    {item.isAvailable ? tx.available : tx.busy}
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.metaRow, { borderTopColor: colors.border }]}>
              <View style={styles.metaItem}>
                {offline ? (
                  <Ionicons name="time-outline" size={14} color={colors.mutedForeground} />
                ) : (
                  <Ionicons name="star" size={14} color="#F59E0B" />
                )}
                <Text style={[styles.metaText, { color: colors.foreground }]}>
                  {offline ? tx.repliesWithin2h : reviewsLabel(item.rating, item.reviewsCount)}
                </Text>
              </View>
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={14} color={colors.primary} />
                <Text style={[styles.metaText, { color: colors.foreground }]}>
                  {formatDistance(distance) ?? tx.distanceUnavailable}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tx.viewProfile(item.name)}
                onPress={(e) => {
                  e.stopPropagation();
                  router.push({
                    pathname: `/technician/${item.id}` as any,
                    params: {
                      requestId: jobId || requestJob?.id,
                      service: service || item.service,
                      problem,
                      locationLabel,
                      techName: item.name,
                      techService: item.service,
                      techServices: JSON.stringify(item.services),
                      techRating: item.rating === null ? '' : String(item.rating),
                      techReviewsCount: String(item.reviewsCount),
                      techJobsCompleted: String(item.jobsCompleted),
                      techYearsExperience: String(item.yearsExperience),
                      techAvailable: item.isAvailable ? 'true' : 'false',
                      techAvatarUrl: item.avatarUrl || '',
                      techLocation: item.location ? `${item.location.latitude},${item.location.longitude}` : '',
                    },
                  });
                }}
                style={[styles.profilePill, { backgroundColor: colors.secondary }]}
              >
                <Text style={[styles.profilePillText, { color: colors.primary }]}>{tx.profileLink}</Text>
              </Pressable>
            </View>
          </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 12 : insets.top + 8 }]}>
        {/* Back to the request review (or wherever the list was opened from). */}
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/activity'))} />
        <Text style={[styles.titleTop, { color: colors.foreground }]}>{tx.chooseTitle}</Text>
        <View style={{ width: 34 }} />
      </View>

      <FlatList
        data={loading ? [] : technicians}
        keyExtractor={(item) => item.technician.id}
        // Draw every card in one go instead of adding them in batches.
        initialNumToRender={Math.max(10, technicians.length)}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            {bookingError ? <Notice tone="warning" icon="alert-circle-outline" text={bookingError} /> : null}
            {(service || locationLabel) && (
              <View style={[styles.compactSummary, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                {service ? (
                  <View style={styles.summaryChip}>
                    <MaterialCommunityIcons
                      name={getServiceIcon(service) as any}
                      size={15}
                      color={colors.primary}
                    />
                    <Text numberOfLines={1} style={[styles.summaryChipText, { color: colors.foreground }]}>
                      {service}
                    </Text>
                  </View>
                ) : null}
                {locationLabel ? (
                  <View style={[styles.summaryChip, { flex: 1 }]}>
                    <Ionicons name="location-sharp" size={14} color={colors.primary} />
                    <Text numberOfLines={1} style={[styles.summaryChipMuted, { color: colors.mutedForeground }]}>
                      {locationLabel}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
            <View style={styles.controls}>
              <View style={styles.controlHeaderRow}>
                <Text style={[styles.controlLabel, { color: colors.mutedForeground }]}>{tx.sort}</Text>
                {!loading ? (
                  <Text style={[styles.resultText, { color: colors.mutedForeground }]} testID="tech-result-count">
                    {tx.availableCount(technicians.length)}
                  </Text>
                ) : null}
              </View>
              <View style={styles.filters} accessibilityRole="radiogroup">
                {SORTS.map((option) => {
                  const selected = sortBy === option.key;
                  return (
                    <Pressable
                      key={option.key}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setSortBy(option.key)}
                      testID={`tech-sort-${option.key}`}
                      style={({ pressed }) => [
                        styles.filterChip,
                        {
                          backgroundColor: selected ? colors.primary : chipBg,
                          borderColor: selected ? colors.primary : chipBorder,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Ionicons name={option.icon} size={13} color={selected ? colors.primaryForeground : colors.mutedForeground} />
                      <Text style={[styles.filterText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                        {tx.sorts[option.key]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.controlHeaderRow}>
                <Text style={[styles.controlLabel, { color: colors.mutedForeground }]}>{tx.filter}</Text>
                {activeFilters.length ? (
                  <Pressable accessibilityRole="button" onPress={clearFilters} hitSlop={6} testID="tech-clear-filters">
                    <Text style={[styles.clearText, { color: colors.primary }]}>{tx.clear}</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.filters}>
                {FILTERS.map((option) => {
                  const on = only[option.key];
                  return (
                    <Pressable
                      key={option.key}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      onPress={() => toggleFilter(option.key)}
                      testID={`tech-filter-${option.key}`}
                      style={({ pressed }) => [
                        styles.filterChip,
                        {
                          backgroundColor: on ? colors.primary + '1F' : chipBg,
                          borderColor: on ? colors.primary : chipBorder,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Ionicons
                        name={on ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={on ? colors.primary : colors.mutedForeground}
                      />
                      <Text style={[styles.filterText, { color: on ? colors.primary : colors.foreground }]}>{tx.filters[option.key]}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonCards count={3} label={tx.finding} testID="tech-loading" />
          ) : (
            <View style={styles.empty}>
              {activeFilters.length ? (
                <>
                  <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{tx.noMatchFilters}</Text>
                  <Pressable accessibilityRole="button" onPress={clearFilters} testID="tech-empty-clear">
                    <Text style={[styles.clearText, { color: colors.primary }]}>{tx.clearFilters}</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${tx.noneAvailable}. ${tx.checkAgain}`}
                    onPress={() => setAttempt((current) => current + 1)}
                    testID="tech-none-available"
                    style={({ pressed }) => [
                      styles.noneButton,
                      {
                        backgroundColor: isDark ? '#000000' : colors.primary,
                        borderColor: colors.primary,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="person-remove-outline" size={34} color={noneButtonText} />
                    <Text style={[styles.noneTitle, { color: noneButtonText }]}>{tx.noneAvailable}</Text>
                    <View style={styles.noneRetry}>
                      <Ionicons name="refresh" size={15} color={noneButtonText} />
                      <Text style={[styles.noneRetryText, { color: noneButtonText }]}>{tx.checkAgain}</Text>
                    </View>
                  </Pressable>
                  <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                    {offlineTechnicians.length ? tx.nobodyOnline : tx.noneNearby}
                  </Text>
                </>
              )}
            </View>
          )
        }
        renderItem={({ item: { technician, distance } }) => renderCard(technician, distance)}
        ListFooterComponent={
          !loading && offlineTechnicians.length ? (
            <View style={styles.offlineSection} testID="offline-technicians">
              <Text style={[styles.controlLabel, { color: colors.mutedForeground }]}>{tx.offlineTitle}</Text>
              <Text style={[styles.offlineHint, { color: colors.mutedForeground }]}>
                {tx.offlineHint}
              </Text>
              {offlineTechnicians.map(({ technician, distance }) => (
                <React.Fragment key={technician.id}>{renderCard(technician, distance, true)}</React.Fragment>
              ))}
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  compactSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  summaryChip: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 },
  summaryChipText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  summaryChipMuted: { fontFamily: 'Inter_400Regular', fontSize: 12.5, flexShrink: 1 },
  controlHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  topBar: { paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  titleTop: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 12 },
  listHeader: { gap: 16, marginBottom: 8 },
  controls: { gap: 8 },
  controlLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  resultText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  clearText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  filterText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 24 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  noneButton: { alignSelf: 'stretch', minHeight: 148, borderRadius: 20, borderWidth: 2, padding: 20, gap: 10, alignItems: 'center', justifyContent: 'center' },
  noneTitle: { fontFamily: 'Inter_700Bold', fontSize: 20, textAlign: 'center' },
  noneRetry: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noneRetryText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  prefillBanner: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  prefillBannerTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  prefillIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  prefillTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  prefillSub: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 1 },
  prefillContent: { paddingTop: 8, borderTopWidth: 1, gap: 4 },
  prefillItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  prefillLabel: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  prefillValue: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  techName: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  techService: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10, borderTopWidth: 1 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  profilePill: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  companyRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  companyText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, flexShrink: 1 },
  offlineSection: { gap: 12, marginTop: 20 },
  offlineHint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  profilePillText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
});