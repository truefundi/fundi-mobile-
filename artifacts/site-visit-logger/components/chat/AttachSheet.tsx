import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '@/context/LanguageContext';
import { useAfterClose } from '@/hooks/useAfterClose';
import { useColors } from '@/hooks/useColors';

export type AttachKind = 'camera' | 'photos' | 'files' | 'location' | 'contact';

type Props = {
  visible: boolean;
  onClose: () => void;
  onChoose: (kind: AttachKind) => void;
};

/** What the plus sign offers: everything that can be sent besides text and voice. */
export function AttachSheet({ visible, onClose, onChoose }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const { closeThen, onDismiss } = useAfterClose(onClose);
  const options: { kind: AttachKind; label: string; icon: keyof typeof Ionicons.glyphMap; tint: string }[] = [
    { kind: 'camera', label: t.chat.attachCamera, icon: 'camera', tint: '#6B7280' },
    { kind: 'photos', label: t.chat.attachPhotos, icon: 'images', tint: '#2563EB' },
    { kind: 'files', label: t.chat.attachFiles, icon: 'document-text', tint: '#7C3AED' },
    { kind: 'location', label: t.chat.location, icon: 'location', tint: '#16A34A' },
    { kind: 'contact', label: t.chat.contact, icon: 'person', tint: '#0891B2' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.common.dismiss} />
      <View
        style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
        testID="attach-sheet"
      >
        {options.map(({ kind, label, icon, tint }) => (
          <Pressable
            key={kind}
            onPress={() => closeThen(() => onChoose(kind))}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={`attach-${kind}`}
            style={({ pressed }) => [styles.option, { opacity: pressed ? 0.6 : 1 }]}
          >
            <View style={[styles.icon, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Ionicons name={icon} size={25} color={tint} />
            </View>
            <Text numberOfLines={1} style={[styles.label, { color: colors.foreground }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 18,
    paddingTop: 22,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    boxShadow: '0px -6px 24px rgba(0, 0, 0, 0.15)',
  },
  option: { width: '25%', alignItems: 'center', gap: 7 },
  icon: { width: 58, height: 58, borderRadius: 29, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_500Medium', fontSize: 12, maxWidth: '96%' },
});
