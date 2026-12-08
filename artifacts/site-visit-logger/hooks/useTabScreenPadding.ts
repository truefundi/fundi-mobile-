import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Bottom padding for a tab screen's scroll content.
 *
 * The tab bar floats over the screen (position: absolute), so the last rows of
 * every tab need enough room to scroll clear of it — not just the safe area.
 */
export function useTabScreenPadding(): number {
  const insets = useSafeAreaInsets();
  const safeBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 12 : 0);
  return Platform.OS === 'web' ? 108 : safeBottom + 94;
}
