import { Feather } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WorkAvailabilityControl } from '@/components/work/WorkAvailabilityControl';
import { TechnicianServices } from '@/components/work/TechnicianServices';
import { useWork } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';

export function WorkSettings() {
  const colors = useColors();
  const { isAvailable, status } = useWork();

  return (
    <View style={styles.screen}>
      {status === 'verified' ? (
        <WorkAvailabilityControl />
      ) : (
        <View style={[styles.status, { backgroundColor: isAvailable ? colors.successMuted : colors.muted }]}>
          <Feather name={isAvailable ? 'radio' : 'moon'} size={16} color={isAvailable ? colors.success : colors.mutedForeground} />
          <Text style={[styles.statusText, { color: colors.foreground }]}>
            {isAvailable ? 'You are live — jobs can reach you.' : 'You are offline — no jobs will be sent.'}
          </Text>
        </View>
      )}
      <TechnicianServices />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { gap: 18 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 16, padding: 16 },
  statusText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
});
