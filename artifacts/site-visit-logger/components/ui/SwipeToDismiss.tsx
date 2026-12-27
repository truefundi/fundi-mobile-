import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, LayoutAnimation, PanResponder, Platform, StyleSheet, Text, UIManager, View } from 'react-native';
import { useColors } from '@/hooks/useColors';

if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);

const NATIVE = Platform.OS !== 'web';
/** A swipe past this share of the card's width removes it. */
const DISMISS_SHARE = 0.35;
/** A quick flick removes it even when shorter. */
const FLICK = 0.6;
const SLIDE_MS = 220;

/** Collapses the gap a removed card leaves, smoothly. */
function animateLayout() {
  LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
}

/**
 * A card that slides away sideways. The swipe only starts on a clearly
 * horizontal drag, so the page still scrolls and a tap still opens the card.
 */
export function SwipeToDismiss({
  children,
  onDismiss,
  leaving,
  label,
  testID,
}: {
  /** Given a check for "this was a drag", so the card is not also opened as a tap. */
  children: (wasDragged: () => boolean) => React.ReactNode;
  onDismiss: () => void;
  /** Set by "Clear all": slide out without a swipe. */
  leaving?: boolean;
  label: string;
  testID?: string;
}) {
  const colors = useColors();
  const x = useRef(new Animated.Value(0)).current;
  const width = useRef(0);
  const gone = useRef(false);
  // The swipe handlers are made once, but the card changes under them: always call the latest.
  const latestDismiss = useRef(onDismiss);
  useEffect(() => {
    latestDismiss.current = onDismiss;
  });
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  // A drag must not also open the card: browsers send a click when it ends.
  const lastDrag = useRef(0);
  const wasDragged = () => Date.now() - lastDrag.current < 400;

  const slideOut = (direction: 1 | -1) => {
    if (gone.current) return;
    gone.current = true;
    Animated.timing(x, {
      toValue: direction * (width.current || 400),
      duration: SLIDE_MS,
      useNativeDriver: NATIVE,
    }).start(() => {
      animateLayout();
      latestDismiss.current();
      // Still here: an update arrived meanwhile and the card is needed after all.
      settle.current = setTimeout(() => {
        gone.current = false;
        Animated.spring(x, { toValue: 0, useNativeDriver: NATIVE }).start();
      }, 600);
    });
  };

  useEffect(() => {
    if (leaving) slideOut(1);
    // Only a new "Clear all" starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_e, g) => {
          lastDrag.current = Date.now();
          x.setValue(g.dx);
        },
        onPanResponderRelease: (_e, g) => {
          lastDrag.current = Date.now();
          const far = Math.abs(g.dx) > (width.current || 300) * DISMISS_SHARE;
          const flicked = Math.abs(g.vx) > FLICK && Math.abs(g.dx) > 30;
          if (far || flicked) slideOut(g.dx > 0 ? 1 : -1);
          else Animated.spring(x, { toValue: 0, useNativeDriver: NATIVE, bounciness: 6 }).start();
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: NATIVE }).start(),
        onPanResponderTerminationRequest: () => false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const opacity = x.interpolate({ inputRange: [-300, 0, 300], outputRange: [0.2, 1, 0.2], extrapolate: 'clamp' });
  const hintOpacity = x.interpolate({ inputRange: [-60, -15, 0, 15, 60], outputRange: [1, 0, 0, 0, 1], extrapolate: 'clamp' });

  return (
    <View
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
      accessible={false}
      testID={testID}
    >
      {/* What a swipe does, shown behind the card as it moves. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.swipeHint, { backgroundColor: colors.destructive + '1F', borderColor: colors.destructive, opacity: hintOpacity }]}
      >
        <Ionicons name="trash-outline" size={18} color={colors.destructive} />
        <Text style={[styles.swipeHintText, { color: colors.destructive }]}>{label}</Text>
        <View style={{ flex: 1 }} />
        <Text style={[styles.swipeHintText, { color: colors.destructive }]}>{label}</Text>
        <Ionicons name="trash-outline" size={18} color={colors.destructive} />
      </Animated.View>
      <Animated.View
        style={{ transform: [{ translateX: x }], opacity }}
        accessibilityActions={[{ name: 'dismiss', label }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'dismiss') slideOut(1);
        }}
        {...pan.panHandlers}
      >
        {children(wasDragged)}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  swipeHint: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 16,
  },
  swipeHintText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});
