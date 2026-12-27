import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '@/context/LanguageContext';
import { useAfterClose } from '@/hooks/useAfterClose';
import { useColors } from '@/hooks/useColors';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🎉'];
const MORE_EMOJIS = [
  '👏', '👌', '🤝', '💪', '🙌', '👋', '✌️', '👎',
  '😀', '😊', '😍', '😘', '😎', '🤔', '😅', '🤣',
  '😉', '😴', '😡', '😭', '😱', '🤗', '🥳', '🤦',
  '🔥', '✅', '❌', '❗', '❓', '⭐', '💯', '💔',
  '🔧', '🔨', '💡', '🚿', '🏠', '🚗', '⏰', '💰',
];

export type MessageMenuAction = {
  id: 'reply' | 'copy' | 'edit' | 'delete';
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
};

type Props = {
  mine: boolean;
  preview: string;
  time: string;
  /** Left out when the chat is closed: nobody can react there. */
  onReact?: (emoji: string) => void;
  /** The emoji this person already chose. */
  reaction?: string;
  actions: MessageMenuAction[];
  onClose: () => void;
};

/** Holding a message: emojis above it, what can be done with it below. */
export function MessageMenu({ mine, preview, time, onReact, reaction, actions, onClose }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const [visible, setVisible] = useState(true);
  const [more, setMore] = useState(false);
  const { closeThen, onDismiss } = useAfterClose(() => setVisible(false));
  const choose = (action: () => void) =>
    closeThen(() => {
      onClose();
      action();
    });
  const emoji = (value: string) => (
    <Pressable
      key={value}
      onPress={() => choose(() => onReact?.(value))}
      accessibilityRole="button"
      accessibilityLabel={value}
      accessibilityState={{ selected: value === reaction }}
      testID={`react-${value}`}
      style={({ pressed }) => [
        styles.emoji,
        more && styles.emojiInGrid,
        value === reaction && { backgroundColor: colors.primary + '30' },
        pressed && styles.emojiPressed,
      ]}
    >
      <Text style={styles.emojiText}>{value}</Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onDismiss={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.common.dismiss} />
      <View style={[styles.column, { alignItems: mine ? 'flex-end' : 'flex-start' }]} pointerEvents="box-none" testID="message-menu">
        {onReact ? (
          <View style={[styles.emojis, more && styles.emojiGrid, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {QUICK_EMOJIS.map(emoji)}
            {more ? MORE_EMOJIS.map(emoji) : (
              <Pressable
                onPress={() => setMore(true)}
                accessibilityRole="button"
                accessibilityLabel={t.chat.moreEmojis}
                testID="react-more"
                style={[styles.emoji, { backgroundColor: colors.muted }]}
              >
                <Ionicons name="add" size={20} color={colors.foreground} />
              </Pressable>
            )}
          </View>
        ) : null}
        <View
          style={[
            styles.message,
            mine ? { backgroundColor: colors.primary, borderColor: colors.primary } : { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <ScrollView style={styles.messageScroll}>
            <Text style={[styles.messageText, { color: mine ? colors.primaryForeground : colors.foreground }]}>{preview}</Text>
          </ScrollView>
          <Text style={[styles.messageTime, { color: mine ? colors.primaryForeground + 'B3' : colors.mutedForeground }]}>{time}</Text>
        </View>
        <View style={[styles.actions, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {actions.map((action, index) => {
            const tint = action.id === 'delete' ? colors.destructive : colors.foreground;
            return (
              <Pressable
                key={action.id}
                onPress={() => choose(action.onPress)}
                accessibilityRole="button"
                testID={`message-action-${action.id}`}
                style={({ pressed }) => [
                  styles.action,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  pressed && { backgroundColor: colors.muted },
                ]}
              >
                <Ionicons name={action.icon} size={20} color={tint} />
                <Text style={[styles.actionText, { color: tint }]}>{action.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(17, 24, 39, 0.55)' },
  column: { flex: 1, justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  emojis: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', borderWidth: 1, borderRadius: 24, padding: 4 },
  emojiGrid: { flexWrap: 'wrap', width: 328, justifyContent: 'center' },
  emoji: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  emojiInGrid: { width: 40, height: 40, borderRadius: 20 },
  emojiPressed: { transform: [{ scale: 1.25 }] },
  emojiText: { fontSize: 24, lineHeight: 31 },
  message: { maxWidth: '85%', borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  messageScroll: { maxHeight: 180, flexGrow: 0 },
  messageText: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  messageTime: { fontFamily: 'Inter_400Regular', fontSize: 10, alignSelf: 'flex-end', marginTop: 3 },
  actions: { width: 230, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48, paddingHorizontal: 16 },
  actionText: { fontFamily: 'Inter_500Medium', fontSize: 15 },
});
