import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ServiceCard } from '@/components/catalog/ServiceCard';
import { AppHeader } from '@/components/ui/AppHeader';
import { WorkLocked } from '@/components/work/WorkLocked';
import { WorkSettings } from '@/components/work/WorkSettings';
import { useWork } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';
import { useServiceCatalog } from '@/hooks/useServiceCatalog';

export default function ServicesScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { emergency } = useLocalSearchParams<{ emergency?: string }>();
  const { mode, status } = useWork();
  const inWork = mode === 'working';
  const working = inWork && status === 'verified';
  const locked = inWork && status !== 'verified';
  const emergencyRequest = emergency === 'true';
  const { services, isLoading, error, refresh } = useServiceCatalog(!inWork);
  const [search, setSearch] = useState('');
  const filteredServices = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return services;
    return services.filter((service) =>
      `${service.name} ${service.description} ${service.category.name}`
        .toLowerCase()
        .includes(query),
    );
  }, [search, services]);
  const useTwoColumns = filteredServices.length > 4;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppHeader />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom + 30,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.eyebrow, { color: colors.primary }]}>
          {inWork ? 'YOUR WORK' : 'FIND A FUNDI'}
        </Text>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {inWork ? 'What you take on' : 'What can we fix?'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {inWork
            ? 'Set the work you want and Fundi only sends jobs that fit.'
            : 'Choose a service and tell us what is going on. We will match you with the right technician.'}
        </Text>

        {working ? (
          <WorkSettings />
        ) : locked ? (
          <WorkLocked />
        ) : (
          <>
            {emergencyRequest ? (
              <View style={[styles.emergencyNotice, { backgroundColor: colors.warningMuted }]}>
                <Feather name="clock" size={17} color={colors.warning} />
                <Text style={[styles.noticeText, { color: colors.foreground }]}>
                  Choose the service you need help with now.
                </Text>
              </View>
            ) : null}
            <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="search" size={18} color={colors.mutedForeground} />
              <AppTextInput
                accessibilityLabel="Search services"
                testID="services-search-input"
                value={search}
                onChangeText={setSearch}
                placeholder="Search services"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
              />
              {search ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  onPress={() => setSearch('')}
                >
                  <Feather name="x-circle" size={17} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>

            {isLoading ? (
              <View style={styles.state}>
                <ActivityIndicator color={colors.primary} />
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                  Loading services…
                </Text>
              </View>
            ) : error ? (
              <View style={[styles.messageCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="wifi-off" size={22} color={colors.destructive} />
                <Text style={[styles.messageTitle, { color: colors.foreground }]}>
                  Services aren’t available right now
                </Text>
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>{error}</Text>
                <Pressable
                  accessibilityRole="button"
                  testID="services-retry-button"
                  onPress={() => void refresh()}
                  style={[styles.retryButton, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.retryText, { color: colors.primaryForeground }]}>Try again</Text>
                </Pressable>
              </View>
            ) : filteredServices.length === 0 ? (
              <View style={[styles.messageCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="search" size={22} color={colors.primary} />
                <Text style={[styles.messageTitle, { color: colors.foreground }]}>
                  {search ? 'No matching services' : 'No services available yet'}
                </Text>
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                  {search ? 'Try another search.' : 'Please check back soon.'}
                </Text>
              </View>
            ) : (
              <>
                <Text style={[styles.count, { color: colors.mutedForeground }]}>
                  {filteredServices.length} {filteredServices.length === 1 ? 'service' : 'services'} available
                </Text>
                <View style={[styles.list, useTwoColumns && styles.grid]}>
                  {filteredServices.map((service) => (
                    <ServiceCard
                      key={service.id}
                      service={service}
                      variant={useTwoColumns ? 'grid' : 'list'}
                      testID={`services-${service.id}`}
                      onPress={() =>
                        router.push({
                          pathname: '/request',
                          params: {
                            service: service.name,
                            ...(emergencyRequest ? { emergency: 'true' } : {}),
                          },
                        })
                      }
                    />
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.5, marginBottom: 7 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 29, letterSpacing: -0.8 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, marginTop: 9, maxWidth: 350 },
  emergencyNotice: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 12, padding: 12, marginTop: 20 },
  noticeText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  searchBox: { minHeight: 48, borderRadius: 13, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, marginTop: 22 },
  searchInput: { flex: 1, minHeight: 46, fontFamily: 'Inter_400Regular', fontSize: 14 },
  count: { fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 14 },
  list: { gap: 10, marginTop: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  state: { alignItems: 'center', gap: 10, paddingVertical: 36 },
  stateText: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 8 },
  messageCard: { alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 20, marginTop: 14 },
  messageTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, textAlign: 'center', marginTop: 11 },
  retryButton: { minHeight: 40, borderRadius: 20, paddingHorizontal: 18, justifyContent: 'center', marginTop: 15 },
  retryText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
});
