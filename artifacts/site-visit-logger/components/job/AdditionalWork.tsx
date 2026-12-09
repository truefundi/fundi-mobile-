import React from 'react';
import { StyleSheet, View } from 'react-native';
import { additionalSubtotal, formatBookingFee, formatMoney, getServiceBookingFee, quoteSubtotal, type Job } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { Notice } from '@/components/ui/Notice';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** Spec 15 — extra work found mid-repair. Never charged without approval. */
export function AdditionalWork({
  job,
  onApprove,
  onDecline,
  onBack,
}: {
  job: Job;
  onApprove: () => void;
  onDecline: () => void;
  onBack?: () => void;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  if (!job.additionalWork || !job.quote) return null;

  const original = quoteSubtotal(job.quote);
  const extra = additionalSubtotal(job.additionalWork);
  const extraParts = job.additionalWork.parts.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);

  return (
    <StageScreen
      eyebrow={t.job.stages.actionNeededEyebrow}
      title={t.job.stages.additionalTitle}
      subtitle={t.job.stages.additionalSubtitle}
      onBack={onBack}
      footer={
        <>
          <Button label={t.job.stages.approveExtra(formatMoney(extra))} onPress={onApprove} testID="additional-approve-button" />
          <Button label={t.job.stages.declineAndFinish} variant="danger" onPress={onDecline} testID="additional-decline-button" />
        </>
      }
    >
      <Notice tone="warning" icon="alert-circle" text={job.additionalWork.reason} />

      <SectionCard title={t.job.stages.additionalParts}>
        {job.additionalWork.parts.map((line) => (
          <MoneyRow
            key={line.label}
            label={line.label}
            hint={line.quantity > 1 ? `${line.quantity} × ${formatMoney(line.unitPrice)}` : undefined}
            value={formatMoney(line.quantity * line.unitPrice)}
          />
        ))}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <MoneyRow label={t.job.stages.additionalParts} value={formatMoney(extraParts)} />
        <MoneyRow label={t.job.stages.additionalLabour} value={formatMoney(job.additionalWork.labour)} />
      </SectionCard>

      <SectionCard title={t.job.stages.ifYouApprove}>
        <MoneyRow label={t.job.stages.originalRepair} value={formatMoney(original)} />
        <MoneyRow label={t.job.stages.additionalWork} value={formatMoney(extra)} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <MoneyRow label={t.job.stages.newRepairTotal} value={formatMoney(original + extra)} strong />
        <MoneyRow label={t.job.bookingFeePaid} value={formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service))} credit />
        <MoneyRow label={t.job.stages.remainingBalance} value={formatMoney(Math.max(original + extra - (job.bookingFee?.status === 'PAID' ? job.bookingFee.amount : 0), 0))} strong />
      </SectionCard>

      <Notice tone="success" icon="shield-checkmark" text={t.job.stages.decliningIsFine} />
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  divider: { height: 1, marginVertical: 8 },
});
