import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { balanceDue, formatBookingFee, formatMoney, getServiceBookingFee, quoteSubtotal, type Job } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { Notice } from '@/components/ui/Notice';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** Spec 13 — the repair quote the customer must approve before work begins. */
export function RepairQuote({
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
  if (!job.quote) return null;

  const partsTotal = job.quote.parts.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const total = quoteSubtotal(job.quote);
  const remaining = balanceDue(job);

  return (
    <StageScreen
      eyebrow={t.job.stages.repairQuoteEyebrow}
      title={t.job.stages.repairQuote}
      subtitle={t.job.stages.quoteSubtitle}
      onBack={onBack}
      footer={
        <>
          <Button label={t.job.stages.approveRepair(formatMoney(remaining))} onPress={onApprove} testID="quote-approve-button" />
          <Button label={t.job.stages.declineQuote} variant="danger" onPress={onDecline} testID="quote-decline-button" />
        </>
      }
    >
      <SectionCard title={t.job.stages.problemFound}>
        <Text style={[styles.diagnosis, { color: colors.foreground }]}>{job.quote.diagnosis}</Text>
      </SectionCard>

      <SectionCard title={t.job.parts}>
        {job.quote.parts.map((line) => (
          <MoneyRow
            key={line.label}
            label={line.label}
            hint={line.quantity > 1 ? `${line.quantity} × ${formatMoney(line.unitPrice)}` : undefined}
            value={formatMoney(line.quantity * line.unitPrice)}
          />
        ))}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <MoneyRow label={t.job.stages.partsSubtotal} value={formatMoney(partsTotal)} />
      </SectionCard>

      <SectionCard title={t.job.labour}>
        <MoneyRow label={t.job.stages.workmanship} value={formatMoney(job.quote.labour)} />
      </SectionCard>

      <SectionCard title={t.job.stages.total}>
        <MoneyRow label={t.job.repairTotal} value={formatMoney(total)} />
        <MoneyRow label={t.job.bookingFeePaid} value={formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service))} credit />
      </SectionCard>

      <SectionCard emphasis>
        <Text style={[styles.dueLabel, { color: colors.primaryForeground }]}>{t.job.stages.remainingYouPay}</Text>
        <Text style={[styles.due, { color: colors.primaryForeground }]}>{formatMoney(remaining)}</Text>
      </SectionCard>

      <Notice tone="success" icon="shield-checkmark" text={t.job.stages.noExtraCharge} />
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  diagnosis: { fontFamily: 'Inter_500Medium', fontSize: 14, lineHeight: 21 },
  divider: { height: 1, marginVertical: 8 },
  dueLabel: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  due: { fontFamily: 'Inter_700Bold', fontSize: 40, letterSpacing: -1.4, marginTop: 3 },
});
