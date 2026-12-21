import { useRouter } from 'expo-router';
import React from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useWork } from '@/context/WorkContext';
import { useLanguage } from '@/context/LanguageContext';
import { isWorkPending, isWorkRejected } from '@/constants/work';

/**
 * What a working-mode tab shows before verification clears.
 *
 * Falling back to the customer screen here would leave the app half in each
 * role — Home asking for documents while Activity lists jobs you requested as
 * a customer. This says plainly why the tab is empty and where to go.
 */
export function WorkLocked() {
  const router = useRouter();
  const { status } = useWork();
  const { t } = useLanguage();
  const pending = isWorkPending(status);
  const rejected = isWorkRejected(status);

  return (
    <EmptyState
      icon={pending ? 'clock' : rejected ? 'alert-circle' : 'file-text'}
      tone="waiting"
      title={pending ? t.work.lockedPendingTitle : rejected ? t.work.lockedRejectedTitle : t.work.lockedStartTitle}
      text={
        pending
          ? t.work.lockedPendingText
          : rejected
            ? t.work.lockedRejectedText
            : t.work.lockedStartText
      }
      action={{ label: t.work.goToApplication, onPress: () => router.navigate('/'), testID: 'locked-go-to-application' }}
    />
  );
}
