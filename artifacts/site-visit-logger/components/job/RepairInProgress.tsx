import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMoney, repairTotal, type Job } from '@/constants/jobs';
import { Notice } from '@/components/ui/Notice';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { Timeline, type TimelineStep } from '@/components/ui/Timeline';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** Spec 14 — work underway after the customer approved the quote. */
export function RepairInProgress({ job, onBack }: { job: Job; onBack?: () => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  const approved = job.status === 'QUOTE_APPROVED';

  const steps: TimelineStep[] = [
    { label: t.job.diagnosisCompleted, state: 'done' },
    { label: t.job.stages.repairApproved, state: 'done' },
    { label: t.job.repairInProgress, state: approved ? 'pending' : 'active' },
    { label: t.job.stages.finalInspection, state: 'pending' },
    { label: t.job.jobCompleted, state: 'pending' },
  ];

  return (
    <StageScreen
      eyebrow={t.job.stages.repairEyebrow}
      title={approved ? t.job.stages.repairApproved : t.job.repairInProgress}
      subtitle={
        approved
          ? t.job.stages.repairApprovedSubtitle
          : t.job.stages.repairActiveSubtitle
      }
      onBack={onBack}
    >
      <SectionCard title={t.job.jobProgress}>
        <Timeline steps={steps} />
      </SectionCard>

      <SectionCard title={t.job.stages.approvedWork}>
        <Text style={[styles.diagnosis, { color: colors.foreground }]}>{job.quote?.diagnosis}</Text>
        <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>{t.job.stages.approvedTotal}</Text>
          <Text style={[styles.total, { color: colors.foreground }]}>{formatMoney(repairTotal(job))}</Text>
        </View>
      </SectionCard>

      <Notice tone="info" icon="information-circle-outline" text={t.job.stages.extraNeedsApproval} />
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  diagnosis: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 20 },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, marginTop: 12, paddingTop: 11 },
  totalLabel: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  total: { fontFamily: 'Inter_700Bold', fontSize: 16 },
});
