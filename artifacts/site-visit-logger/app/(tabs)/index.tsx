import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { isClosed } from '@/constants/jobs';
import type { Service } from '@/constants/services';
import { ActiveFilterChips, ServiceFilterSheet, ServiceSearchBar } from '@/components/search/ServiceSearch';
import { useServiceSearch } from '@/hooks/useServiceSearch';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { SwipeToDismiss } from '@/components/ui/SwipeToDismiss';
import { WorkHome } from '@/components/work/WorkHome';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag } from '@/i18n';
import { useFloatingActionVisibility } from '@/hooks/useFloatingActionVisibility';
import { useTabScreenPadding } from '@/hooks/useTabScreenPadding';
import { useAuth } from '@/context/AuthContext';
import { useFundi } from '@/context/FundiContext';
import { useWork } from '@/context/WorkContext';
import { isWorkVerified } from '@/constants/work';
import { EmergencyServiceCard } from '@/components/home/EmergencyServiceCard';
import { useAds } from '@/context/AdsContext';
import { AdsCarousel } from '@/components/home/AdsCarousel';
import { ActionDeck } from '@/components/home/ActionDeck';
import { useDismissedCards } from '@/hooks/useDismissedCards';
import { jobStep, newestJobFirst, summarizeClientJob } from '@/lib/job-summary';
import { openClientJob } from '@/lib/checkout-nav';
import { SkeletonBanner } from '@/components/ui/Skeleton';

const SCREEN_GUTTER = 20;
const GRID_GAP = 10;
/** Below this content width three cards get too narrow for their labels. */
const THREE_COLUMN_MIN = 330;
/** Home shows the first six services; the rest are one tap away, or one search. */
const HOME_SERVICE_COUNT = 6;

export interface HomeScreenProps {
  /** Explicitly toggle hiding the AI Chatbot button */
  hideBot?: boolean;
  /** Explicitly toggle hiding the emergency SOS button */
  hideSos?: boolean;
  /** Hide both floating action buttons */
  hideFloatingActions?: boolean;
  /** Custom handler for AI Chatbot press */
  onPressBot?: () => void;
  /** Custom handler for emergency SOS press */
  onPressSos?: () => void;
}

