import React from 'react';
import {
  TextInput as NativeTextInput,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { useColors } from '@/hooks/useColors';

export const AppTextInput = React.forwardRef<
  TextInputInstance,
  TextInputProps
>(function AppTextInput({ style, ...props }, ref) {
  const colors = useColors();
  return (
    <NativeTextInput
      {...props}
      ref={ref}
      style={[style, { color: colors.foreground }]}
    />
  );
});
