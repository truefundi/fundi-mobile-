import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, Platform, BackHandler } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { continueToCheckout, resumeRequest, resumeStep } from '@/lib/checkout-nav';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { vibrate } from '@/lib/haptics';
import { useFundi } from '@/context/FundiContext';
import { BackButton } from '@/components/ui/BackButton';
import { AdditionalWork } from '@/components/job/AdditionalWork';
import { Arrived } from '@/components/job/Arrived';
import { Diagnosis } from '@/components/job/Diagnosis';
import { JobClosed } from '@/components/job/JobClosed';
import { JobCompleted } from '@/components/job/JobCompleted';
import { Matching } from '@/components/job/Matching';
import { RepairInProgress } from '@/components/job/RepairInProgress';
import { RepairQuote } from '@/components/job/RepairQuote';
import { Settlement } from '@/components/job/Settlement';
import { TechnicianFound } from '@/components/job/TechnicianFound';
import { TechnicianCard } from '@/components/ui/TechnicianCard';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingState } from '@/components/ui/LoadingState';
import { Notice } from '@/components/ui/Notice';
import { StageScreen } from '@/components/ui/StageScreen';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

/** The irreversible choices on this screen, each confirmed before it happens. */
type Pending = 'cancel' | 'declineQuote' | 'declineExtra';

type DialogText = { title: string; message: string; confirmLabel: string; cancelLabel: string };

/** Wording for each confirmation, in the current language. */
function confirmText(pending: Pending, t: ReturnType<typeof useLanguage>['t']): DialogText {
  switch (pending) {
    case 'cancel':
      return {
        title: t.job.screen.cancelTitle,
        message: t.job.screen.cancelMessage,
        confirmLabel: t.job.cancelRequest,
        cancelLabel: t.job.screen.keepRequest,
      };
    case 'declineQuote':
      return {
        title: t.job.screen.declineQuoteTitle,
        message: t.job.screen.declineQuoteMessage,
        confirmLabel: t.job.stages.declineQuote,
        cancelLabel: t.job.goBack,
      };
    case 'declineExtra':
      return {
        title: t.job.screen.declineExtraTitle,
        message: t.job.screen.declineExtraMessage,
        confirmLabel: t.job.screen.declineExtra,
        cancelLabel: t.job.goBack,
      };
  }
}

