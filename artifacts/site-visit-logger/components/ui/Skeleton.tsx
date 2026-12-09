import React, { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Platform, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

/**
 * Placeholders in the shape of the content that is on its way, shown on a
 * screen's first load instead of a spinner. Wrap blocks in <Skeleton> so they
 * pulse together, or use one of the ready-made layouts below.
 */

type BlockProps = {
  width?: DimensionValue;
  height?: number;
  /** Defaults to a pill; pass a number for cards, avatars and images. */
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

/** One grey shape. It does not animate on its own; <Skeleton> pulses its children. */
export function SkeletonBlock({ width = '100%', height = 12, radius, style }: BlockProps) {
  const colors = useColors();
  return <View style={[{ width, height, borderRadius: radius ?? height / 2, backgroundColor: colors.muted }, style]} />;
}

type SkeletonProps = {
  /** Read out by screen readers, e.g. "Loading your chats". */
  label?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** Pulses everything inside it and announces that the content is loading. */
export function Skeleton({ label, children, style, testID }: SkeletonProps) {
  const { t } = useLanguage();
  const pulse = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? t.common.loadingShort}
      testID={testID}
      style={[{ opacity: pulse }, style]}
    >
      {children}
    </Animated.View>
  );
}

type ListProps = { count?: number; label?: string; testID?: string; style?: StyleProp<ViewStyle> };

function useCardStyle(): ViewStyle {
  const colors = useColors();
  return { backgroundColor: colors.card, borderColor: colors.border };
}

/** A list of rows: a round picture, two lines of text and a short tag. Chats, notifications, payment methods. */
export function SkeletonRows({ count = 4, label, testID, style }: ListProps) {
  const card = useCardStyle();
  return (
    <Skeleton label={label} testID={testID} style={[styles.list, style]}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[styles.row, card]}>
          <SkeletonBlock width={44} height={44} radius={22} />
          <View style={styles.rowCopy}>
            <SkeletonBlock width={index % 2 ? '55%' : '70%'} height={14} />
            <SkeletonBlock width={index % 2 ? '85%' : '60%'} />
          </View>
          <SkeletonBlock width={38} height={10} />
        </View>
      ))}
    </Skeleton>
  );
}

/** A list of cards with a header and a footer line. Technicians, ratings, jobs, services offered. */
export function SkeletonCards({ count = 3, label, testID, style }: ListProps) {
  const card = useCardStyle();
  return (
    <Skeleton label={label} testID={testID} style={[styles.list, style]}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[styles.card, card]}>
          <View style={styles.cardHeader}>
            <SkeletonBlock width={44} height={44} radius={22} />
            <View style={styles.rowCopy}>
              <SkeletonBlock width={130} height={14} />
              <SkeletonBlock width={90} />
            </View>
            <SkeletonBlock width={64} height={22} />
          </View>
          <View style={[styles.cardFooter, { borderTopColor: card.borderColor }]}>
            <SkeletonBlock width={84} />
            <SkeletonBlock width={64} />
            <SkeletonBlock width={60} height={22} />
          </View>
        </View>
      ))}
    </Skeleton>
  );
}

/** A two-column grid of tiles: an icon, a title and two short lines. The service catalogue. */
export function SkeletonTiles({ count = 6, label, testID, style }: ListProps) {
  const card = useCardStyle();
  return (
    <Skeleton label={label} testID={testID} style={[styles.grid, style]}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[styles.tile, card]}>
          <SkeletonBlock width={48} height={48} radius={14} />
          <SkeletonBlock width="75%" height={14} style={styles.tileTitle} />
          <SkeletonBlock width="60%" />
          <SkeletonBlock width="50%" />
        </View>
      ))}
    </Skeleton>
  );
}

/** One wide card with a picture on top and a line of text below. Adverts and banners. */
export function SkeletonBanner({ label, testID, style }: Omit<ListProps, 'count'>) {
  const card = useCardStyle();
  return (
    <Skeleton label={label} testID={testID} style={style}>
      <View style={[styles.banner, card]}>
        <SkeletonBlock height={124} radius={0} />
        <View style={styles.bannerCopy}>
          <View style={styles.rowCopy}>
            <SkeletonBlock width="55%" height={14} />
            <SkeletonBlock width="85%" />
          </View>
          <SkeletonBlock width={92} height={30} radius={10} />
        </View>
      </View>
    </Skeleton>
  );
}

/** A profile page: a large picture, name, three figures, then blocks of text. */
export function SkeletonProfile({ label, testID, style }: Omit<ListProps, 'count'>) {
  const card = useCardStyle();
  return (
    <Skeleton label={label} testID={testID} style={[styles.profile, style]}>
      <SkeletonBlock width={88} height={88} radius={44} />
      <SkeletonBlock width={170} height={18} />
      <SkeletonBlock width={120} />
      <View style={styles.statRow}>
        {[0, 1, 2].map((index) => (
          <View key={index} style={[styles.stat, card]}>
            <SkeletonBlock width={40} height={18} />
            <SkeletonBlock width={56} height={10} />
          </View>
        ))}
      </View>
      {[0, 1].map((index) => (
        <View key={index} style={[styles.card, styles.profileCard, card]}>
          <SkeletonBlock width={110} height={14} />
          <SkeletonBlock />
          <SkeletonBlock width="90%" />
          <SkeletonBlock width="65%" />
        </View>
      ))}
    </Skeleton>
  );
}

/** A conversation: the request card, then message bubbles on both sides. */
export function SkeletonChat({ label, testID, style }: Omit<ListProps, 'count'>) {
  const card = useCardStyle();
  const bubbles: Array<{ mine: boolean; width: DimensionValue; height: number }> = [
    { mine: false, width: '62%', height: 44 },
    { mine: true, width: '48%', height: 36 },
    { mine: false, width: '70%', height: 60 },
    { mine: true, width: '56%', height: 36 },
  ];
  return (
    <Skeleton label={label} testID={testID} style={[styles.chat, style]}>
      <View style={[styles.card, card]}>
        <View style={styles.cardHeader}>
          <SkeletonBlock width={64} height={64} radius={12} />
          <View style={styles.rowCopy}>
            <SkeletonBlock width="60%" height={14} />
            <SkeletonBlock width="80%" />
            <SkeletonBlock width="45%" />
          </View>
        </View>
      </View>
      {bubbles.map((bubble, index) => (
        <SkeletonBlock
          key={index}
          width={bubble.width}
          height={bubble.height}
          radius={16}
          style={{ alignSelf: bubble.mine ? 'flex-end' : 'flex-start' }}
        />
      ))}
    </Skeleton>
  );
}

/** A few lines of text, for a small panel inside a page. */
export function SkeletonLines({ count = 3, label, testID, style }: ListProps) {
  return (
    <Skeleton label={label} testID={testID} style={[styles.lines, style]}>
      {Array.from({ length: count }, (_, index) => (
        <SkeletonBlock key={index} width={index === count - 1 ? '55%' : index % 2 ? '85%' : '100%'} />
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 14 },
  rowCopy: { flex: 1, gap: 8 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 11 },
  tile: { width: '48.4%', minHeight: 145, borderWidth: 1, borderRadius: 16, padding: 13, gap: 8 },
  tileTitle: { marginTop: 6 },
  banner: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  bannerCopy: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  profile: { alignItems: 'center', gap: 12, paddingTop: 12 },
  statRow: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 6 },
  stat: { flex: 1, alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingVertical: 14 },
  profileCard: { alignSelf: 'stretch' },
  chat: { gap: 12, padding: 16 },
  lines: { gap: 9, paddingVertical: 6 },
});
