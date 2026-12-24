import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { vibrate } from '@/lib/haptics';

const NATIVE = Platform.OS !== 'web';
/** Pulling a message this far answers it when let go. */
const REPLY_AT = 56;
const MAX_PULL = 84;

/**
 * A message that is pulled to the right to reply to it. The pull only starts on
 * a clearly sideways drag, so the chat still scrolls and holding still opens the menu.
 */
export function SwipeToReply({
  children,
  onReply,
  enabled,
}: {
  children: React.ReactNode;
  onReply: () => void;
  enabled: boolean;
}) {
  const colors = useColors();
  const x = useRef(new Animated.Value(0)).current;
  // The handlers are made once: always use the latest message and permission.
  const latest = useRef({ onReply, enabled });
  useEffect(() => {
    latest.current = { onReply, enabled };
  });

  const pan = useMemo(() => {
    let armed = false;
    const settle = () => {
      armed = false;
      Animated.spring(x, { toValue: 0, useNativeDriver: NATIVE, bounciness: 4 }).start();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, g) => latest.current.enabled && g.dx > 12 && g.dx > Math.abs(g.dy) * 2,
      onPanResponderMove: (_event, g) => {
        x.setValue(Math.min(MAX_PULL, Math.max(0, g.dx)));
        const reached = g.dx >= REPLY_AT;
        if (reached && !armed) void vibrate();
        armed = reached;
      },
      onPanResponderRelease: () => {
        const reply = armed;
        settle();
        if (reply) latest.current.onReply();
      },
      onPanResponderTerminate: settle,
      onPanResponderTerminationRequest: () => false,
    });
  }, [x]);

  const shown = x.interpolate({ inputRange: [10, REPLY_AT], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    <View {...pan.panHandlers} testID="swipe-to-reply">
      <Animated.View
        pointerEvents="none"
        style={[styles.icon, { backgroundColor: colors.secondary, opacity: shown, transform: [{ scale: shown }] }]}
      >
        <Ionicons name="arrow-undo" size={16} color={colors.primary} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {
    position: 'absolute',
    left: 8,
    top: '50%',
    marginTop: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
