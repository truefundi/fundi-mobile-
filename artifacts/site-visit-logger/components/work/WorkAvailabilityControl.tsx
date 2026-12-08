import { Alert } from 'react-native';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { useWork } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';

export function WorkAvailabilityControl() {
  const colors = useColors();
  const { status, isAvailable, setAvailable, mine, technicianProfile } = useWork();

  if (status !== 'verified') return null;

  const activeJobs = mine.length;
  const hasIndividualLimit = technicianProfile?.businessType === 'INDIVIDUAL';
  const atCapacity = hasIndividualLimit && activeJobs >= 3;
  const hint = atCapacity
    ? 'You have three active jobs. Complete one before going online again.'
    : isAvailable
      ? 'You are online and can receive new job requests.'
      : 'You are offline and will not receive new job requests.';

  return (
    <SwitchRow
      title={isAvailable ? 'Available for work' : 'Offline'}
      hint={hint}
      value={isAvailable}
      onValueChange={(nextAvailability) => {
        if (nextAvailability && atCapacity) {
          Alert.alert(
            'Job limit reached',
            'You can go online again after one of your active jobs is completed.',
          );
          return;
        }
        setAvailable(nextAvailability);
      }}
      accessibilityLabel="Available for work"
      testID="availability-switch"
      icon={isAvailable ? 'radio' : 'moon'}
    />
  );
}
