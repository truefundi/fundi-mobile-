import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SwitchRow } from '@/components/ui/SwitchRow';
import { DocumentReviewList } from '@/components/work/DocumentReviewList';
import { WorkApplication } from '@/components/work/WorkApplication';
import { restoreSession } from '@/lib/auth-api';
import { useAuth } from '@/context/AuthContext';
import { useWork } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag } from '@/i18n';
import { isServiceRejected, isWorkPending, isWorkRejected, isWorkVerified } from '@/constants/work';
import { fetchMyCompany, type MyCompany } from '@/lib/companies-api';

/** The line the API records when a rejection has no reason (compared with server text, so not translated). */
const GENERIC_REJECTION = 'Application was not approved.';

function WorkPending() {
  const colors = useColors();
  const { t, language } = useLanguage();
  const { signOut } = useAuth();
  const { profile, applicationError, refreshApplication } = useWork();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const user = await restoreSession();
      if (!user) {
        await signOut();
        return;
      }
      await refreshApplication();
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : t.work.retryApplicationFailed);
    } finally {
      setRetrying(false);
    }
  };

  const documents = profile?.documents ?? [];
  const deniedCount = documents.filter((document) => document.status === 'DENIED').length;

  return (
    <View style={styles.screen}>
      <View style={[styles.statusCard, { backgroundColor: deniedCount ? colors.destructiveMuted : colors.warningMuted }]}>
        <Feather name={deniedCount ? 'alert-circle' : 'clock'} size={26} color={deniedCount ? colors.destructive : colors.warning} />
        <Text style={[styles.title, { color: colors.foreground }]}>
          {deniedCount ? t.work.documentsNeedNewFile(deniedCount) : t.work.applicationUnderReview}
        </Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>
          {deniedCount ? t.work.replaceDeniedHelp : t.work.applicationWaitingHelp}
        </Text>
      
        {profile?.submittedAt ? (
          <Text style={[styles.body, { color: colors.mutedForeground }]}>
            {t.work.submittedAt(new Date(profile.submittedAt).toLocaleString(localeTag(language)))}
          </Text>
        ) : null}
        {profile?.fullName ? (
          <Text style={[styles.body, { color: colors.mutedForeground }]}>
            {profile.fullName} • {profile.phoneNumber}
          </Text>
        ) : null}
        {profile?.baseAddress ? (
          <Text style={[styles.body, { color: colors.mutedForeground }]}>{profile.baseAddress}</Text>
        ) : null}

        <Text style={[styles.body, styles.documentTitle, { color: colors.foreground, marginTop: 12 }]}>
          {t.work.submittedTrades}
        </Text>
        {profile?.serviceExperiences?.map((experience, index) => {
          const statusColor = 
            experience.status === 'APPROVED' ? colors.success :
            isServiceRejected(experience.status) ? colors.destructive :
            colors.warning;

          return (
            <View key={`${experience.trade}-${index}`} style={styles.documentLine}>
              <Text style={[styles.body, { color: colors.foreground }]}>
                • {experience.trade || experience.customName} ({t.work.yearsShort(experience.yearsOfExperience)})
              </Text>
              <Text style={[styles.body, { color: statusColor, fontFamily: 'Inter_600SemiBold' }]}>
                {t.work.tradeStatus(experience.status ?? 'PENDING')}
                {experience.reviewNote ? ` — ${experience.reviewNote}` : ''}
              </Text>
            </View>
          );
        })}

        {applicationError || retryError ? (
          <View style={styles.retryContainer}>
            <Text style={[styles.body, { color: colors.destructive }]}>{retryError ?? applicationError}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.work.retryLoadingApplication}
              accessibilityState={{ disabled: retrying, busy: retrying }}
              disabled={retrying}
              onPress={() => void retry()}
            >
              <Text style={[styles.body, styles.retry, { color: colors.primary }]}>{retrying ? t.work.retrying : t.work.retry}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <DocumentReviewList documents={documents} />
    </View>
  );
}

function WorkRejected({ onlyDocuments, company }: { onlyDocuments: boolean; company: MyCompany | null }) {
  const colors = useColors();
  const { t } = useLanguage();
  const { profile } = useWork();
  // The admin's own reason is shown whatever else was marked; the generic
  // fallback adds nothing next to the documents that need replacing.
  const feedback = profile?.rejectionFeedback?.trim();
  const showFeedback = Boolean(feedback && !(onlyDocuments && feedback === GENERIC_REJECTION));

  return (
    <View style={[styles.statusCard, { backgroundColor: colors.destructiveMuted }]}>
      <Feather name="alert-circle" size={26} color={colors.destructive} />
      <Text style={[styles.title, { color: colors.foreground }]}>
        {onlyDocuments ? t.work.lockedRejectedTitle : t.work.applicationNotApproved}
      </Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>
        {onlyDocuments ? t.work.replaceMarkedDocuments : t.work.reapplyHelp}
      </Text>

      {showFeedback ? (
        <View style={[styles.feedbackBox, { backgroundColor: colors.card, borderColor: colors.destructive }]}>
          <Text style={[styles.feedbackTitle, { color: colors.destructive }]}>{t.work.adminFeedback}</Text>
          <Text style={[styles.body, { color: colors.foreground, textAlign: 'left', marginTop: 4 }]}>
            {feedback === GENERIC_REJECTION ? t.work.genericRejection : feedback}
          </Text>
        </View>
      ) : null}
      
      {company?.verificationStatus === 'REJECTED' ? (
        <Text style={[styles.body, { color: colors.destructive, marginTop: 4 }]} testID="rejected-company-note">
          {t.work.companyRejectedNote(company.name, company.rejectionReason?.trim() || '')}
        </Text>
      ) : null}

      {profile?.serviceExperiences?.filter((exp) => isServiceRejected(exp.status)).map((exp, idx) => (
        <Text key={`exp-err-${idx}`} style={[styles.body, { color: colors.destructive, marginTop: 4 }]}>
          {t.work.tradeRejectedNote(exp.trade || exp.customName || '', exp.reviewNote ?? '')}
        </Text>
      ))}

    </View>
  );
}

