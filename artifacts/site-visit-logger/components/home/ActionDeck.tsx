import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import { Animated, LayoutAnimation, PanResponder, Platform, Pressable, StyleSheet, Text, UIManager, View } from 'react-native';
import type { Job } from '@/constants/jobs';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import type { JobSummary } from '@/lib/job-summary';

if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);

export type DeckItem = { job: Job; summary: JobSummary };

/** Cards drawn behind the front one while the deck is closed. */
const PEEK = 2;
/** How far each card behind shows below the one in front of it. */
const PEEK_OFFSET = 14;
/** How much narrower each card behind is, per side. */
const PEEK_INSET = 12;

type Props = {
  /** Newest first: the first item is the front card. */
  items: DeckItem[];
  onOpen: (job: Job) => void;
  /** Removes cards from Home (the requests themselves stay). */
  onDismiss: (items: DeckItem[]) => void;
};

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
function SwipeToDismiss({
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
      onDismiss();
    });
  };

  React.useEffect(() => {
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

/**
 * Requests waiting on the client, as a pile of cards: the newest in front, the
 * rest peeking out behind it, and a count on top. Tapping the header fans the
 * pile out into a list (and back).
 */
export function ActionDeck({ items, onOpen, onDismiss }: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  // Every card slides out on "Clear all", a little after the one above it.
  const [clearing, setClearing] = useState(false);
  const cleared = useRef(0);
  if (!items.length) return null;

  const clearAll = () => {
    if (clearing) return;
    cleared.current = 0;
    setClearing(true);
  };
  const removeOne = (item: DeckItem) => {
    if (!clearing) {
      onDismiss([item]);
      return;
    }
    // During "Clear all", remove them together once the last has slid away.
    cleared.current += 1;
    if (cleared.current >= items.length) {
      onDismiss(items);
      setClearing(false);
      setOpen(false);
    }
  };

  const total = items.length;
  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((value) => !value);
  };
  const behind = open ? 0 : Math.min(PEEK, total - 1);

  const card = (item: DeckItem, index: number) => (
    <SwipeToDismiss
      key={item.job.id}
      onDismiss={() => removeOne(item)}
      leaving={clearing}
      label={t.home.removeCard}
      testID={`home-deck-swipe-${index}`}
    >
    {(wasDragged) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.home.deckCardA11y(index + 1, total, item.job.service, item.summary.label, item.summary.hint)}
      testID={`home-deck-card-${index}`}
      onPress={() => {
        if (!wasDragged()) onOpen(item.job);
      }}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.primary, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      {total > 1 ? (
        <View style={[styles.corner, { backgroundColor: colors.primary }]} testID={`home-deck-position-${index}`}>
          <Text style={[styles.cornerText, { color: colors.primaryForeground }]}>
            {index + 1}/{total}
          </Text>
        </View>
      ) : null}
      <View style={styles.copy}>
        <Text style={[styles.kicker, { color: colors.primary }]} numberOfLines={1}>
          {item.summary.label.toUpperCase()}
        </Text>
        <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
          {item.job.service}
        </Text>
        <Text style={[styles.hint, { color: colors.mutedForeground }]} numberOfLines={2}>
          {item.summary.hint}
        </Text>
      </View>
      <View style={[styles.openPill, { backgroundColor: colors.secondary }]}>
        <Text style={[styles.openText, { color: colors.primary }]}>{t.home.open}</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.primary} />
      </View>
    </Pressable>
    )}
    </SwipeToDismiss>
  );

  return (
    <View testID="home-action-deck">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${t.home.requestsNeedYou(total)}. ${open ? t.home.stackThem : t.home.showAll}`}
        disabled={total === 1}
        onPress={toggle}
        hitSlop={6}
        style={styles.header}
        testID="home-deck-toggle"
      >
        <View style={[styles.countBadge, { backgroundColor: colors.primary }]}>
          <Text style={[styles.countText, { color: colors.primaryForeground }]}>{total}</Text>
        </View>
        <Text style={[styles.headerText, { color: colors.foreground }]}>
          {t.home.needsYou(total)}
        </Text>
        {total > 1 ? (
          <View style={styles.headerAction}>
            <Text style={[styles.headerActionText, { color: colors.primary }]}>{open ? t.home.stack : t.home.showAll}</Text>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={colors.primary} />
          </View>
        ) : null}
      </Pressable>

      {open ? (
        <View style={styles.list}>
          {total > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.home.clearAllA11y(total)}
              onPress={clearAll}
              hitSlop={8}
              style={styles.clearAll}
              testID="home-deck-clear-all"
            >
              <Ionicons name="close-circle-outline" size={15} color={colors.destructive} />
              <Text style={[styles.clearAllText, { color: colors.destructive }]}>{t.home.clearAll}</Text>
            </Pressable>
          ) : null}
          {items.map(card)}
        </View>
      ) : (
        <View style={{ paddingBottom: behind * PEEK_OFFSET }}>
          {/* The cards behind, smaller and lighter the further back. */}
          {Array.from({ length: behind }, (_, i) => behind - i).map((depth) => (
            // Tapping a card behind fans the pile out.
            <Pressable
              key={`peek-${depth}`}
              onPress={toggle}
              accessibilityRole="button"
              accessibilityLabel={t.home.showAllRequests(total)}
              testID={`home-deck-peek-${depth}`}
              style={[
                styles.peek,
                {
                  // Same height as the front card, shifted down by its depth.
                  top: depth * PEEK_OFFSET,
                  bottom: (behind - depth) * PEEK_OFFSET,
                  left: depth * PEEK_INSET,
                  right: depth * PEEK_INSET,
                  backgroundColor: colors.secondary,
                  borderColor: colors.primary + (depth === 1 ? '99' : '66'),
                  opacity: depth === 1 ? 1 : 0.8,
                  elevation: 4 - depth,
                },
              ]}
            />
          ))}
          <View style={styles.front}>{card(items[0], 0)}</View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  countBadge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  headerText: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 15 },
  headerAction: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  headerActionText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  list: { gap: 10 },
  clearAll: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -2 },
  clearAllText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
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
  peek: {
    position: 'absolute',
    borderWidth: 1.5,
    borderRadius: 14,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  front: {
    borderRadius: 14,
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 14,
    paddingTop: 16,
    overflow: 'hidden',
  },
  corner: {
    position: 'absolute',
    top: 0,
    right: 0,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderBottomLeftRadius: 10,
  },
  cornerText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  copy: { flex: 1, paddingRight: 28 },
  kicker: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 16, marginTop: 5 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginTop: 3 },
  openPill: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 16, paddingLeft: 12, paddingRight: 8, paddingVertical: 7 },
  openText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});
