import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import type { Job } from '@/constants/jobs';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { Timeline, type TimelineStep } from '@/components/ui/Timeline';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** Spec 12 — the on-site inspection, tracked against the rest of the job. */
export function Diagnosis({ job, onBack }: { job: Job; onBack?: () => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  const complete = job.status === 'DIAGNOSIS_COMPLETE';

  const steps: TimelineStep[] = [
    { label: t.job.technicianArrived, state: 'done' },
    { label: t.job.stages.diagnosisInProgress, state: complete ? 'done' : 'active' },
    { label: t.job.stages.repairQuote, state: complete ? 'active' : 'pending' },
    { label: t.job.stages.yourApproval, state: 'pending' },
    { label: t.job.stages.repair, state: 'pending' },
    { label: t.job.stages.completion, state: 'pending' },
  ];

  return (
    <StageScreen
      eyebrow={t.job.stages.diagnosisEyebrow}
      title={complete ? t.job.diagnosisCompleted : t.job.stages.diagnosingTitle}
      subtitle={
        complete
          ? t.job.stages.diagnosisDoneSubtitle
          : t.job.stages.diagnosingSubtitle
      }
      onBack={onBack}
    >
      <SectionCard title={t.job.jobProgress}>
        <Timeline steps={steps} />
      </SectionCard>

      {job.technician ? (
        <SectionCard title={t.job.stages.onSite}>
          <View style={styles.row}>
            <ProfileAvatar
              uri={job.technician.avatarUrl || job.technician.photoUri}
              name={job.technician.name}
              knownInitials={job.technician.initials}
              size={42}
            />
            <View style={styles.copy}>
              <Text style={[styles.name, { color: colors.foreground }]}>{job.technician.name}</Text>
              <Text style={[styles.skill, { color: colors.mutedForeground }]}>{job.technician.skill}</Text>
            </View>
            <Ionicons name="build-outline" size={19} color={colors.primary} />
          </View>
        </SectionCard>
      ) : null}

      <SectionCard title={t.job.stages.reportedProblem}>
        <Text style={[styles.problem, { color: colors.foreground }]}>{job.problem}</Text>
      </SectionCard>
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  initials: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  copy: { flex: 1 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  skill: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  problem: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 },
});
