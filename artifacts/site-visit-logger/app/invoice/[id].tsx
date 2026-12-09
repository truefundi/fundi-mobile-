import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Share, StyleSheet, Text, View } from 'react-native';
import { additionalSubtotal, balanceDue, formatBookingFee, formatMoney, getServiceBookingFee, quoteSubtotal, repairTotal, settlementMethodLabel, type Job } from '@/constants/jobs';
import { formatPhone } from '@/constants/auth';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { useProfile } from '@/context/ProfileContext';
import { useFundi } from '@/context/FundiContext';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag, tr } from '@/i18n';

/** Spec 18 — the digital invoice for a settled job. */
export default function InvoiceScreen() {
  const colors = useColors();
  const router = useRouter();
  const { t, language } = useLanguage();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getJob } = useFundi();
  const { profile: account } = useProfile();
  const customer = account?.name ?? '—';
  const customerPhone = account?.phone ? formatPhone(account.phone) : undefined;
  const job = id ? getJob(id) : undefined;

  if (!job) {
    return (
      <StageScreen
        title={t.job.invoice.notFound}
        onBack={() => router.replace('/activity')}
        footer={<Button label={t.job.backToMyServices} onPress={() => router.replace('/activity')} testID="invoice-missing-back" />}
      >
        <EmptyState icon="file-text" title={t.job.invoice.notAvailable} text={t.job.invoice.noLongerOnDevice} />
      </StageScreen>
    );
  }

  const issued = new Date(job.completedAt ?? job.statusSince);
  const extraApproved = job.additionalWorkApproved && job.additionalWork ? job.additionalWork : undefined;
  const partsTotal =
    (job.quote?.parts.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) ?? 0) +
    (extraApproved ? additionalSubtotal(extraApproved) - extraApproved.labour : 0);
  const labourTotal = (job.quote?.labour ?? 0) + (extraApproved?.labour ?? 0);

  return (
    <StageScreen
      eyebrow={t.job.invoice.eyebrow}
      title={job.reference}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/activity'))}
      footer={
        <Button
          label={t.job.invoice.shareReceipt}
          icon="share-outline"
          onPress={() => Share.share({ message: receiptText(job, customer) }).catch(() => undefined)}
          testID="invoice-share-button"
        />
      }
    >
      <View style={[styles.header, { backgroundColor: colors.primary }]}>
        <Text style={[styles.brand, { color: colors.primaryForeground }]}>TapFundi</Text>
        <View style={[styles.paidBadge, { backgroundColor: colors.primaryForeground }]}>
          <Ionicons name="checkmark-circle" size={14} color={colors.success} />
          <Text style={[styles.paidText, { color: colors.primary }]}>{t.job.invoice.paid}</Text>
        </View>
      </View>

      <SectionCard title={t.job.invoice.job}>
        <MoneyRow label={t.job.jobId} value={job.reference} />
        <MoneyRow label={t.job.service} value={job.service} />
        <MoneyRow label={t.job.invoice.date} value={issued.toLocaleDateString(localeTag(language), { month: 'short', day: 'numeric', year: 'numeric' })} />
        <MoneyRow label={t.job.invoice.time} value={issued.toLocaleTimeString(localeTag(language), { hour: 'numeric', minute: '2-digit' })} />
        <MoneyRow label={t.job.location} value={job.locationLabel} />
      </SectionCard>

      <SectionCard title={t.job.invoice.parties}>
        <MoneyRow label={t.job.invoice.customer} value={customer} hint={customerPhone} />
        <MoneyRow label={t.job.technician} value={job.technician?.name ?? '—'} hint={job.technician?.skill} />
      </SectionCard>

      {job.quote ? (
        <>
          <SectionCard title={t.job.invoice.diagnosis}>
            <Text style={[styles.body, { color: colors.foreground }]}>{job.quote.diagnosis}</Text>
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
            {extraApproved
              ? extraApproved.parts.map((line) => (
                  <MoneyRow
                    key={line.label}
                    label={line.label}
                    hint={t.job.invoice.approvedExtra}
                    value={formatMoney(line.quantity * line.unitPrice)}
                  />
                ))
              : null}
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <MoneyRow label={t.job.parts} value={formatMoney(partsTotal)} />
            <MoneyRow label={t.job.labour} value={formatMoney(labourTotal)} />
          </SectionCard>
        </>
      ) : null}

      <SectionCard title={t.job.invoice.payment}>
        <MoneyRow label={t.job.invoice.repairAmount} value={formatMoney(repairTotal(job))} />
        <MoneyRow label={t.job.serviceBookingFee} value={formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service))} hint={t.job.invoice.paidViaFundi} credit />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <MoneyRow label={t.job.invoice.balanceSettled} value={formatMoney(balanceDue(job))} strong />
        <MoneyRow label={t.job.invoice.settlementMethod} value={settlementMethodLabel(job.settlementMethod)} />
      </SectionCard>

      <SectionCard emphasis>
        <Text style={[styles.totalLabel, { color: colors.primaryForeground }]}>{t.job.invoice.totalPaid}</Text>
        <Text style={[styles.total, { color: colors.primaryForeground }]}>
          {formatMoney(repairTotal(job) > 0 ? repairTotal(job) : (job.bookingFee?.amount ?? getServiceBookingFee(job.service)))}
        </Text>
      </SectionCard>
    </StageScreen>
  );
}

/** Plain-text receipt used by the share sheet. */
function receiptText(job: Job, customer: string): string {
  const t = tr().job;
  const line = t.invoice.receiptLine;
  const bookingFeeStr = formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service));
  const lines = [
    t.invoice.receiptTitle(job.reference),
    line(t.service, job.service),
    line(t.technician, job.technician?.name ?? '—'),
    line(t.invoice.customer, customer),
    line(t.location, job.locationLabel),
    '',
    job.quote ? line(t.invoice.diagnosis, job.quote.diagnosis) : '',
    job.quote ? line(t.repairTotal, formatMoney(quoteSubtotal(job.quote))) : '',
    line(t.invoice.bookingFeePaid, bookingFeeStr),
    line(t.invoice.balanceSettled, `${formatMoney(balanceDue(job))} (${settlementMethodLabel(job.settlementMethod)})`),
    '',
    t.invoice.statusPaid,
  ];
  return lines.filter(Boolean).join('\n');
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 16, padding: 18 },
  brand: { fontFamily: 'Inter_700Bold', fontSize: 26, letterSpacing: -1 },
  paidBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  paidText: { fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 },
  divider: { height: 1, marginVertical: 8 },
  totalLabel: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  total: { fontFamily: 'Inter_700Bold', fontSize: 36, letterSpacing: -1.2, marginTop: 3 },
});
