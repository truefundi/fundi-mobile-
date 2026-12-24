import type { Ref } from 'react';
import { Platform, ScrollView, type ScrollViewProps } from 'react-native';
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewProps,
  type KeyboardAwareScrollViewRef,
} from 'react-native-keyboard-controller';
import { DONE_BAR_HEIGHT } from '@/components/ui/Keyboard';

type Props = KeyboardAwareScrollViewProps &
  ScrollViewProps & {
    ref?: Ref<KeyboardAwareScrollViewRef>;
    /** Height of a KeyboardFooter below this list, which also covers it while typing. */
    footerHeight?: number;
  };

/** A form that keeps the box being typed in above the keypad, its "Done" bar and any footer. */
export function KeyboardAwareScrollViewCompat({
  children,
  ref,
  footerHeight = 0,
  keyboardShouldPersistTaps = 'handled',
  ...props
}: Props) {
  if (Platform.OS === 'web') {
    return (
      <ScrollView
        ref={ref as Ref<never>}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        {...props}
      >
        {children}
      </ScrollView>
    );
  }
  return (
    <KeyboardAwareScrollView
      ref={ref}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      bottomOffset={DONE_BAR_HEIGHT + footerHeight + 16}
      {...props}
    >
      {children}
    </KeyboardAwareScrollView>
  );
}
