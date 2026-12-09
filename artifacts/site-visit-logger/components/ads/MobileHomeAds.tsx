import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { fundiApi } from '@/services/fundi-api';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

type MobileHomeAd = {
  id: string;
  title: string;
  description: string;
  imageUrl: string | null;
  imageAlt: string | null;
  callToAction: string | null;
  targetUrl: string | null;
  badge: string;
  isLive: boolean;
};

const ROTATION_INTERVAL_MS = 5_000;

function absoluteImageUrl(imageUrl: string | null): string | null {
  if (!imageUrl) return null;
  if (/^https?:\/\//iu.test(imageUrl)) return imageUrl;

  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/u, '');
  if (!configuredUrl) return null;

  const apiRoot = configuredUrl.endsWith('/api/v1')
    ? configuredUrl.slice(0, -'/api/v1'.length)
    : configuredUrl;
  return `${apiRoot}${imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`}`;
}

export function MobileHomeAds() {
  const colors = useColors();
  const { t } = useLanguage();
  const [ads, setAds] = useState<MobileHomeAd[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const enterProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let active = true;
    void fundiApi<MobileHomeAd[]>(
      '/api/v1/ads?placement=MOBILE_HOME&role=CUSTOMER',
      { method: 'GET' },
    )
      .then((response) => {
        if (!active) return;
        const liveAds = response.filter((ad) => ad.isLive);
        setAds(liveAds);
        setActiveIndex(0);
      })
      .catch((error: unknown) => {
        if (active) console.error('Could not load mobile home advertisements.', error);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (ads.length < 2) return;
    const timer = setInterval(() => {
      enterProgress.setValue(1);
      setActiveIndex((current) => (current + 1) % ads.length);
      Animated.timing(enterProgress, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }).start();
    }, ROTATION_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [ads.length, enterProgress]);

  const ad = ads[activeIndex];
  const imageUri = useMemo(() => absoluteImageUrl(ad?.imageUrl ?? null), [ad?.imageUrl]);

  useEffect(() => {
    if (!ad) return;
    void fundiApi(`/api/v1/ads/${ad.id}/impression`).catch((error: unknown) => {
      console.warn('Could not record mobile ad impression.', error);
    });
  }, [ad]);

  if (!ad) return null;

  const openAd = async () => {
    if (!ad.targetUrl) return;
    void fundiApi(`/api/v1/ads/${ad.id}/click`).catch((error: unknown) => {
      console.warn('Could not record mobile ad click.', error);
    });
    try {
      await Linking.openURL(ad.targetUrl);
    } catch (error) {
      console.error('Could not open mobile ad destination.', error);
      Alert.alert(
        t.home.couldNotOpenPromotion,
        error instanceof Error ? error.message : t.home.tryAgainLater,
      );
    }
  };

  const content = (
    <>
      {imageUri ? (
        <Image
          accessibilityLabel={ad.imageAlt ?? ad.title}
          source={{ uri: imageUri }}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.primary }]} />
      )}
      <LinearGradient
        colors={['rgba(15, 23, 42, 0.9)', 'rgba(15, 23, 42, 0.52)', 'rgba(15, 23, 42, 0.08)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.adContent}>
        <View style={styles.copy}>
          <Text style={styles.sponsored}>{t.home.sponsored} · {ad.badge.replace(/_/gu, ' ')}</Text>
          <Text style={styles.title} numberOfLines={2}>{ad.title}</Text>
          <Text style={styles.description} numberOfLines={2}>{ad.description}</Text>
          {ad.targetUrl && ad.callToAction ? (
            <View style={styles.cta}>
              <Text style={styles.ctaText} numberOfLines={1}>{ad.callToAction}</Text>
              <Feather name="arrow-up-right" size={14} color="#ffffff" />
            </View>
          ) : null}
        </View>
        {!imageUri ? (
          <View style={styles.fallbackIcon}>
            <MaterialCommunityIcons name="wrench-outline" size={34} color="#ffffff" />
          </View>
        ) : null}
      </View>
    </>
  );

  const animatedStyle = {
    opacity: enterProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.65] }),
    transform: [
      {
        translateX: enterProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 22] }),
      },
    ],
  };

  return (
    <View accessibilityLabel={t.home.sponsoredPromotions} style={styles.container}>
      <Animated.View style={[styles.animated, animatedStyle]}>
        {ad.targetUrl ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${ad.title}. ${ad.callToAction ?? t.home.learnMore}`}
            testID={`mobile-home-ad-${ad.id}`}
            onPress={() => void openAd()}
            style={({ pressed }) => [styles.card, { opacity: pressed ? 0.88 : 1 }]}
          >
            {content}
          </Pressable>
        ) : (
          <View testID={`mobile-home-ad-${ad.id}`} style={styles.card}>
            {content}
          </View>
        )}
      </Animated.View>
      {ads.length > 1 ? (
        <View style={styles.pagination} accessibilityLabel={t.home.adPosition(activeIndex + 1, ads.length)}>
          {ads.map((item, index) => (
            <View
              key={item.id}
              style={[
                styles.dot,
                { backgroundColor: index === activeIndex ? colors.primary : colors.border },
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 9 },
  animated: { borderRadius: 18 },
  card: { height: 174, borderRadius: 18, overflow: 'hidden', justifyContent: 'center' },
  adContent: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 16 },
  copy: { flex: 1, alignItems: 'flex-start', justifyContent: 'center' },
  sponsored: { color: '#ffffff', fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.1 },
  title: { color: '#ffffff', fontFamily: 'Inter_700Bold', fontSize: 19, lineHeight: 24, marginTop: 7 },
  description: { color: 'rgba(255,255,255,0.9)', fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginTop: 4 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 9 },
  ctaText: { color: '#ffffff', fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  fallbackIcon: { width: 58, height: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginLeft: 8, backgroundColor: 'rgba(255,255,255,0.18)' },
  pagination: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