export default function HomeScreen({
  hideBot,
  hideSos,
  hideFloatingActions,
  onPressBot,
  onPressSos,
}: HomeScreenProps = {}) {
  const colors = useColors();
  const { t, language } = useLanguage();
  const bottomPadding = useTabScreenPadding();
  // Card widths are computed from the real screen width rather than percentages,
  // which overflowed once the gaps were added and broke the grid on most phones.
  const { contentWidth, gutter } = useResponsive();
  const columns = contentWidth >= THREE_COLUMN_MIN ? 3 : 2;
  const cardWidth = Math.floor((contentWidth - GRID_GAP * (columns - 1)) / columns);
  const router = useRouter();
  const { jobs, refreshJobs } = useFundi();
  // Requests move on elsewhere (a technician accepts, a payment is confirmed,
  // a job is cancelled from its chat): show where each one is now.
  useFocusEffect(
    useCallback(() => {
      void refreshJobs();
    }, [refreshJobs]),
  );
  const { mode, status, setMode, mine } = useWork();
  const { account } = useAuth();
  const deckCards = useDismissedCards(account?.id);
  // Approved, but the account is still in hiring mode: offer the switch to working.
  const canStartWorking = mode === 'hiring' && isWorkVerified(status) && account?.role !== 'TECHNICIAN';
  const [switchError, setSwitchError] = useState<string | null>(null);
  // The "still working" card comes back when any of those jobs moves.
  const openWorkStep = mine.map((job) => `${job.id}:${jobStep(job)}`).sort().join(',');
  // Only a verified worker has full technician access; for unapproved users Home is the application/review flow.
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const unapprovedWorker = mode === 'working' && !isWorkVerified(status);
  const searchingJobs = mode === 'working' && isWorkVerified(status);
  const [jobQuery, setJobQuery] = useState('');
  const search = useServiceSearch();
  const [filtersOpen, setFiltersOpen] = useState(false);

  const { activeJob, needsYou, inProgress, recent } = useMemo(() => {
    const ongoing = jobs
      .map((job) => ({ job, summary: summarizeClientJob(job) }))
      .filter((row) => row.summary.ongoing)
      .sort((a, b) => newestJobFirst(a.job, b.job));
    const shown = ongoing.filter((row) => !deckCards.isDismissed(row.job));
    const open = jobs.filter(
      (job) => !isClosed(job.status) && !deckCards.isDismissed(job),
    );
    return {
      activeJob: open[0],
      // Requests waiting on the client, newest first: the deck on Home.
      needsYou: shown.filter((row) => row.summary.yourTurn),
      // The ones moving along without them.
      inProgress: shown.filter((row) => !row.summary.yourTurn),
      recent: jobs.filter((job) => job.status === 'COMPLETED').slice(0, 3),
    };
  }, [jobs, deckCards.isDismissed]);
  const featuredServices = search.services.slice(0, HOME_SERVICE_COUNT);
  const useTwoServiceColumns = featuredServices.length > 4;

  const isSearching = search.isFiltering;
  const hasQuery = search.query.trim().length > 0;
  // A search or filter looks through every service, not just the six on show.
  const shownServices = isSearching ? search.results : search.services.slice(0, HOME_SERVICE_COUNT);

  // Compute visibility based on mode, active job state, search input, and explicit overrides
  const { hideSos: computedHideSos } = useFloatingActionVisibility({
    hideAll: hideFloatingActions,
    hideBot,
    hideSos,
    mode,
    isSearching,
    activeJob,
  });

  const requestService = (service: Service | string) => {
    const name = typeof service === 'string' ? service : service.label;
    const categoryId = typeof service === 'string' ? undefined : service.id;
    router.push({ pathname: '/request', params: { service: name, ...(categoryId ? { categoryId } : {}) } });
  };

  // Get the Ads if available
  const { ads, isLoading } = useAds();

  if (unapprovedWorker) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <AppHeader />
        <KeyboardAwareScrollViewCompat
          ref={scrollRef}
          contentContainerStyle={[
            styles.safeArea,
            { paddingHorizontal: gutter, paddingTop: 12, paddingBottom: bottomPadding },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <WorkHome query="" onScrollTop={() => scrollRef.current?.scrollTo({ y: 0, animated: true })} />
        </KeyboardAwareScrollViewCompat>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />

      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[styles.safeArea, { paddingHorizontal: gutter, paddingBottom: bottomPadding }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {searchingJobs ? (
          <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="search" size={19} color={colors.mutedForeground} />
            <TextInput
              accessibilityLabel={t.home.searchJobsA11y}
              testID="home-job-search-input"
              value={jobQuery}
              onChangeText={setJobQuery}
              placeholder={t.searchJobsPlaceholder}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
            />
          </View>
        ) : (
          <>
            <View style={styles.searchRow}>
              <View style={styles.searchFlex}>
                <ServiceSearchBar
                  value={search.query}
                  onChange={search.setQuery}
                  filterCount={search.filterCount}
                  onOpenFilters={() => setFiltersOpen(true)}
                  testID="home-search"
                />
              </View>
              {!hideBot && !hideFloatingActions ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t.home.askAssistantA11y}
                  testID="home-ai-assistant-button"
                  onPress={onPressBot ?? (() => router.push('/chatbot'))}
                  style={({ pressed }) => [
                    styles.aiButton,
                    {
                      backgroundColor: colors.primary + '1A',
                      borderColor: colors.primary + '55',
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Ionicons name="sparkles" size={20} color={colors.primary} />
                </Pressable>
              ) : null}
            </View>
            <ActiveFilterChips filters={search.filters} groups={search.groups} onChange={search.setFilters} />
          </>
        )}
        {mode === 'working' ? (
          <WorkHome query={jobQuery} />
        ) : (
          <>
            {mine.length > 0 && !deckCards.isCardDismissed('open-work', openWorkStep) ? (
              <SwipeToDismiss
                key={openWorkStep}
                label={t.home.removeCard}
                onDismiss={() => deckCards.dismissCard('open-work', openWorkStep)}
              >
              {(wasDragged) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.home.backToJobsA11y}
                testID="home-open-work-button"
                onPress={() => {
                  if (wasDragged()) return;
                  setSwitchError(null);
                  setMode('working').catch((error: unknown) =>
                    setSwitchError(error instanceof Error ? error.message : t.home.couldNotSwitchToWorking),
                  );
                }}
                style={({ pressed }) => [styles.activeCard, { backgroundColor: colors.card, borderColor: colors.warning, opacity: pressed ? 0.8 : 1 }]}
              >
                <Ionicons name="alert-circle" size={26} color={colors.warning} />
                <View style={styles.activeCopy}>
                  <Text style={[styles.activeKicker, { color: colors.warning }]}>{t.home.stillWorkingKicker}</Text>
                  <Text style={[styles.activeTitle, { color: colors.foreground }]}>
                    {t.home.openTechnicianJobs(mine.length)}
                  </Text>
                  <Text style={[styles.approvedHint, { color: switchError ? colors.destructive : colors.mutedForeground }]}>
                    {switchError ?? t.home.hireWhileWorking}
                  </Text>
                </View>
                <View style={[styles.activeOpen, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.activeOpenText, { color: colors.primary }]}>{t.tabJobs}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                </View>
              </Pressable>
              )}
              </SwipeToDismiss>
            ) : null}
            {canStartWorking && !deckCards.isCardDismissed('application', status) ? (
              <SwipeToDismiss
                key={status}
                label={t.home.removeCard}
                onDismiss={() => deckCards.dismissCard('application', status)}
              >
              {(wasDragged) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.home.startWorkingA11y}
                testID="home-start-working-button"
                onPress={() => {
                  if (wasDragged()) return;
                  setSwitchError(null);
                  setMode('working').catch((error: unknown) =>
                    setSwitchError(error instanceof Error ? error.message : t.home.couldNotSwitchToWorking),
                  );
                }}
                style={({ pressed }) => [styles.activeCard, { backgroundColor: colors.card, borderColor: colors.success, opacity: pressed ? 0.8 : 1 }]}
              >
                <View style={styles.activeCopy}>
                  <Text style={[styles.activeKicker, { color: colors.success }]}>{t.home.applicationApprovedKicker}</Text>
                  <Text style={[styles.activeTitle, { color: colors.foreground }]}>{t.home.canNowTakeJobs}</Text>
                  <Text style={[styles.approvedHint, { color: switchError ? colors.destructive : colors.mutedForeground }]}>
                    {switchError ?? t.home.switchToWorkingHint}
                  </Text>
                </View>
                <View style={[styles.activeOpen, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.activeOpenText, { color: colors.primary }]}>{t.home.start}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                </View>
              </Pressable>
              )}
              </SwipeToDismiss>
            ) : null}
            <ActionDeck items={needsYou} onOpen={(job) => openClientJob(router, job)} onDismiss={deckCards.dismissJobs} />
            <ActionDeck
              kind="inProgress"
              items={inProgress}
              onOpen={(job) => openClientJob(router, job)}
              onDismiss={deckCards.dismissJobs}
            />

              {isSearching ? null : (
                <>
                  {isLoading ? (
                    <SkeletonBanner label={t.home.loadingOffers} testID="ads-loading" />
                  ) : ads && ads.length > 0 ? (
                    <AdsCarousel ads={ads} />
                  ) : null}
                  {!computedHideSos ? <EmergencyServiceCard onPress={onPressSos} /> : null}
                </>
              )}

            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]} numberOfLines={1}>
                {hasQuery
                  ? t.home.resultsFor(search.query.trim())
                  : isSearching
                    ? t.home.serviceCount(shownServices.length)
                    : t.whatServiceDoYouNeed}
              </Text>
              <Pressable onPress={() => router.navigate('/services')} testID="see-all-services-button" hitSlop={10}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>{t.seeAll}</Text>
              </Pressable>
            </View>
            {shownServices.length === 0 ? (
              <EmptyState
                icon="search"
                title={search.filterCount ? t.noServiceMatchesFilters : t.noServiceMatchesThat}
                text={
                  search.filterCount
                    ? t.home.noMatchFiltersText
                    : t.home.noMatchText
                }
                action={{ label: t.startGeneralRequest, onPress: () => requestService('General Maintenance'), testID: 'home-search-general-request' }}
              />
            ) : (
              <View style={styles.categoryGrid}>
                {shownServices.map((service) => (
                  <ServiceCard key={service.id || service.slug || service.label} service={service} width={cardWidth} onPress={() => requestService(service)} />
                ))}
              </View>
            )}

            {isSearching ? null : (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t.recentServices}</Text>
                  <Pressable onPress={() => router.navigate('/activity')} testID="see-all-activity-button" hitSlop={10}>
                    <Text style={[styles.seeAll, { color: colors.primary }]}>{t.viewAll}</Text>
                  </Pressable>
                </View>
                <View style={styles.recentList}>
                  {recent.length === 0 ? (
                    <View style={[styles.recentEmpty, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <View style={[styles.recentIcon, { backgroundColor: colors.muted }]}>
                        <Feather name="clock" size={18} color={colors.mutedForeground} />
                      </View>
                      <Text style={[styles.recentEmptyText, { color: colors.mutedForeground }]}>
                        {t.recentEmptyText}
                      </Text>
                    </View>
                  ) : (
                    recent.map((job) => (
                      <Pressable
                        key={job.id}
                        accessibilityRole="button"
                        accessibilityLabel={t.home.openServiceA11y(job.service)}
                        testID={`home-recent-${job.reference}`}
                        onPress={() => router.push(`/job/${job.id}`)}
                        style={({ pressed }) => [styles.recentCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.75 : 1 }]}
                      >
                        <View style={[styles.recentIcon, { backgroundColor: colors.secondary }]}>
                          <MaterialCommunityIcons name="wrench-outline" size={20} color={colors.primary} />
                        </View>
                        <View style={styles.recentCopy}>
                          <Text style={[styles.recentTitle, { color: colors.foreground }]} numberOfLines={1}>{job.service}</Text>
                          <Text style={[styles.recentMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                            {job.technician?.name ?? t.home.unmatched} · {t.completed}
                          </Text>
                        </View>
                        <View style={styles.recentDate}>
                          <Text style={[styles.recentMeta, { color: colors.mutedForeground }]}>
                            {new Date(job.completedAt ?? job.createdAt).toLocaleDateString(localeTag(language), { month: 'short', day: 'numeric' })}
                          </Text>
                        </View>
                      </Pressable>
                    ))
                  )}
                </View>
              </>
            )}
          </>
        )}
      </KeyboardAwareScrollViewCompat>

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

function ServiceCard({ service, width, onPress }: { service: Service; width: number; onPress: () => void }) {
  const colors = useColors();
  const { isDark } = useTheme();
  const cardBg = isDark ? '#161618' : '#f8fafc';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const iconBg = isDark ? '#26170a' : '#fff7ed';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Request ${service.label}`}
      testID={`service-${service.label}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.categoryCard,
        {
          width,
          backgroundColor: cardBg,
          borderColor: pressed ? colors.primary : cardBorder,
          opacity: pressed ? 0.86 : 1,
        },
      ]}
    >
      <View style={[styles.categoryIcon, { backgroundColor: iconBg }]}>
        <MaterialCommunityIcons name={service.icon} size={22} color={colors.primary} />
      </View>
      <Text style={[styles.categoryLabel, { color: colors.foreground }]} numberOfLines={2}>{service.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  safeArea: { paddingHorizontal: SCREEN_GUTTER, gap: 15, paddingTop: 14 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchFlex: { flex: 1, minWidth: 0 },
  aiButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  searchBar: { minHeight: 52, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 6 },
  // minWidth 0 lets the field shrink; otherwise it pushes the buttons off-screen.
  searchInput: { flex: 1, minWidth: 0, fontFamily: 'Inter_500Medium', fontSize: 14, minHeight: 48 },
  searchText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14 },
  emergency: { minHeight: 112, borderRadius: 18, padding: 17, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  emergencyCopy: { flex: 1 },
  emergencyKicker: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  emergencyTitle: { fontFamily: 'Inter_700Bold', fontSize: 19, marginTop: 6 },
  emergencyText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginTop: 5 },
  emergencyButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 2 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.25, flexShrink: 1 },
  seeAll: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  // No fixed height: a card grows with its label (large system font sizes
  // included), and the row stretches its neighbours to match.
  categoryCard: { minHeight: 100, borderWidth: 1, borderRadius: 16, padding: 12, justifyContent: 'space-between' },
  categoryIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  categoryLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12.5, lineHeight: 16, marginTop: 10 },
  recentList: { gap: 10 },
  recentCard: { minHeight: 68, borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  recentIcon: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  recentCopy: { flex: 1 },
  recentTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  recentMeta: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 4 },
  recentDate: { alignItems: 'flex-end' },
  recentEmpty: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 14 },
  recentEmptyText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  activeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderRadius: 14, padding: 14 },
  activeCopy: { flex: 1 },
  approvedHint: { fontFamily: 'Inter_500Medium', fontSize: 13, marginTop: 4 },
  activeKicker: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  activeTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, marginTop: 5 },
  activeOpen: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 16, paddingLeft: 12, paddingRight: 8, paddingVertical: 7 },
  activeOpenText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});


