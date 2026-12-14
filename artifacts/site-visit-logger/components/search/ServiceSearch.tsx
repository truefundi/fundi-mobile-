import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import type { CatalogGroup } from '@/lib/categories-api';
import { vibrate } from '@/lib/haptics';
import {
  DEFAULT_FILTERS,
  FEE_OPTIONS,
  SORT_OPTIONS,
  feeOptionLabel,
  sortOptionLabel,
  type ServiceFilters,
} from '@/lib/service-search';

const NATIVE = Platform.OS !== 'web';

/** Keyword box with a clear button and a filter button that shows how many filters are on. */
export function ServiceSearchBar({
  value,
  onChange,
  filterCount,
  onOpenFilters,
  placeholder,
  testID = 'service-search',
  onFocus,
}: {
  value: string;
  onChange: (text: string) => void;
  filterCount: number;
  onOpenFilters: () => void;
  placeholder?: string;
  testID?: string;
  onFocus?: () => void;
}) {
  const colors = useColors();
  const { isDark } = useTheme();
  const { t } = useLanguage();
  const resolvedPlaceholder = placeholder ?? t.searchHomePlaceholder;
  const [focused, setFocused] = useState(false);
  const active = value.trim().length > 0;
  const barBg = isDark ? '#18181b' : '#f1f5f9';
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: barBg,
          borderColor: focused || active ? colors.primary : 'transparent',
        },
      ]}
    >
      <Feather name="search" size={18} color={focused || active ? colors.primary : colors.mutedForeground} />
      <TextInput
        accessibilityLabel={t.booking.search.searchLabel}
        testID={`${testID}-input`}
        value={value}
        onChangeText={onChange}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => setFocused(false)}
        placeholder={resolvedPlaceholder}
        placeholderTextColor={colors.mutedForeground}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        style={[styles.input, { color: colors.foreground }]}
      />
      {active ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.booking.search.clearSearch}
          testID={`${testID}-clear`}
          onPress={() => onChange('')}
          hitSlop={8}
          style={styles.clear}
        >
          <Feather name="x-circle" size={18} color={colors.mutedForeground} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={filterCount ? t.booking.search.filtersOn(filterCount) : t.booking.search.filters}
        testID={`${testID}-filters`}
        onPress={onOpenFilters}
        style={({ pressed }) => [
          styles.filterBtn,
          { backgroundColor: filterCount ? colors.primary : colors.secondary, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Feather name="sliders" size={16} color={filterCount ? colors.primaryForeground : colors.primary} />
        {filterCount ? (
          <View style={[styles.badge, { backgroundColor: colors.card, borderColor: colors.primary }]}>
            <Text style={[styles.badgeText, { color: colors.primary }]}>{filterCount}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

function Chip({
  label,
  selected,
  subtle,
  leadingIcon,
  onPress,
  onRemove,
  testID,
}: {
  label: string;
  selected?: boolean;
  subtle?: boolean;
  leadingIcon?: keyof typeof Feather.glyphMap;
  onPress?: () => void;
  onRemove?: () => void;
  testID?: string;
}) {
  const colors = useColors();
  const { isDark } = useTheme();
  const { t } = useLanguage();
  const active = Boolean(selected || onRemove);
  const bg = active
    ? colors.primary + '1A'
    : subtle
      ? isDark ? '#18181b' : '#f1f5f9'
      : colors.card;
  const borderColor = active
    ? colors.primary
    : subtle
      ? 'transparent'
      : colors.border;
  const textColor = active
    ? colors.primary
    : subtle
      ? colors.mutedForeground
      : colors.foreground;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      accessibilityLabel={onRemove ? t.booking.search.remove(label) : label}
      testID={testID}
      onPress={onRemove ?? onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: bg,
          borderColor,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {leadingIcon ? <Feather name={leadingIcon} size={12} color={textColor} /> : null}
      <Text style={[styles.chipText, subtle && styles.chipTextSubtle, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
      {onRemove ? <Feather name="x" size={13} color={colors.primary} /> : null}
    </Pressable>
  );
}

/** The filters that are on, each removable with a tap, plus "Clear all". */
export function ActiveFilterChips({
  filters,
  groups,
  onChange,
}: {
  filters: ServiceFilters;
  groups: CatalogGroup[];
  onChange: (next: ServiceFilters) => void;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const chips: { key: string; label: string; next: ServiceFilters }[] = [];
  for (const id of filters.groupIds) {
    chips.push({
      key: `g-${id}`,
      label: groups.find((group) => group.id === id)?.name ?? t.booking.search.group,
      next: { ...filters, groupIds: filters.groupIds.filter((other) => other !== id) },
    });
  }
  if (filters.maxFee !== null) {
    chips.push({
      key: 'fee',
      label: feeOptionLabel(filters.maxFee),
      next: { ...filters, maxFee: null },
    });
  }
  if (filters.sort !== 'relevance') {
    chips.push({
      key: 'sort',
      label: sortOptionLabel(filters.sort),
      next: { ...filters, sort: 'relevance' },
    });
  }
  if (chips.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} style={styles.chipScroll}>
      {chips.map((chip) => (
        <Chip key={chip.key} label={chip.label} onRemove={() => onChange(chip.next)} testID={`active-filter-${chip.key}`} />
      ))}
      <Pressable onPress={() => onChange(DEFAULT_FILTERS)} hitSlop={6} style={styles.clearAll} testID="active-filter-clear">
        <Text style={[styles.clearAllText, { color: colors.mutedForeground }]}>{t.clearAll}</Text>
      </Pressable>
    </ScrollView>
  );
}

/** One-tap keyword searches drawn from the catalog. */
export function KeywordSuggestions({ words, onPick }: { words: string[]; onPick: (word: string) => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  if (words.length === 0) return null;
  return (
    <View style={styles.suggestBlock}>
      <Text style={[styles.suggestTitle, { color: colors.mutedForeground }]}>{t.trySearching}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollRow} contentContainerStyle={styles.scrollRowContent}>
        {words.map((word) => (
          <Chip key={word} label={word} subtle leadingIcon="search" onPress={() => onPick(word)} testID={`keyword-${word}`} />
        ))}
      </ScrollView>
    </View>
  );
}

/** Bottom sheet for service group, booking fee and sort. Nothing applies until "Show". */
export function ServiceFilterSheet({
  visible,
  filters,
  groups,
  countFor,
  onApply,
  onClose,
}: {
  visible: boolean;
  filters: ServiceFilters;
  groups: CatalogGroup[];
  countFor: (filters: ServiceFilters) => number;
  onApply: (filters: ServiceFilters) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.search;
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(filters);
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setDraft(filters);
      setMounted(true);
      Animated.spring(progress, { toValue: 1, friction: 9, tension: 70, useNativeDriver: NATIVE }).start();
    } else if (mounted) {
      Animated.timing(progress, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE }).start(() =>
        setMounted(false),
      );
    }
    // Only open/close drives this; the draft is reset from the latest filters on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!mounted) return null;

  const toggleGroup = (id: string) => {
    void vibrate();
    setDraft((current) => ({
      ...current,
      groupIds: current.groupIds.includes(id) ? current.groupIds.filter((other) => other !== id) : [...current.groupIds, id],
    }));
  };
  const count = countFor(draft);

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={tx.closeFilters} />
      </Animated.View>
      <Animated.View
        testID="service-filter-sheet"
        style={[
          styles.sheet,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
            transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [480, 0] }) }],
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.border }]} />
        <View style={styles.sheetHeader}>
          <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{tx.filters}</Text>
          <Pressable onPress={() => setDraft(DEFAULT_FILTERS)} hitSlop={8} testID="filters-reset">
            <Text style={[styles.reset, { color: colors.primary }]}>{tx.reset}</Text>
          </Pressable>
        </View>

        <ScrollView style={styles.sheetBody} showsVerticalScrollIndicator={false}>
          {groups.length > 0 ? (
            <>
              <Text style={[styles.sectionLabel, { color: colors.foreground }]}>{tx.serviceGroup}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollRow} contentContainerStyle={styles.scrollRowContent}>
                <Chip
                  label={tx.all}
                  selected={draft.groupIds.length === 0}
                  onPress={() => setDraft((current) => ({ ...current, groupIds: [] }))}
                  testID="filter-group-all"
                />
                {groups.map((group) => (
                  <Chip
                    key={group.id}
                    label={group.name}
                    selected={draft.groupIds.includes(group.id)}
                    onPress={() => toggleGroup(group.id)}
                    testID={`filter-group-${group.id}`}
                  />
                ))}
              </ScrollView>
            </>
          ) : null}

          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>{tx.bookingFee}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollRow} contentContainerStyle={styles.scrollRowContent}>
            {FEE_OPTIONS.map((option) => (
              <Chip
                key={option.value ?? 'any'}
                label={feeOptionLabel(option.value)}
                selected={draft.maxFee === option.value}
                onPress={() => setDraft((current) => ({ ...current, maxFee: option.value }))}
                testID={`filter-fee-${option.value ?? 'any'}`}
              />
            ))}
          </ScrollView>

          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>{tx.sortBy}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollRow} contentContainerStyle={styles.scrollRowContent}>
            {SORT_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={sortOptionLabel(option.value)}
                selected={draft.sort === option.value}
                onPress={() => setDraft((current) => ({ ...current, sort: option.value }))}
                testID={`filter-sort-${option.value}`}
              />
            ))}
          </ScrollView>
        </ScrollView>

        <Button
          label={count === 0 ? tx.noMatch : tx.showCount(count)}
          disabled={count === 0}
          onPress={() => {
            onApply(draft);
            onClose();
          }}
          testID="filters-apply"
          style={styles.apply}
        />
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 52, borderRadius: 999, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 18, paddingRight: 7 },
  input: {
    flex: 1,
    minWidth: 0,
    fontFamily: 'Inter_500Medium',
    fontSize: 15,
    minHeight: 48,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
  },
  clear: { padding: 4 },
  filterBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  chipScroll: { marginTop: 10, flexGrow: 0 },
  chipRow: { gap: 8, alignItems: 'center', paddingRight: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, height: 34 },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, maxWidth: 180 },
  chipTextSubtle: { fontFamily: 'Inter_500Medium', fontSize: 12.5 },
  clearAll: { paddingHorizontal: 6, height: 34, justifyContent: 'center' },
  clearAllText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, textDecorationLine: 'underline' },
  suggestBlock: { marginTop: 12 },
  suggestTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginBottom: 8, letterSpacing: 0.2 },
  // One row that scrolls sideways, so long labels never stack the list into many lines.
  // It bleeds to the screen edges so chips scroll out of view rather than being cut at the padding.
  scrollRow: { flexGrow: 0, marginHorizontal: -20 },
  scrollRowContent: { gap: 8, paddingHorizontal: 20, paddingVertical: 2 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '85%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  sheetTitle: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  reset: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  sheetBody: { flexGrow: 0 },
  sectionLabel: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 18, marginBottom: 10 },
  apply: { marginTop: 20 },
});
