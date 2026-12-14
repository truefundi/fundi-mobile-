import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import type { CatalogService } from '@/hooks/useServiceCatalog';
import { useLanguage } from '@/context/LanguageContext';

type Props = {
  service: CatalogService;
  onPress: () => void;
  variant?: 'list' | 'grid';
  testID?: string;
};

const SERVICE_ICON_FALLBACKS: Record<string, keyof typeof MaterialCommunityIcons.glyphMap> = {
  plumbing: 'pipe-wrench',
  electrical: 'flash-outline',
  carpentry: 'hammer',
  painting: 'format-paint',
  'appliance-repair': 'washing-machine',
  'hvac-refrigeration': 'snowflake',
  masonry: 'wall',
  'welding-metalwork': 'fire',
  roofing: 'home-roof',
  locksmith: 'key-outline',
};

function serviceIcon(service: CatalogService): keyof typeof MaterialCommunityIcons.glyphMap {
  const icon = service.icon?.trim().toLowerCase();
  if (icon && icon in MaterialCommunityIcons.glyphMap) {
    return icon as keyof typeof MaterialCommunityIcons.glyphMap;
  }
  return SERVICE_ICON_FALLBACKS[service.slug] ?? 'wrench-outline';
}

export function ServiceCard({ service, onPress, variant = 'list', testID }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const grid = variant === 'grid';
  const description = service.description.trim() || t.booking.catalog.defaultDescription(service.name);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.booking.catalog.requestService(service.name)}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        grid ? styles.gridCard : styles.listCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          opacity: pressed ? 0.76 : 1,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.secondary }, grid && styles.gridIcon]}>
        <MaterialCommunityIcons name={serviceIcon(service)} size={grid ? 23 : 25} color={colors.primary} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
          {service.name}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]} numberOfLines={grid ? 2 : 2}>
          {description}
        </Text>
        {!grid ? (
          <Text style={[styles.category, { color: colors.primary }]} numberOfLines={1}>
            {service.category.name}
          </Text>
        ) : null}
      </View>
      {grid ? (
        <View style={styles.gridAction}>
          <Text style={[styles.actionText, { color: colors.primary }]}>{t.booking.catalog.request}</Text>
          <Feather name="arrow-up-right" size={15} color={colors.primary} />
        </View>
      ) : (
        <Feather name="chevron-right" size={19} color={colors.mutedForeground} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16 },
  listCard: { minHeight: 105, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 13 },
  gridCard: { width: '48.5%', minHeight: 158, padding: 13, justifyContent: 'space-between' },
  icon: { width: 49, height: 49, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  gridIcon: { width: 43, height: 43, borderRadius: 13 },
  copy: { flex: 1 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 14, lineHeight: 19 },
  description: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginTop: 4 },
  category: { fontFamily: 'Inter_600SemiBold', fontSize: 10, marginTop: 6 },
  gridAction: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 9 },
  actionText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
});
