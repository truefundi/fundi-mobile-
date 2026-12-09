import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image, StyleSheet, Text, View } from 'react-native';
import { balanceDue, formatBookingFee, formatMoney, getServiceBookingFee, repairTotal, type Job } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag } from '@/i18n';
import { useRequestMediaUri } from '@/hooks/useRequestMediaUri';

/** Spec 16 — the repair is done and the balance is ready to settle. */
export function JobCompleted({ job, onContinue, onBack }: { job: Job; onContinue: () => void; onBack?: () => void }) {
  const colors = useColors();
  const { t, language } = useLanguage();
  const finishedAt = new Date(job.statusSince);
  const photoUri = useRequestMediaUri(job.photoUri ?? '');

  return (
    <StageScreen
      eyebrow={t.job.completedEyebrow}
      title={t.job.jobCompleted}
      onBack={onBack}
      footer={<Button label={t.job.continueToPayment} onPress={onContinue} testID="completed-continue-button" />}
    >
      <View style={styles.hero}>
        <View style={[styles.iconRing, { borderColor: colors.successMuted }]}>
          <View style={[styles.iconCore, { backgroundColor: colors.success }]}>
            <Ionicons name="checkmark" size={38} color={colors.primaryForeground} />
          </View>
        </View>
      </View>

      <SectionCard title={t.job.stages.serviceSummary}>
        <MoneyRow label={t.job.service} value={job.service} />
        <MoneyRow label={t.job.technician} value={job.technician?.name ?? '—'} />
        <MoneyRow
          label={t.job.stages.completed}
          value={finishedAt.toLocaleString(localeTag(language), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        />
        <MoneyRow label={t.job.jobId} value={job.reference} />
      </SectionCard>

      <SectionCard title={t.job.stages.workDone}>
        <Text style={[styles.diagnosis, { color: colors.foreground }]}>{job.quote?.diagnosis}</Text>
        {job.additionalWork ? (
          <Text style={[styles.extra, { color: colors.mutedForeground }]}>
            {job.additionalWorkApproved ? t.job.stages.plusApprovedExtra : t.job.stages.extraDeclined}
            {job.additionalWork.reason}
          </Text>
        ) : null}
      </SectionCard>

      <SectionCard title={t.job.stages.beforeAfter}>
        <View style={styles.photoRow}>
          <View style={styles.photo}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={[styles.photoImage, { borderColor: colors.border }]} />
            ) : (
              <View style={[styles.photoEmpty, { backgroundColor: colors.muted, borderColor: colors.border }]}>
                <Ionicons name="image-outline" size={20} color={colors.mutedForeground} />
              </View>
            )}
            <Text style={[styles.photoLabel, { color: colors.mutedForeground }]}>{t.job.stages.before}</Text>
          </View>
          <View style={styles.photo}>
            <View style={[styles.photoEmpty, { backgroundColor: colors.muted, borderColor: colors.border }]}>
              <Ionicons name="camera-outline" size={20} color={colors.mutedForeground} />
            </View>
            <Text style={[styles.photoLabel, { color: colors.mutedForeground }]}>{t.job.stages.afterTechAdds}</Text>
          </View>
        </View>
      </SectionCard>

      <SectionCard title={t.job.stages.amount}>
        <MoneyRow label={t.job.repairTotal} value={formatMoney(repairTotal(job))} />
        <MoneyRow label={t.job.bookingFeePaid} value={formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service))} credit />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <MoneyRow label={t.job.stages.balanceToSettle} value={formatMoney(balanceDue(job))} strong />
      </SectionCard>
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 6 },
  iconRing: { width: 104, height: 104, borderRadius: 52, borderWidth: 9, alignItems: 'center', justifyContent: 'center' },
  iconCore: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center' },
  diagnosis: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 20 },
  extra: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, marginTop: 8 },
  photoRow: { flexDirection: 'row', gap: 11 },
  photo: { flex: 1, gap: 6 },
  photoImage: { width: '100%', height: 96, borderRadius: 11, borderWidth: 1 },
  photoEmpty: { width: '100%', height: 96, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  photoLabel: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 16 },
  divider: { height: 1, marginVertical: 8 },
});
