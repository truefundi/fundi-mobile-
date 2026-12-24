import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '@/context/LanguageContext';
import { useTheme } from '@/context/ThemeContext';
import type { ReceiptState } from '@/lib/chat-rooms-api';

/** Readable on the orange of our own bubbles, where a light blue would disappear. */
const SEEN_ON_BUBBLE = '#1E3A8A';

type Props = {
  state: ReceiptState;
  /** Colour of the ticks until the message is seen. */
  color: string;
  /** Drawn on one of our own (orange) bubbles. */
  onBubble?: boolean;
  testID?: string;
};

/** One tick: sent. Two: it reached the other phone. Two in blue: seen. */
export function MessageTicks({ state, color, onBubble, testID }: Props) {
  const { t } = useLanguage();
  const { isDark } = useTheme();
  const seenColor = onBubble ? SEEN_ON_BUBBLE : isDark ? '#53BDEB' : '#2563EB';
  return (
    <Ionicons
      name={state === 'sent' ? 'checkmark' : 'checkmark-done'}
      size={15}
      color={state === 'seen' ? seenColor : color}
      accessibilityLabel={state === 'seen' ? t.chat.seen : state === 'delivered' ? t.chat.delivered : t.chat.sent}
      testID={testID ?? `ticks-${state}`}
    />
  );
}
