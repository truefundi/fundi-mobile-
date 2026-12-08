import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

export type TransitionDirection = 'forward' | 'back';

type Props = {
  /** Changing this key triggers a smooth directional slide + fade entrance. */
  stepKey: string;
  direction?: TransitionDirection;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/**
 * Native-driver 60fps directional slide + fade transition for multi-step auth flows.
 * Forward slides gently from the right; back slides gently from the left.
 */
export function AuthStepTransition({
  stepKey,
  direction = 'forward',
  style,
  children,
}: Props) {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const startOffset = direction === 'forward' ? 90 : -90;
    opacity.setValue(0.15);
    translateX.setValue(startOffset);

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 440,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateX, {
        toValue: 0,
        duration: 520,
        easing: Easing.out(Easing.poly(4)),
        useNativeDriver: true,
      }),
    ]).start();
  }, [stepKey, direction, opacity, translateX]);

  return (
    <Animated.View
      style={[
        styles.container,
        style,
        {
          opacity,
          transform: [{ translateX }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
