import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

type Props = {
  onPress?: () => void;
};

export function EmergencyServiceCard({ onPress }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const router = useRouter();

  const handlePress = onPress ?? (() => {
    router.push({ pathname: '/request', params: { service: 'Emergency Service', emergency: 'true' } });
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.home.requestEmergencyA11y}
      testID="emergency-service-button"
      onPress={handlePress}
      style={({ pressed }) => [styles.emergency, { backgroundColor: colors.primary, opacity: pressed ? 0.88 : 1 }]}
    >
      <View style={styles.iconBadge}>
        <Ionicons name="flash" size={18} color={colors.primaryForeground} />
      </View>
      <View style={styles.emergencyCopy}>
        <Text numberOfLines={1} style={[styles.emergencyTitle, { color: colors.primaryForeground }]}>{t.emergencyTitle}</Text>
        <Text numberOfLines={1} style={[styles.emergencyText, { color: colors.secondary }]}>{t.emergencyText}</Text>
      </View>
      <View style={[styles.emergencyButton, { backgroundColor: colors.primaryForeground }]}>
        <Ionicons name="arrow-forward" size={17} color={colors.primary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  emergency: { minHeight: 66, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  iconBadge: { width: 36, height: 36, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  emergencyCopy: { flex: 1, minWidth: 0 },
  emergencyTitle: { fontFamily: 'Inter_700Bold', fontSize: 15.5, letterSpacing: -0.2 },
  emergencyText: { fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 16, marginTop: 2 },
  emergencyButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
