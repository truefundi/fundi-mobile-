import React, { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { localeTag, tr } from '@/i18n';
import { fetchMyTechnicianRatings, type MyTechnicianRating, type MyTechnicianRatings } from '@/lib/ratings-api';
import { SkeletonCards } from '@/components/ui/Skeleton';

const PAGE_SIZE = 20;
const STAR_COLOR = '#F59E0B';

function Stars({ score, size = 14 }: { score: number | null; size?: number }) {
  const { t } = useLanguage();
  const filled = Math.round(score ?? 0);
  return (
    <View style={styles.stars} accessibilityLabel={score === null ? t.work.notScored : t.work.outOfFive(score.toFixed(1))}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons key={star} name={star <= filled ? 'star' : 'star-outline'} size={size} color={STAR_COLOR} />
      ))}
    </View>
  );
}

/** A technician's own ratings: the averages, then every rating with its comment. */
export default function MyRatingsScreen() {
  const colors = useColors();
  const { t, language } = useLanguage();
  const router = useRouter();
  const [ratings, setRatings] = useState<MyTechnicianRatings | null>(null);
  const [rows, setRows] = useState<MyTechnicianRating[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback((page: number) => {
    let cancelled = false;
    if (page > 1) setLoadingMore(true);
    fetchMyTechnicianRatings(page, PAGE_SIZE)
      .then((result) => {
        if (cancelled) return;
        setRatings(result);
        setRows((current) => (page === 1 ? result.data : [...current, ...result.data]));
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : tr().work.loadRatingsFailed);
      })
      .finally(() => {
        if (!cancelled) setLoadingMore(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useFocusEffect(useCallback(() => load(1), [load]));

  const summary = ratings?.summary;
  const hasMore = ratings ? ratings.pagination.page < ratings.pagination.totalPages : false;

  return (
    <StageScreen
      eyebrow={t.work.yourWorkEyebrow}
      title={t.work.ratingsTitle}
      subtitle={t.work.ratingsSubtitle}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
    >
      {error ? (
        <View style={styles.errorWrap}>
          <Text accessibilityRole="alert" style={[styles.muted, { color: colors.destructive }]} testID="my-ratings-error">
            {error}
          </Text>
          <Button label={t.tryAgain} variant="outline" size="small" onPress={() => load(1)} />
        </View>
      ) : null}

      {!ratings && !error ? (
        <SkeletonCards count={3} label={t.work.loadingRatings} testID="my-ratings-loading" />
      ) : null}

      {summary && summary.ratingCount === 0 ? (
        <EmptyState
          icon="star"
          title={t.work.noRatingsTitle}
          text={t.work.noRatingsText}
        />
      ) : null}

      {summary && summary.ratingCount > 0 ? (
        <>
          <SectionCard title={t.work.overall}>
            <View style={styles.overall}>
              <Text style={[styles.average, { color: colors.foreground }]} testID="my-ratings-average">
                {summary.averageScore !== null ? summary.averageScore.toFixed(1) : '–'}
              </Text>
              <View style={styles.overallCopy}>
                <Stars score={summary.averageScore} size={18} />
                <Text style={[styles.muted, { color: colors.mutedForeground }]}>
                  {t.work.ratingCount(summary.ratingCount)}
                </Text>
              </View>
            </View>
            {summary.items.map((item) => (
              <View key={item.name} style={styles.itemRow}>
                <Text style={[styles.itemName, { color: colors.foreground }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <View style={[styles.track, { backgroundColor: colors.muted }]}>
                  <View
                    style={[styles.fill, { backgroundColor: colors.primary, width: `${((item.averageScore ?? 0) / 5) * 100}%` }]}
                  />
                </View>
                <Text style={[styles.itemScore, { color: colors.foreground }]}>
                  {item.averageScore !== null ? item.averageScore.toFixed(1) : '–'}
                </Text>
              </View>
            ))}
          </SectionCard>

          {rows.map((rating) => (
            <View
              key={rating.id}
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              testID="my-rating"
            >
              <View style={styles.cardHead}>
                <Stars score={rating.averageScore} />
                <Text style={[styles.cardScore, { color: colors.foreground }]}>
                  {rating.averageScore !== null ? rating.averageScore.toFixed(1) : '–'}
                </Text>
                <Text style={[styles.cardMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {[rating.job?.serviceCategory?.name, new Date(rating.submittedAt).toLocaleDateString(localeTag(language))]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {rating.comment ? (
                <Text style={[styles.comment, { color: colors.foreground }]}>&ldquo;{rating.comment}&rdquo;</Text>
              ) : (
                <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t.work.noComment}</Text>
              )}
              {rating.responses.length ? (
                <View style={[styles.responses, { borderTopColor: colors.border }]}>
                  {rating.responses.map((response) => (
                    <View key={response.itemId} style={styles.responseRow}>
                      <Text style={[styles.muted, { color: colors.mutedForeground, flex: 1 }]} numberOfLines={1}>
                        {response.item}
                      </Text>
                      <Stars score={response.score} size={12} />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ))}

          {hasMore ? (
            <Button
              label={loadingMore ? t.work.loading : t.work.showMore}
              variant="outline"
              size="small"
              disabled={loadingMore}
              onPress={() => load((ratings?.pagination.page ?? 1) + 1)}
            />
          ) : null}
        </>
      ) : null}
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: 'row', gap: 1 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  errorWrap: { gap: 10, alignItems: 'flex-start' },
  overall: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  average: { fontFamily: 'Inter_700Bold', fontSize: 40, letterSpacing: -1 },
  overallCopy: { gap: 4 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  itemName: { fontFamily: 'Inter_500Medium', fontSize: 13, width: 130 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  itemScore: { fontFamily: 'Inter_600SemiBold', fontSize: 13, width: 28, textAlign: 'right' },
  card: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardScore: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  cardMeta: { fontFamily: 'Inter_400Regular', fontSize: 12, flex: 1, textAlign: 'right' },
  comment: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  responses: { borderTopWidth: 1, paddingTop: 8, gap: 5 },
  responseRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
