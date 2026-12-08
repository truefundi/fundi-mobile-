import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { WorkSettings } from '@/components/work/WorkSettings';
import { WorkLocked } from '@/components/work/WorkLocked';
import { AppHeader } from '@/components/ui/AppHeader';
import { PageHeading } from '@/components/ui/PageHeading';
import {
  ActiveFilterChips,
  KeywordSuggestions,
  ServiceFilterSheet,
  ServiceSearchBar,
} from '@/components/search/ServiceSearch';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatBookingFee } from '@/constants/jobs';
import type { Service } from '@/constants/services';
import { useServiceSearch } from '@/hooks/useServiceSearch';
import { groupOf } from '@/lib/service-search';
import { useWork } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { useTabScreenPadding } from '@/hooks/useTabScreenPadding';

const SCREEN_GUTTER = 20;
const GRID_GAP = 11;

export default function ServicesScreen() {
  const colors = useColors();
  const { isDark } = useTheme();
  const { t } = useLanguage();
  const bottomPadding = useTabScreenPadding();
  const router = useRouter();
  const { width, gutter } = useResponsive();
  const columns = width < 320 ? 1 : 2;
  const cardWidth = Math.floor((Math.min(width, 560) - gutter * 2 - GRID_GAP * (columns - 1)) / columns);
  const { mode, status } = useWork();
  const inWork = mode === 'working';
  const working = inWork && status === 'verified';
  const locked = inWork && status !== 'verified';
  const search = useServiceSearch();
  const { isLoading, refresh } = search;
  const [refreshing, setRefreshing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const displayedServices = search.results;
  const hasQuery = search.query.trim().length > 0;
  // Browsing (no keywords, best-match order): show the services under their groups.
  // Searching or sorting: one flat list in the chosen order.
  const sections: { title: string | null; items: Service[] }[] =
    hasQuery || search.filters.sort !== 'relevance'
      ? [{ title: null, items: displayedServices }]
      : Object.values(
          displayedServices.reduce<Record<string, { title: string; items: Service[] }>>((acc, service) => {
            const group = groupOf(service);
            const key = group.id ?? group.name;
            (acc[key] ??= { title: group.name, items: [] }).items.push(service);
            return acc;
          }, {}),
        );
  const requestService = (service: Service) =>
    router.push({ pathname: '/request', params: { service: service.label, ...(service.id ? { categoryId: service.id } : {}) } });

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 18, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <PageHeading
          eyebrow={inWork ? t.yourWorkEyebrow : t.servicesEyebrow}
          title={inWork ? t.whatYouTakeOn : t.servicesTitle}
          subtitle={inWork ? t.workServicesSubtitle : t.servicesSubtitle}
        />
        {working ? (
          <WorkSettings />
        ) : locked ? (
          <WorkLocked />
        ) : (
          <>
            <View style={styles.searchWrap}>
              <ServiceSearchBar
                value={search.query}
                onChange={search.setQuery}
                filterCount={search.filterCount}
                onOpenFilters={() => setFiltersOpen(true)}
                placeholder={t.searchServicesPlaceholder}
                testID="services-search"
              />
              <ActiveFilterChips filters={search.filters} groups={search.groups} onChange={search.setFilters} />
              {!hasQuery ? <KeywordSuggestions words={search.suggestions} onPick={search.setQuery} /> : null}
            </View>

            {search.isFiltering && displayedServices.length > 0 ? (
              <Text testID="services-result-count" style={[styles.resultCount, { color: colors.mutedForeground }]}>
                {displayedServices.length} of {search.services.length} services
                {hasQuery ? ` for "${search.query.trim()}"` : ''}
              </Text>
            ) : null}

            {isLoading && search.services.length === 0 ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>
                  {t.loadingServices}
                </Text>
              </View>
            ) : displayedServices.length === 0 ? (
              <View style={styles.empty}>
                <EmptyState
                  icon="search"
                  title={search.filterCount ? 'No service matches these filters' : 'No service matches that'}
                  text="Try other words or loosen a filter. You can also describe the problem in a general request."
                  action={{
                    label: search.filterCount ? 'Clear filters' : 'Clear search',
                    onPress: () => (search.filterCount ? search.resetFilters() : search.setQuery('')),
                    testID: 'services-empty-reset',
                  }}
                />
              </View>
            ) : (
              sections.map((section) => {
                const cardBg = isDark ? '#161618' : '#f8fafc';
                const cardBorder = isDark ? '#27272a' : '#e2e8f0';
                const iconBg = isDark ? '#26170a' : '#fff7ed';
                const countBg = isDark ? '#1c1c1e' : '#f1f5f9';
                const ctaBg = isDark ? '#26170a' : '#fff7ed';

                return (
                  <View key={section.title ?? 'all'}>
                    {section.title && sections.length > 1 ? (
                      <View style={styles.groupHeader}>
                        <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                          {section.title.toUpperCase()}
                        </Text>
                        <View style={[styles.groupCount, { backgroundColor: countBg }]}>
                          <Text style={[styles.groupCountText, { color: colors.mutedForeground }]}>
                            {section.items.length}
                          </Text>
                        </View>
                      </View>
                    ) : null}
                    <View style={styles.grid}>
                      {section.items.map((service) => (
                        <Pressable
                          key={service.id || service.slug || service.label}
                          accessibilityRole="button"
                          accessibilityLabel={`Request ${service.label}`}
                          testID={`services-${service.label}`}
                          onPress={() => requestService(service)}
                          style={({ pressed }) => [
                            styles.card,
                            {
                              width: cardWidth,
                              backgroundColor: cardBg,
                              borderColor: pressed ? colors.primary : cardBorder,
                              opacity: pressed ? 0.88 : 1,
                            },
                          ]}
                        >
                          <View style={styles.cardTop}>
                            <View style={[styles.icon, { backgroundColor: iconBg }]}>
                              <MaterialCommunityIcons name={service.icon} size={24} color={colors.primary} />
                            </View>
                            <View style={[styles.cardChevron, { backgroundColor: isDark ? '#232326' : '#ffffff' }]}>
                              <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
                            </View>
                          </View>
                          <View style={styles.cardBody}>
                            <Text style={[styles.label, { color: colors.foreground }]} numberOfLines={2}>
                              {service.label}
                            </Text>
                            <Text style={[styles.fee, { color: colors.mutedForeground }]} numberOfLines={1}>
                              {t.feePrefix} · {formatBookingFee(service.bookingFee)}
                            </Text>
                          </View>
                          <View style={[styles.ctaPill, { backgroundColor: ctaBg }]}>
                            <Text style={[styles.link, { color: colors.primary }]}>{t.selectService}</Text>
                            <Ionicons name="arrow-forward" size={13} color={colors.primary} />
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              })
            )}
            <View
              style={[
                styles.helpCard,
                {
                  backgroundColor: isDark ? '#000000' : colors.primary,
                  borderWidth: isDark ? 1.5 : 0,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text style={[styles.helpKicker, { color: isDark ? colors.primary : colors.secondary }]}>{t.cantFindIt}</Text>
              <Text style={[styles.helpTitle, { color: isDark ? colors.foreground : colors.primaryForeground }]}>{t.tellUsWhatYouNeed}</Text>
              <Text style={[styles.helpText, { color: isDark ? colors.mutedForeground : colors.secondary }]}>
                {t.generalHelpText}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.startARequest}
                testID="general-request-button"
                onPress={() => router.push({ pathname: '/request', params: { service: 'General Maintenance' } })}
                style={({ pressed }) => [
                  styles.helpButton,
                  {
                    backgroundColor: isDark ? '#000000' : colors.primaryForeground,
                    borderWidth: isDark ? 1.5 : 0,
                    borderColor: colors.primary,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text style={[styles.helpButtonText, { color: colors.primary }]}>{t.startARequest}</Text>
                <Ionicons name="arrow-forward" size={16} color={colors.primary} />
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
      <ServiceFilterSheet
        visible={filtersOpen}
        filters={search.filters}
        groups={search.groups}
        countFor={search.countFor}
        onApply={search.setFilters}
        onClose={() => setFiltersOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loadingContainer: { paddingVertical: 48, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { fontFamily: 'Inter_500Medium', fontSize: 14 },
  searchWrap: { marginTop: 18 },
  resultCount: { fontFamily: 'Inter_500Medium', fontSize: 13, marginTop: 16 },
  empty: { marginTop: 22 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 12 },
  groupTitle: { fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 0.9 },
  groupCount: { minWidth: 24, height: 22, borderRadius: 11, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  groupCountText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, marginTop: 4 },
  card: { minHeight: 162, borderRadius: 20, borderWidth: 1, padding: 14, justifyContent: 'space-between' },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardChevron: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardBody: { marginTop: 12 },
  label: { fontFamily: 'Inter_700Bold', fontSize: 15.5, lineHeight: 20, letterSpacing: -0.2 },
  fee: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 16, marginTop: 4 },
  ctaPill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 999, paddingVertical: 7, paddingHorizontal: 12, marginTop: 12, alignSelf: 'flex-start' },
  link: { fontFamily: 'Inter_600SemiBold', fontSize: 12.5 },
  helpCard: { borderRadius: 18, padding: 18, marginTop: 22 },
  helpKicker: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  helpTitle: { fontFamily: 'Inter_700Bold', fontSize: 19, marginTop: 7 },
  helpText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, marginTop: 6, maxWidth: 300 },
  helpButton: { minHeight: 44, borderRadius: 22, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 18, marginTop: 15 },
  helpButtonText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
});
