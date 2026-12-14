import React from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLanguage } from '@/context/LanguageContext';

/** Worker dispatch preferences stay unavailable until their backend API exists. */
export function WorkSettings() {
  const { t } = useLanguage();
  return (
    <EmptyState
      icon="sliders"
      title={t.work.prefsUnavailableTitle}
      text={t.work.prefsUnavailableText}
    />
  );
}
