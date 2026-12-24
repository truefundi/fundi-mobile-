import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import {
  describeReply,
  type ChatContactPayload,
  type ChatLocationPayload,
  type ChatReaction,
  type ChatReplyPreview,
} from '@/lib/chat-rooms-api';
import { openMapNavigation } from '@/lib/location';
import { resolveRequestMediaUri } from '@/lib/requestMedia';

type InBubble = { textColor: string; metaColor: string; onLongPress?: () => void };

/** The answered message, above the answer. */
export function QuotedMessage({ reply, name, textColor }: { reply: ChatReplyPreview; name: string; textColor: string }) {
  return (
    <View style={[styles.quote, { backgroundColor: textColor + '1C', borderLeftColor: textColor }]} testID="quoted-message">
      <Text numberOfLines={1} style={[styles.quoteName, { color: textColor }]}>{name}</Text>
      <Text numberOfLines={2} style={[styles.quoteText, { color: textColor }]}>{describeReply(reply)}</Text>
    </View>
  );
}

/** Reactions under a bubble: each emoji once, with how many chose it. */
export function ReactionChips({ reactions, onPress }: { reactions: ChatReaction[]; onPress?: () => void }) {
  const colors = useColors();
  if (!reactions.length) return null;
  const emojis = [...new Set(reactions.map((r) => r.emoji))];
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityLabel={emojis.join(' ')}
      testID="message-reactions"
      style={[styles.reactions, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <Text style={styles.reactionText}>{emojis.join(' ')}</Text>
      {reactions.length > 1 ? (
        <Text style={[styles.reactionCount, { color: colors.mutedForeground }]}>{reactions.length}</Text>
      ) : null}
    </Pressable>
  );
}

export function LocationCard({ place, textColor, metaColor, onLongPress }: InBubble & { place: ChatLocationPayload }) {
  const { t } = useLanguage();
  const title = place.name || place.address || t.chat.location;
  return (
    <Pressable
      onPress={() => void openMapNavigation(place.latitude, place.longitude, place.address ?? place.name)}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${t.chat.openInMaps}`}
      testID="location-card"
      style={styles.card}
    >
      <View style={[styles.cardIcon, { backgroundColor: textColor + '22' }]}>
        <Ionicons name="location" size={22} color={textColor} />
      </View>
      <View style={styles.cardBody}>
        <Text numberOfLines={2} style={[styles.cardTitle, { color: textColor }]}>{title}</Text>
        {place.name && place.address ? (
          <Text numberOfLines={2} style={[styles.cardText, { color: metaColor }]}>{place.address}</Text>
        ) : null}
        <Text style={[styles.cardLink, { color: textColor }]}>{t.chat.openInMaps}</Text>
      </View>
    </Pressable>
  );
}

export function ContactCard({ contact, textColor, onLongPress }: InBubble & { contact: ChatContactPayload }) {
  const { t } = useLanguage();
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={350} style={styles.card} testID="contact-card">
      <ProfileAvatar name={contact.name} size={40} />
      <View style={styles.cardBody}>
        <Text numberOfLines={2} style={[styles.cardTitle, { color: textColor }]}>{contact.name}</Text>
        {contact.phoneNumbers.map((number) => (
          <Pressable
            key={number}
            onPress={() => void Linking.openURL(`tel:${number.replace(/[^\d+]/g, '')}`).catch(() => undefined)}
            onLongPress={onLongPress}
            delayLongPress={350}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${t.chat.call} ${number}`}
            style={styles.number}
          >
            <Ionicons name="call" size={13} color={textColor} />
            <Text style={[styles.cardLink, { color: textColor, marginTop: 0 }]}>{number}</Text>
          </Pressable>
        ))}
      </View>
    </Pressable>
  );
}

type VideoCardProps = InBubble & { uri: string | null; detail: string; pending: boolean };

/** A video in a bubble. It is only fetched once it is opened, and plays full screen. */
export function VideoCard({ uri, detail, pending, textColor, metaColor, onLongPress }: VideoCardProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        onLongPress={onLongPress}
        delayLongPress={350}
        disabled={!uri}
        accessibilityRole="button"
        accessibilityLabel={t.chat.playVideo}
        testID="video-card"
      >
        <View style={styles.video}>
          {pending ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <View style={styles.videoPlay}>
              <Ionicons name="play" size={26} color="#ffffff" style={styles.playNudge} />
            </View>
          )}
        </View>
        <View style={styles.videoMeta}>
          <Ionicons name="videocam" size={13} color={textColor} />
          <Text style={[styles.cardText, { color: metaColor }]}>{[t.chat.video, detail].filter(Boolean).join(' · ')}</Text>
        </View>
      </Pressable>
      {open && uri ? <VideoScreen uri={uri} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function VideoScreen({ uri, onClose }: { uri: string; onClose: () => void }) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    resolveRequestMediaUri(uri, 'mp4').then(
      (resolved) => active && setSource(resolved),
      (error) => {
        console.warn('Chat video could not be loaded.', error);
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [uri]);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={styles.videoScreen}>
        {source ? (
          <Video source={source} />
        ) : failed ? (
          <Text style={styles.videoFailed}>{t.chat.videoUnplayable}</Text>
        ) : (
          <ActivityIndicator color="#ffffff" size="large" />
        )}
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t.chat.close}
          testID="video-close"
          style={[styles.videoClose, { top: insets.top + 12 }]}
        >
          <Ionicons name="close" size={24} color="#ffffff" />
        </Pressable>
      </View>
    </Modal>
  );
}

function Video({ source }: { source: string }) {
  const player = useVideoPlayer(source, (created) => created.play());
  return <VideoView player={player} style={styles.videoView} nativeControls contentFit="contain" testID="chat-video" />;
}

const styles = StyleSheet.create({
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 6, minWidth: 120 },
  quoteName: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  quoteText: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, opacity: 0.85 },
  reactions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: -7,
    marginHorizontal: 10,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reactionText: { fontSize: 14, lineHeight: 19 },
  reactionCount: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200 },
  cardIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  cardBody: { flexShrink: 1 },
  cardTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 19 },
  cardText: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16 },
  cardLink: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 4, textDecorationLine: 'underline' },
  number: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 5 },
  video: { width: 220, height: 140, borderRadius: 10, backgroundColor: '#111827', alignItems: 'center', justifyContent: 'center' },
  videoPlay: { width: 50, height: 50, borderRadius: 25, backgroundColor: 'rgba(255, 255, 255, 0.25)', alignItems: 'center', justifyContent: 'center' },
  playNudge: { marginLeft: 3 },
  videoMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  videoScreen: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  videoView: { width: '100%', height: '100%' },
  videoFailed: { color: '#ffffff', fontFamily: 'Inter_500Medium', fontSize: 14 },
  videoClose: { position: 'absolute', right: 18, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0, 0, 0, 0.55)', alignItems: 'center', justifyContent: 'center' },
});
