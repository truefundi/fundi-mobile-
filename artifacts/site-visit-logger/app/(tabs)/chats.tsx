import { Feather } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader } from '@/components/ui/AppHeader';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';
import { SkeletonRows } from '@/components/ui/Skeleton';

type ChatRoom = {
  id: string;
  jobId: string;
  status: string;
  updatedAt: string;
  unreadCount: number;
  firstUnreadMessageId: string | null;
  job: {
    status: string;
    workStatus: string;
    workStatusReason: string | null;
    description: string;
    service: string | null;
    customer: { fullName: string };
    technician: { fullName: string } | null;
  };
};


export default function ChatsScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const workStatusLabel: Record<string, string> = {
    PENDING: t.chat.waitingForTechnician,
    HEADING_TO_LOCATION: t.chat.headingToLocation,
    ARRIVED: t.chat.arrived,
    IN_PROGRESS: t.chat.inProgress,
    ON_HOLD: t.chat.onHold,
    COMPLETED: t.completed,
  };
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { account, apiRequest } = useAuth();
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await apiRequest<ChatRoom[]>('/api/v1/chat/rooms', {
      method: 'GET',
    });
    setRooms(result);
    setError('');
  }, [apiRequest]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t.chat.couldNotLoadChatsPeriod);
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [load, t]);

  useEffect(() => {
    let active = true;
    const refreshRooms = async () => {
      try {
        await load();
      } catch (failure) {
        if (active) {
          setError(
            failure instanceof Error ? failure.message : t.chat.couldNotLoadChatsPeriod,
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void refreshRooms();
    const interval = setInterval(() => {
      void refreshRooms();
    }, 15_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [load]);

  const isTechnician = account?.role === 'TECHNICIAN';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: t.chatsTitle }} />
      <AppHeader />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.primary}
          />
        }
      >
        <Text style={[styles.eyebrow, { color: colors.primary }]}>{t.messagesEyebrow.toUpperCase()}</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>{t.chat.jobChats}</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {t.chat.jobChatsSubtitle}
        </Text>

        {loading ? (
          <SkeletonRows count={5} label={t.chat.loadingYourChats} testID="chats-loading" />
        ) : error && rooms.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="alert-circle" size={23} color={colors.destructive} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {t.chat.couldNotLoadChats}
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {error}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void refresh()}
              style={[styles.retryButton, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.retryText, { color: colors.primaryForeground }]}>
                {t.tryAgain}
              </Text>
            </Pressable>
          </View>
        ) : rooms.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="message-circle" size={23} color={colors.primary} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {t.chat.noJobChatsYet}
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {isTechnician
                ? t.chat.chatOpensAfterYouAccept
                : t.chat.chatOpensAfterTechnicianAccepts}
            </Text>
          </View>
        ) : (
          <View style={styles.roomList}>
            {rooms.map((room) => {
              const otherParticipant = isTechnician
                ? room.job.customer.fullName
                : room.job.technician?.fullName ?? t.chat.technician;
              const service = room.job.service ?? t.chat.job;
              return (
                <Pressable
                  key={room.id}
                  accessibilityRole="button"
                  accessibilityLabel={t.chat.openChatWith(service, otherParticipant)}
                  testID={`job-chat-${room.jobId}`}
                  onPress={() => router.push(`/chat/${room.jobId}`)}
                  style={({ pressed }) => [
                    styles.roomCard,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <View style={[styles.roomIcon, { backgroundColor: colors.secondary }]}>
                    <Feather name="message-circle" size={19} color={colors.primary} />
                  </View>
                  <View style={styles.roomCopy}>
                    <View style={styles.roomHeading}>
                      <Text style={[styles.roomTitle, { color: colors.foreground }]} numberOfLines={1}>
                        {service}
                      </Text>
                      {room.unreadCount > 0 ? (
                        <View style={[styles.unreadBadge, { backgroundColor: colors.destructive }]}>
                          <Text style={styles.unreadCount}>
                            {room.unreadCount}
                          </Text>
                        </View>
                      ) : null}
                      <Text style={[styles.progress, { color: colors.primary }]}>
                        {workStatusLabel[room.job.workStatus] ?? room.job.workStatus}
                      </Text>
                    </View>
                    <Text style={[styles.otherParticipant, { color: colors.mutedForeground }]} numberOfLines={1}>
                      {t.chat.withName(otherParticipant)}
                    </Text>
                    <Text style={[styles.description, { color: colors.mutedForeground }]} numberOfLines={2}>
                      {room.job.workStatus === 'ON_HOLD' && room.job.workStatusReason
                        ? t.chat.onHoldReason(room.job.workStatusReason)
                        : room.job.description}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 8 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.2, marginTop: 8 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 25, letterSpacing: -0.5 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, marginBottom: 8 },
  center: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  emptyCard: { minHeight: 185, borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 9, padding: 20 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  retryButton: { minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, marginTop: 4 },
  retryText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  roomList: { gap: 10 },
  roomCard: { minHeight: 100, borderWidth: 1, borderRadius: 15, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11 },
  roomIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  roomCopy: { flex: 1, gap: 3 },
  roomHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roomTitle: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 14 },
  unreadBadge: { minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  unreadCount: { color: '#ffffff', fontFamily: 'Inter_700Bold', fontSize: 10 },
  progress: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  otherParticipant: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  description: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 15 },
});