function WorkApproved() {
  const colors = useColors();
  const { t } = useLanguage();
  const { isAvailable, capacityOffline, setAvailable, applicationError, profile } = useWork();
  const individual = profile?.businessType !== 'COMPANY';

  return (
    <View style={styles.screen}>
      {applicationError ? <Text style={[styles.error, { color: colors.destructive }]}>{applicationError}</Text> : null}
      <SwitchRow
        title={isAvailable ? t.work.availableForWork : t.work.notAcceptingJobs}
        hint={
          capacityOffline
            ? t.work.capacityOfflineHint
            : individual
              ? t.work.individualLimitHint
              : t.work.availabilitySavedHint
        }
        value={isAvailable}
        onValueChange={(available) => {
          void setAvailable(available).catch(() => undefined);
        }}
        accessibilityLabel={t.work.availableForWork}
        testID="availability-switch"
      />
      <View style={[styles.statusCard, { backgroundColor: colors.secondary }]}>
        <Feather name="check-circle" size={24} color={colors.primary} />
        <Text style={[styles.title, { color: colors.foreground }]}>{t.work.technicianVerified}</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>
          {t.work.technicianVerifiedText}
        </Text>
      </View>
    </View>
  );
}

function WorkRejectedHome({ onScrollTop }: { onScrollTop?: () => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  const { profile } = useWork();
  const [editAll, setEditAll] = useState(false);
  const documents = profile?.documents ?? [];
  const deniedDocuments = documents.some((document) => document.status === 'DENIED');
  const deniedTrades = profile?.serviceExperiences?.some(
    (experience) => isServiceRejected(experience.status),
  );
  // A company owner's company is reviewed too; a rejected one is corrected in the form.
  const [company, setCompany] = useState<MyCompany | null>(null);
  useEffect(() => {
    if (profile?.businessType !== 'COMPANY') {
      setCompany(null);
      return;
    }
    let cancelled = false;
    fetchMyCompany()
      .then((found) => {
        if (!cancelled) setCompany(found);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [profile?.businessType]);
  const companyRejected = company?.verificationStatus === 'REJECTED';
  // Denied documents alone are fixed one by one; the full form is for anything else.
  const onlyDocuments = deniedDocuments && !deniedTrades && !companyRejected;
  const showForm = !onlyDocuments || editAll;

  return (
    <View style={styles.screen}>
      <WorkRejected onlyDocuments={onlyDocuments} company={company} />
      <DocumentReviewList documents={documents} />
      {onlyDocuments && !editAll ? (
        <Pressable accessibilityRole="button" onPress={() => setEditAll(true)} testID="edit-full-application">
          <Text style={[styles.body, styles.retry, { color: colors.primary }]}>{t.work.changeOtherDetails}</Text>
        </Pressable>
      ) : null}
      {showForm ? <WorkApplication onScrollTop={onScrollTop} /> : null}
    </View>
  );
}

/** Technician verification is server-owned; mock same-device jobs are not shown in working mode. */
export function WorkHome({ onScrollTop }: { query?: string; onScrollTop?: () => void }) {
  const { status, submissionFailed } = useWork();

  // A rejected application always shows why, with the form to apply again below it.
  if (isWorkRejected(status)) return <WorkRejectedHome onScrollTop={onScrollTop} />;

  if (submissionFailed) return <WorkApplication onScrollTop={onScrollTop} />;
  
  if (isWorkPending(status)) return <WorkPending />;
  
  if (isWorkVerified(status)) return <WorkApproved />;
  
  return <WorkApplication onScrollTop={onScrollTop} />;
}

const styles = StyleSheet.create({
  screen: { gap: 14 },
  statusCard: { alignItems: 'center', gap: 9, borderRadius: 16, paddingVertical: 24, paddingHorizontal: 22 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.3, textAlign: 'center' },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  documentLine: { width: '100%', alignItems: 'center', gap: 2, marginTop: 5 },
  documentTitle: { fontFamily: 'Inter_600SemiBold' },
  retryContainer: { alignItems: 'center', marginTop: 12 },
  retry: { fontFamily: 'Inter_700Bold', padding: 8, marginTop: 4 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17, textAlign: 'center' },
  feedbackBox: {
    width: '100%',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 10,
  },
  feedbackTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 13,
  },
});