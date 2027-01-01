import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import { formatSeconds, useSecondsUntil } from '@/hooks/useCountdown';

export type PromptChoice = {
  label: string;
  onPress: () => void;
  /** The suggested choice is filled; the others are quieter. */
  variant?: 'primary' | 'outline' | 'danger';
  loading?: boolean;
  testID: string;
};

type Props = {
  text: string;
  choices: PromptChoice[];
  /** Any choice is being carried out. */
  busy: boolean;
  /** When the job completes by itself, counted down after the text. */
  completionDueAt?: string | null;
};

/**
 * What the viewer can do next, asked by the app right under the latest message,
 * the way a chat assistant would. Not a stored message: it changes with the job
 * and goes away when it is the other side's turn.
 */
export function NextStepPrompt({ text, choices, busy, completionDueAt }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const secondsLeft = useSecondsUntil(completionDueAt);
  const countdown =
    secondsLeft === null
      ? ''
      : ` ${secondsLeft > 0 ? t.chat.completesOnItsOwn(formatSeconds(secondsLeft)) : t.chat.completingNow}`;

  return (
    <View style={styles.row} testID="chat-next-step">
      <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
        <Ionicons name="flash" size={14} color={colors.primaryForeground} />
      </View>
      <View style={[styles.bubble, { backgroundColor: colors.card, borderColor: colors.primary + '55' }]}>
        <Text style={[styles.sender, { color: colors.primary }]}>TapFundi</Text>
        <Text style={[styles.text, { color: colors.foreground }]} accessibilityLiveRegion="polite">
          {text}
          {countdown}
        </Text>
        <View style={styles.choices}>
          {choices.map((choice, index) => (
            <Button
              key={choice.testID}
              label={choice.label}
              size="small"
              variant={choice.variant ?? 'primary'}
              onPress={choice.onPress}
              loading={choice.loading}
              disabled={busy}
              // The first gets its own row: three side by side cut their labels on a phone.
              style={index === 0 ? styles.first : styles.other}
              testID={choice.testID}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 10, maxWidth: '92%' },
  avatar: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  bubble: { flex: 1, borderWidth: 1, borderRadius: 16, borderBottomLeftRadius: 4, padding: 12 },
  sender: { fontFamily: 'Inter_600SemiBold', fontSize: 11, marginBottom: 2 },
  text: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  first: { flexBasis: '100%' },
  other: { flex: 1, paddingHorizontal: 10 },
});
