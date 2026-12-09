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

const WORK_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Waiting for technician',
  HEADING_TO_LOCATION: 'Heading to location',
  ARRIVED: 'Arrived',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
};

export default function ChatsScreen() {
  const colors = useColors();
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
      setError(failure instanceof Error ? failure.message : 'Could not load chats.');
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    let active = true;
    const refreshRooms = async () => {
      try {
        await load();
      } catch (failure) {
        if (active) {
          setError(
            failure instanceof Error ? failure.message : 'Could not load chats.',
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
      <Stack.Screen options={{ title: 'Chats' }} />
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
        <Text style={[styles.eyebrow, { color: colors.primary }]}>MESSAGES</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>Job chats</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Chat with the other participant and follow job progress here.
        </Text>

        {loading ? (
          <SkeletonRows count={5} label="Loading your chats" testID="chats-loading" />
        ) : error && rooms.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="alert-circle" size={23} color={colors.destructive} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              Could not load chats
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
                Try again
              </Text>
            </Pressable>
          </View>
        ) : rooms.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="message-circle" size={23} color={colors.primary} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No job chats yet
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {isTechnician
                ? 'A chat opens here after you accept a job request.'
                : 'A chat opens here after a technician accepts your request.'}
            </Text>
          </View>
        ) : (
          <View style={styles.roomList}>
            {rooms.map((room) => {
              const otherParticipant = isTechnician
                ? room.job.customer.fullName
                : room.job.technician?.fullName ?? 'Technician';
              const service = room.job.service ?? 'Job';
              return (
                <Pressable
                  key={room.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${service} chat with ${otherParticipant}`}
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
                        {WORK_STATUS_LABEL[room.job.workStatus] ?? room.job.workStatus}
                      </Text>
                    </View>
                    <Text style={[styles.otherParticipant, { color: colors.mutedForeground }]} numberOfLines={1}>
                      With {otherParticipant}
                    </Text>
                    <Text style={[styles.description, { color: colors.mutedForeground }]} numberOfLines={2}>
                      {room.job.workStatus === 'ON_HOLD' && room.job.workStatusReason
                        ? `On hold: ${room.job.workStatusReason}`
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
