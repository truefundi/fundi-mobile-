import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { formatBookingFee, getServiceBookingFee, type Job } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { TechnicianCard } from '@/components/ui/TechnicianCard';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** Shows the technician the customer selected from the local marketplace. */
export function TechnicianFound({
  job,
  onContinue,
  onCancel,
  onBack,
}: {
  job: Job;
  onContinue: () => void;
  onCancel: () => void;
  onBack?: () => void;
}) {
  const { t } = useLanguage();
  if (!job.technician) return null;
  const bookingAmount = job.bookingFee?.amount ?? getServiceBookingFee(job.service);

  return (
    <StageScreen
      eyebrow={t.job.stages.technicianFoundEyebrow}
      title={t.job.stages.technicianReady}
      subtitle={t.job.stages.technicianReadySubtitle}
      onBack={onBack}
      footer={
        <>
          <Button label={t.job.stages.continueToBookingFee} onPress={onContinue} testID="offer-continue-button" />
          <Button label={t.job.cancelRequest} variant="outline" onPress={onCancel} testID="offer-cancel-button" />
        </>
      }
    >
      <TechnicianCard requestId={job.id} technician={job.technician} caption={t.job.stages.selectedForRequest} />

      <SectionCard title={t.job.stages.whatHappensNext}>
        <Step
          icon="card-outline"
          title={t.job.payServiceBookingFee}
          text={t.job.stages.feeConfirmsBooking(formatBookingFee(bookingAmount))}
        />
        <Step icon="chatbubble-ellipses-outline" title={t.job.stages.continueInChat} text={t.job.stages.continueInChatText} last />
      </SectionCard>

      <Notice tone="info" icon="information-circle-outline" text={t.job.stages.nothingCharged} />
    </StageScreen>
  );
}

function Step({ icon, title, text, last }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; last?: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.step, !last && { borderBottomColor: colors.border, borderBottomWidth: 1 }]}>
      <View style={[styles.stepIcon, { backgroundColor: colors.secondary }]}>
        <Ionicons name={icon} size={17} color={colors.primary} />
      </View>
      <View style={styles.stepCopy}>
        <Text style={[styles.stepTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.stepText, { color: colors.mutedForeground }]}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12, paddingVertical: 11 },
  stepIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  stepCopy: { flex: 1 },
  stepTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  stepText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, marginTop: 2 },
});
