import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import type { Job } from '@/constants/jobs';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { TechnicianCard } from '@/components/ui/TechnicianCard';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** Spec 11 — arrival confirmation, shown briefly before diagnosis starts. */
export function Arrived({ job, onBack }: { job: Job; onBack?: () => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  if (!job.technician) return null;

  return (
    <StageScreen eyebrow={t.job.stages.arrivedEyebrow} title={t.job.stages.arrivedTitle} onBack={onBack}>
      <View style={styles.hero}>
        <View style={[styles.iconRing, { borderColor: colors.successMuted }]}>
          <View style={[styles.iconCore, { backgroundColor: colors.success }]}>
            <Ionicons name="checkmark" size={34} color={colors.primaryForeground} />
          </View>
        </View>
      </View>

      <TechnicianCard requestId={job.id} technician={job.technician} showContacts={job.bookingFee?.status === 'PAID'} compact />

      <SectionCard>
        <Text style={[styles.next, { color: colors.foreground }]}>{t.job.stages.diagnosisSoon}</Text>
        <Text style={[styles.nextText, { color: colors.mutedForeground }]}>
          {t.job.stages.inspectText(job.technician.name.split(' ')[0])}
        </Text>
      </SectionCard>
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 14, paddingVertical: 10 },
  iconRing: { width: 96, height: 96, borderRadius: 48, borderWidth: 8, alignItems: 'center', justifyContent: 'center' },
  iconCore: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  next: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  nextText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20, marginTop: 6 },
});
