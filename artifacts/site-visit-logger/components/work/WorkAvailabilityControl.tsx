import { Alert } from 'react-native';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { useWork } from '@/context/WorkContext';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

export function WorkAvailabilityControl() {
  const colors = useColors();
  const { t } = useLanguage();
  const { status, isAvailable, setAvailable, mine, technicianProfile } = useWork();

  if (status !== 'verified') return null;

  const activeJobs = mine.length;
  const hasIndividualLimit = technicianProfile?.businessType === 'INDIVIDUAL';
  const atCapacity = hasIndividualLimit && activeJobs >= 3;
  const hint = atCapacity
    ? t.work.availabilityAtCapacity
    : isAvailable
      ? t.work.availabilityOnlineHint
      : t.work.availabilityOfflineHint;

  return (
    <SwitchRow
      title={isAvailable ? t.work.availableForWork : t.work.offline}
      hint={hint}
      value={isAvailable}
      onValueChange={(nextAvailability) => {
        if (nextAvailability && atCapacity) {
          Alert.alert(
            t.work.jobLimitTitle,
            t.work.jobLimitMessage,
          );
          return;
        }
        setAvailable(nextAvailability);
      }}
      accessibilityLabel={t.work.availableForWork}
      testID="availability-switch"
      icon={isAvailable ? 'radio' : 'moon'}
    />
  );
}
