import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { balanceDue, formatBookingFee, formatMoney, getServiceBookingFee, repairTotal, settlementMethodLabel, type Job } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { useDisputes } from '@/context/DisputeContext';
import { useProfile } from '@/context/ProfileContext';
import { ReportDisputeModal } from '@/components/dispute/ReportDisputeModal';
import { DisputeDetailsModal } from '@/components/dispute/DisputeDetailsModal';

/** Terminal view for a finished or cancelled job, reachable from My services. */
export function JobClosed({ job, hideBack = false, onRebook }: { job: Job; hideBack?: boolean; onRebook?: () => void }) {
  const colors = useColors();
  const router = useRouter();
  const { t } = useLanguage();
  const { profile } = useProfile();
  const { getDisputeForJob } = useDisputes();
  const [showDisputeReport, setShowDisputeReport] = useState(false);
  const [showDisputeDetails, setShowDisputeDetails] = useState(false);

  const existingDispute = getDisputeForJob(job.id);
  const cancelled = job.status === 'CANCELLED';
  const declined = job.status === 'DECLINED';
  const terminated = cancelled || declined;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/activity'));

  return (
    <StageScreen
      eyebrow={declined ? t.job.stages.declinedEyebrow : cancelled ? t.job.stages.cancelledEyebrow : t.job.completedEyebrow}
      title={declined ? t.job.stages.requestDeclined : cancelled ? t.job.stages.requestCancelled : t.job.jobCompleted}
      subtitle={terminated ? t.job.stages.terminatedSubtitle : undefined}
      hideBack={hideBack}
      onBack={goBack}
      footer={
        terminated ? (
          <>
            {onRebook ? (
              <Button
                label={t.job.stages.bookNextTechnician}
                icon="person-add-outline"
                onPress={onRebook}
                testID="closed-rebook-button"
              />
            ) : null}
            <Button label={t.job.goBack} variant="outline" onPress={goBack} testID="closed-back-button" />
          </>
        ) : (
          <>
            <Button label={t.job.stages.viewInvoice} onPress={() => router.push(`/invoice/${job.id}`)} testID="closed-invoice-button" />
            {!job.rating ? (
              <Button
                label={t.job.stages.rateTechnician}
                variant="outline"
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: job.id, rate: '1' } })}
                testID="closed-rate-button"
              />
            ) : null}
          </>
        )
      }
    >
      {!cancelled && (
        <View style={styles.hero}>
          <View style={[styles.iconCore, { backgroundColor: colors.success }]}>
            <Ionicons name="checkmark" size={32} color={colors.primaryForeground} />
          </View>
        </View>
      )}

      <SectionCard>
        <StatusBadge status={job.status} testID="closed-status-badge" />
        <Text style={[styles.service, { color: colors.foreground }]}>{job.service}</Text>
        <Text style={[styles.problem, { color: colors.mutedForeground }]}>{job.problem}</Text>
      </SectionCard>

      <SectionCard title={t.job.stages.summary}>
        <MoneyRow label={t.job.jobId} value={job.reference} />
        <MoneyRow label={t.job.technician} value={job.technician?.name ?? t.job.stages.notMatched} />
        <MoneyRow label={t.job.location} value={job.locationLabel} />
        {!cancelled && (
          <>
            <MoneyRow label={t.job.repairTotal} value={formatMoney(repairTotal(job))} />
            <MoneyRow label={t.job.bookingFee} value={formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service))} />
            <MoneyRow label={t.job.stages.settledBy} value={settlementMethodLabel(job.settlementMethod)} />
            <MoneyRow label={t.job.stages.balance} value={formatMoney(balanceDue(job))} strong />
          </>
        )}
      </SectionCard>

      {(cancelled && Boolean(job.technician)) || existingDispute ? (
        <SectionCard title={t.job.stages.needHelp}>
          <Text style={[styles.problem, { color: colors.mutedForeground, marginTop: 0 }]}>
            {existingDispute ? t.job.stages.disputeFiled : t.job.stages.disputeIntroCancelled}
          </Text>
          <Button
            label={existingDispute ? t.job.stages.viewDisputeDetails : t.job.stages.reportWithTechnician}
            variant="outline"
            size="small"
            icon="shield-outline"
            onPress={() => {
              if (existingDispute) {
                setShowDisputeDetails(true);
              } else {
                setShowDisputeReport(true);
              }
            }}
            style={{ marginTop: 12 }}
          />
        </SectionCard>
      ) : null}

      {job.rating ? (
        <SectionCard title={t.job.stages.yourRating}>
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Ionicons
                key={star}
                name={star <= job.rating!.overall ? 'star' : 'star-outline'}
                size={18}
                color={colors.warning}
              />
            ))}
            <Text style={[styles.ratingValue, { color: colors.foreground }]}>{job.rating.overall}.0</Text>
          </View>
          {job.rating.comment ? <Text style={[styles.comment, { color: colors.mutedForeground }]}>{job.rating.comment}</Text> : null}
        </SectionCard>
      ) : null}

      {showDisputeReport && (
        <ReportDisputeModal
          visible={showDisputeReport}
          onClose={() => setShowDisputeReport(false)}
          jobId={job.id}
          jobReference={job.reference}
          service={job.service}
          role="client"
          submitterName={profile?.name || t.job.client}
          submitterPhone={profile?.phone || ''}
          clientName={profile?.name || t.job.client}
          clientPhone={profile?.phone || ''}
          technicianName={job.technician?.name || t.job.assignedTechnician}
          technicianPhone={job.technician?.phone || ''}
          agreedPrice={job.agreedPrice}
          existingDispute={existingDispute}
        />
      )}

      {showDisputeDetails && existingDispute && (
        <DisputeDetailsModal
          visible={showDisputeDetails}
          onClose={() => setShowDisputeDetails(false)}
          dispute={existingDispute}
          currentRole="client"
          onOpenResponseModal={() => {
            setShowDisputeDetails(false);
            setShowDisputeReport(true);
          }}
        />
      )}
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 2 },
  iconCore: { width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center' },
  service: { fontFamily: 'Inter_700Bold', fontSize: 18, marginTop: 11 },
  problem: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20, marginTop: 5 },
  starsRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ratingValue: { fontFamily: 'Inter_700Bold', fontSize: 14, marginLeft: 5 },
  comment: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20, marginTop: 9 },
});