export default function JobScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { t } = useLanguage();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    getJob,
    isHydrated,
    acceptOffer,
    payBookingFee,
    approveQuote,
    declineQuote,
    approveAdditionalWork,
    declineAdditionalWork,
    startSettlement,
    recordSettlement,
    cancelJob,
  } = useFundi();
  const [pending, setPending] = useState<Pending | null>(null);

  const job = id ? getJob(id) : undefined;
  // Once the booking fee is paid the job lives in its chat, whose tracker follows the
  // backend step by step. Sending paid jobs there keeps a single tracker per job.
  const tracksInChat = Boolean(
    job && (job.bookingFee?.status === 'PAID' || ['ACTIVE', 'IN_PROGRESS', 'COMPLETED'].includes(job.status)) && job.technician,
  );
  useEffect(() => {
    if (job && tracksInChat) router.replace({ pathname: '/chat/[id]', params: { id: job.id } });
  }, [job?.id, tracksInChat, router]);

  // A request that was never sent opens on the step the client stopped at
  // (choose a technician, pay, or SOS dispatch) instead of an extra screen.
  const resumes = Boolean(job && !tracksInChat && resumeStep(job));
  const resumed = useRef(false);
  useEffect(() => {
    if (!job || !resumes || resumed.current) return;
    resumed.current = true;
    resumeRequest(router, job, { replace: true });
  }, [job?.id, resumes, router]);

  const tap = () => {
    vibrate();
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/activity');
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack();
      return true;
    });
    return () => sub.remove();
  }, [router]);

  if (!isHydrated || tracksInChat || resumes) return <LoadingState label={t.job.screen.loadingJob} fullScreen />;

  if (!job) {
    return (
      <StageScreen
        title={t.job.screen.jobNotFound}
        onBack={handleBack}
        footer={<Button label={t.job.backToMyServices} onPress={handleBack} testID="job-missing-back" />}
      >
        <EmptyState icon="alert-circle" title={t.job.screen.noLongerAvailable} text={t.job.screen.clearedFromDevice} />
      </StageScreen>
    );
  }

  const confirm = () => {
    if (pending === 'cancel') cancelJob(job.id);
    else if (pending === 'declineQuote') declineQuote(job.id);
    else if (pending === 'declineExtra') declineAdditionalWork(job.id);
    setPending(null);
  };

  /** Every job has one chat, addressed by the job id. */
  const openPaidJobChat = () => {
    if (!job.technician) return;
    router.push({ pathname: '/chat/[id]', params: { id: job.id } });
  };

  let stage: ReactNode;
  switch (job.status) {
    case 'REQUESTED':
    case 'MATCHING':
      stage = (
        <Matching
          job={job}
          onChooseTechnician={() => router.push({ pathname: '/select-technician', params: { jobId: job.id } })}
          onCancel={() => setPending('cancel')}
          onBack={handleBack}
        />
      );
      break;

    case 'OFFERED':
      stage = (
        <TechnicianFound
          job={job}
          onContinue={() => {
            tap();
            acceptOffer(job.id);
          }}
          onCancel={() => setPending('cancel')}
          onBack={handleBack}
        />
      );
      break;

    case 'ACCEPTED':
    case 'PAYMENT_PENDING':
      if (job.bookingFee?.status !== 'PAID') {
        stage = (
          <StageScreen
            eyebrow={t.job.serviceBookingFeeEyebrow}
            title={t.job.screen.confirmBookingTitle}
            subtitle={t.job.screen.confirmBookingSubtitle}
            onBack={handleBack}
            footer={
              <>
                <Button
                  label={t.job.screen.reviewAndPay}
                  icon="arrow-forward"
                  onPress={() => {
                    if (job.bookingFee?.status === 'PAID') {
                      const destChat = job.id;
                      router.replace({
                        pathname: `/chat/${destChat}` as any,
                        params: { requestId: job.id },
                      });
                      return;
                    }
                    void continueToCheckout(router, { requestId: job.id, technicianId: job.technician?.id, service: job.service, categoryId: job.serviceCategoryId });
                  }}
                  testID="review-booking-fee-button"
                />
                <Button label={t.job.cancelRequest} variant="outline" onPress={() => setPending('cancel')} testID="booking-fee-cancel-button" />
              </>
            }
          >
            {job.technician ? <TechnicianCard requestId={job.id} technician={job.technician} compact caption={t.job.selectedSpecialist} /> : null}
            <Notice
              tone="info"
              icon="information-circle-outline"
              text={t.job.screen.feeNotice}
            />
          </StageScreen>
        );
        break;
      }
      // If booking fee is paid, fall through to ACTIVE stage
    case 'PAID':
    case 'DISPATCHED':
    case 'NEGOTIATING':
    case 'COOPERATION_CONFIRMED':
    case 'ACTIVE':
    case 'IN_PROGRESS':
    case 'VISIT_PAID':
    case 'EN_ROUTE':
      stage = (
        <StageScreen
          eyebrow={job.status === 'IN_PROGRESS' ? t.job.screen.inProgressEyebrow : t.job.screen.activeEyebrow}
          title={job.status === 'IN_PROGRESS' ? t.job.screen.workingTitle : t.job.screen.acceptedTitle}
          subtitle={job.status === 'IN_PROGRESS' ? t.job.screen.workingSubtitle : t.job.screen.acceptedSubtitle}
          onBack={handleBack}
          footer={
            <>
              <Button
                label={t.job.screen.openChat}
                icon="chatbubble-ellipses-outline"
                onPress={openPaidJobChat}
                testID="open-paid-job-chat-button"
              />
              <Button
                label={t.job.cancelRequest}
                variant="outline"
                onPress={() => setPending('cancel')}
                testID="active-job-cancel-button"
              />
            </>
          }
        >
          {job.technician ? <TechnicianCard requestId={job.id} technician={job.technician} showContacts={job.bookingFee?.status === 'PAID'} caption={job.status === 'IN_PROGRESS' ? t.job.screen.workingTechnician : t.job.selectedSpecialist} /> : null}
          <Notice
            tone="info"
            icon="chatbubbles-outline"
            text={job.status === 'IN_PROGRESS' ? t.job.screen.workingNotice : t.job.screen.acceptedNotice}
          />
        </StageScreen>
      );
      break;

    case 'ARRIVED':
      stage = <Arrived job={job} onBack={handleBack} />;
      break;

    case 'DIAGNOSING':
    case 'DIAGNOSIS_COMPLETE':
      stage = <Diagnosis job={job} onBack={handleBack} />;
      break;

    case 'QUOTE_PENDING':
      stage = (
        <RepairQuote
          job={job}
          onApprove={() => {
            tap();
            approveQuote(job.id);
          }}
          onDecline={() => setPending('declineQuote')}
          onBack={handleBack}
        />
      );
      break;

    case 'QUOTE_APPROVED':
    case 'REPAIR_IN_PROGRESS':
      stage = <RepairInProgress job={job} onBack={handleBack} />;
      break;

    case 'ADDITIONAL_APPROVAL_REQUIRED':
      stage = (
        <AdditionalWork
          job={job}
          onApprove={() => {
            tap();
            approveAdditionalWork(job.id);
          }}
          onDecline={() => setPending('declineExtra')}
          onBack={handleBack}
        />
      );
      break;

    case 'REPAIR_COMPLETED':
      stage = (
        <JobCompleted
          job={job}
          onContinue={() => {
            tap();
            startSettlement(job.id);
          }}
          onBack={handleBack}
        />
      );
      break;

    case 'PAYMENT_PENDING':
      if (!job.quote && job.bookingFee?.status !== 'PAID') {
        stage = (
          <StageScreen
            eyebrow={t.job.serviceBookingFeeEyebrow}
            title={t.job.screen.feeRequiredTitle}
            subtitle={t.job.screen.feeRequiredSubtitle}
            onBack={handleBack}
            footer={
              <>
                <Button
                  label={t.job.screen.payBookingFee}
                  icon="arrow-forward"
                  onPress={() => {
                    if (job.bookingFee?.status === 'PAID') {
                      const destChat = job.id;
                      router.replace({
                        pathname: `/chat/${destChat}` as any,
                        params: { requestId: job.id },
                      });
                      return;
                    }
                    void continueToCheckout(router, { requestId: job.id, technicianId: job.technician?.id, service: job.service, categoryId: job.serviceCategoryId });
                  }}
                  testID="pay-booking-fee-pending-button"
                />
                <Button label={t.job.cancelRequest} variant="outline" onPress={() => setPending('cancel')} />
              </>
            }
          >
            {job.technician ? <TechnicianCard requestId={job.id} technician={job.technician} compact caption={t.job.selectedSpecialist} /> : null}
            <Notice
              tone="info"
              icon="information-circle-outline"
              text={t.job.screen.feeNotice}
            />
          </StageScreen>
        );
        break;
      }
      stage = (
        <Settlement
          job={job}
          onRecord={(method) => {
            tap();
            recordSettlement(job.id, method);
          }}
          onBack={handleBack}
        />
      );
      break;

    case 'PAYMENT_REPORTED':
      stage = (
        <StageScreen title={t.job.screen.invoiceProcessing} onBack={handleBack}>
          <LoadingState label={t.job.screen.preparingInvoice} />
        </StageScreen>
      );
      break;

    default:
      stage = (
        <JobClosed
          job={job}
          onRebook={() => {
            router.push({
              pathname: '/select-technician',
              params: {
                jobId: job.id,
                category: job.service,
                service: job.service,
                description: job.problem,
                problem: job.problem,
                location: job.locationLabel,
                address: job.locationLabel,
                ...(job.locationLatitude !== undefined ? { latitude: String(job.locationLatitude) } : {}),
                ...(job.locationLongitude !== undefined ? { longitude: String(job.locationLongitude) } : {}),
              },
            });
          }}
        />
      );
  }

  const dialog = pending ? confirmText(pending, t) : null;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={{ flex: 1 }}>{stage}</View>
      <ConfirmDialog
        visible={!!dialog}
        title={dialog?.title ?? ''}
        message={dialog?.message ?? ''}
        confirmLabel={dialog?.confirmLabel ?? ''}
        cancelLabel={dialog?.cancelLabel}
        destructive
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});