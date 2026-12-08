import { Platform, StatusBar, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Unified responsive metrics for all Android versions/devices (320dp–480dp,
 * gesture & 3-button nav, edge-to-edge) and all iPhones (SE through Pro Max).
 */
export function useResponsive() {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const isCompact = width < 360;
  const isShort = height < 700;
  const isWide = width >= 430;

  // Horizontal screen gutter scales down gently on narrow phones so cards never crowd.
  const gutter = isCompact ? 14 : 20;
  const contentWidth = Math.min(width, 560) - gutter * 2;

  // Older Android builds occasionally report insets.top = 0 before layout settles;
  // fall back to StatusBar.currentHeight so headers never slip under the status bar.
  const androidStatusBar = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
  const safeTop = Platform.OS === 'web' ? 8 : Math.max(insets.top, androidStatusBar);
  const safeBottom = Platform.OS === 'web' ? 16 : Math.max(insets.bottom, 12);

  return {
    width,
    height,
    fontScale,
    insets,
    isCompact,
    isShort,
    isWide,
    gutter,
    contentWidth,
    safeTop,
    safeBottom,
  };
}
