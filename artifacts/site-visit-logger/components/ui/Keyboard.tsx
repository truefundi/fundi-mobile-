import { Ionicons } from '@expo/vector-icons';
import { usePathname } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  KeyboardAvoidingView,
  KeyboardController,
  KeyboardEvents,
  KeyboardStickyView,
  useKeyboardState,
} from 'react-native-keyboard-controller';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

/** Height of the bar with "Done" that sits on top of the keypad. */
export const DONE_BAR_HEIGHT = 44;
/** Room a screen's bottom button bar takes above the keypad. */
export const FOOTER_HEIGHT = 84;

export function useKeyboardVisible(): boolean {
  return useKeyboardState((state) => state.isVisible);
}

/** Hides the keypad without leaving the screen. Shown only while the keypad is open. */
export function KeyboardDoneRow() {
  const colors = useColors();
  const { t } = useLanguage();
  const visible = useKeyboardVisible();
  if (!visible) return null;
  return (
    <View style={[styles.doneRow, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.common.hideKeyboard}
        onPress={() => void KeyboardController.dismiss()}
        hitSlop={8}
        style={styles.done}
        testID="keyboard-done"
      >
        <Text style={[styles.doneText, { color: colors.primary }]}>{t.home.done}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.primary} />
      </Pressable>
    </View>
  );
}

/**
 * The "Done" bar of every screen, mounted once in the root layout. Chats keep
 * their message box there instead; a Modal covers it and brings its own row.
 */
export function KeyboardDoneBar() {
  const pathname = usePathname();
  const visible = useKeyboardVisible();
  if (!visible || pathname.startsWith('/chat/') || pathname === '/chatbot') return null;
  return (
    <KeyboardStickyView style={styles.doneBar}>
      <KeyboardDoneRow />
    </KeyboardStickyView>
  );
}

/** Fills the screen or Modal and leaves the keypad's space free at the bottom, on iPhone and Android. */
export function KeyboardSpace({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  if (Platform.OS === 'web') return <View style={[styles.fill, style]}>{children}</View>;
  return (
    <KeyboardAvoidingView behavior="padding" automaticOffset style={[styles.fill, style]}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** A bottom action bar that rises with the keypad, so its button can always be pressed. */
export function KeyboardFooter({ safeBottom, children }: { safeBottom: number; children: React.ReactNode }) {
  if (Platform.OS === 'web') return <>{children}</>;
  return <KeyboardStickyView offset={{ opened: safeBottom - DONE_BAR_HEIGHT }}>{children}</KeyboardStickyView>;
}

/** The scrolling part of a sheet in a Modal: brings the box being typed in into view. */
export function SheetScroll({ children, onContentSizeChange, ...props }: ScrollViewProps) {
  const scroll = useRef<ScrollViewInstance>(null);
  const area = useRef<React.ComponentRef<typeof View>>(null);
  const offset = useRef(0);

  const reveal = () => {
    const input = TextInput.State.currentlyFocusedInput();
    if (!input || !area.current) return;
    area.current.measureInWindow((_ax, areaTop, _aw, areaHeight) => {
      input.measureInWindow((_x, top, _w, height) => {
        const below = top + height + 12 - (areaTop + areaHeight);
        const above = areaTop + 12 - top;
        if (below > 0) scroll.current?.scrollTo({ y: offset.current + below, animated: true });
        else if (above > 0) scroll.current?.scrollTo({ y: Math.max(0, offset.current - above), animated: true });
      });
    });
  };
  const latest = useRef(reveal);
  useEffect(() => {
    latest.current = reveal;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const shown = KeyboardEvents.addListener('keyboardDidShow', () => {
      // After the sheet has taken its smaller size.
      timer = setTimeout(() => latest.current(), 60);
    });
    return () => {
      clearTimeout(timer);
      shown.remove();
    };
  }, []);

  return (
    <View ref={area} style={styles.sheetScroll} collapsable={false}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        {...props}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
        onContentSizeChange={(width, height) => {
          onContentSizeChange?.(width, height);
          // A note that grows by a line stays in view.
          if (KeyboardController.isVisible()) reveal();
        }}
      >
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheetScroll: { flexShrink: 1 },
  doneBar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  doneRow: { height: DONE_BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', borderTopWidth: 1, paddingHorizontal: 16 },
  done: { flexDirection: 'row', alignItems: 'center', gap: 4, height: DONE_BAR_HEIGHT },
  doneText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
});
