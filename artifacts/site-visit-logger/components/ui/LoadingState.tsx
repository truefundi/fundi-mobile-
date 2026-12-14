import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SkeletonBlock, SkeletonCards } from '@/components/ui/Skeleton';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

type Props = {
  label?: string;
  /** Fills the whole screen; otherwise sits inline in a list. */
  fullScreen?: boolean;
};

/**
 * Placeholder cards in the shape of a list while it loads, instead of a blank
 * screen or a spinner. The label is read out by screen readers.
 */
export function LoadingState({ label, fullScreen }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  return (
    <View style={[fullScreen ? styles.fullScreen : styles.inline, fullScreen ? { backgroundColor: colors.background } : null]}>
      {fullScreen ? (
        <View style={styles.heading}>
          <SkeletonBlock width={90} height={10} />
          <SkeletonBlock width="65%" height={22} />
          <SkeletonBlock width="85%" />
        </View>
      ) : null}
      <SkeletonCards count={fullScreen ? 4 : 3} label={label ?? t.common.loading} />
    </View>
  );
}

const styles = StyleSheet.create({
  fullScreen: { flex: 1, gap: 22, paddingHorizontal: 20, paddingTop: 64 },
  inline: { paddingVertical: 8 },
  heading: { gap: 10 },
});
