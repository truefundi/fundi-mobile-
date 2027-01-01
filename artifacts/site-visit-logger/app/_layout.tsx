import React, { useEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { KeyboardDoneBar } from '@/components/ui/Keyboard';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack, useRouter, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { loadPickerRecovery, type PickerNote } from '@/lib/picker-recovery';
import { usePushNotifications } from '@/lib/push-notifications';
import { FundiProvider } from '@/context/FundiContext';
import { ProfileProvider } from '@/context/ProfileContext';
import { WorkProvider } from '@/context/WorkContext';
import { configureApi, checkApiHealth } from '@/lib/api';
import { ChatProvider } from '@/context/ChatContext';
import { ChatRoomsProvider } from '@/context/ChatRoomsContext';
import { NewMessageNotice } from '@/components/chat/NewMessageNotice';
import { NotificationProvider } from '@/context/NotificationContext';
import { AdsProvider } from '@/context/AdsContext';
import { DisputeProvider } from '@/context/DisputeContext';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { LanguageProvider, useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function StartupLoader() {
  const colors = useColors();
  const { t } = useLanguage();
  const progress = React.useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]),
    );

    animation.start();
    return () => animation.stop();
  }, [progress]);

  return (
    <View style={[styles.startup, { backgroundColor: colors.background }]} accessibilityLabel={t.common.loadingApp} accessibilityRole="progressbar">
      <Image
        source={require('../assets/images/fundilogo-transparent.png')}
        style={styles.logo}
        resizeMode="contain"
      />
      <View style={styles.progressTrack}>
        <Animated.View
          style={[
            styles.progressBall,
            {
              transform: [
                {
                  translateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-14, 14],
                  }),
                },
              ],
            },
          ]}
        />
      </View>
    </View>
  );
}

/**
 * The whole app sits behind the account session: the guards below decide
 * which half of the stack exists, so a signed-out customer cannot reach a job
 * screen and signing out drops straight back to sign-in.
 */
function RootLayoutNav() {
  const { account, isHydrated } = useAuth();
  const { isDark } = useTheme();
  const colors = useColors();
  const { t } = useLanguage();
  usePushNotifications(isHydrated && !!account);

  useEffect(() => {
    if (isHydrated) SplashScreen.hideAsync();
  }, [isHydrated]);

  // Android may have closed the app behind the camera or a picker: go back to that screen.
  const router = useRouter();
  const [recovery, setRecovery] = useState<{ note: PickerNote | null } | null>(null);
  const accountId = account?.id;
  useEffect(() => {
    if (!isHydrated || recovery) return;
    void loadPickerRecovery(accountId).then((note) => setRecovery({ note }));
  }, [isHydrated, recovery, accountId]);
  useEffect(() => {
    const note = recovery?.note;
    if (note) router.navigate({ pathname: note.pathname, params: note.params } as Href);
  }, [recovery, router]);

  // Nothing is routed until we know whether there is a session to restore.
  if (!isHydrated || !recovery) return <StartupLoader />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerBackTitle: t.common.back,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
      <Stack.Protected guard={!account}>
        <Stack.Screen name="sign-in" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!account}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="select-technician" options={{ headerShown: false }} />
        <Stack.Screen name="technician/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="checkout/verify-phone" options={{ headerShown: false }} />
        <Stack.Screen name="checkout/payment" options={{ headerShown: false }} />
        <Stack.Screen name="checkout/sos-dispatch" options={{ headerShown: false }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        {/* Every screen below draws its own back control, so the stack header is off. */}
        <Stack.Screen name="request" options={{ headerShown: false }} />
        <Stack.Screen name="job/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="invoice/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="payments" options={{ headerShown: false }} />
        <Stack.Screen name="my-ratings" options={{ headerShown: false }} />
        <Stack.Screen name="company" options={{ headerShown: false }} />
        <Stack.Screen name="add-service" options={{ headerShown: false }} />
        <Stack.Screen name="disputes" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ headerShown: false }} />
        <Stack.Screen name="edit-profile" options={{ headerShown: false }} />
        <Stack.Screen name="profile-edit" options={{ headerShown: false }} />
        <Stack.Screen name="verify-number" options={{ headerShown: false }} />
        <Stack.Screen name="saved-locations" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ headerShown: false }} />
        <Stack.Screen name="change-pin" options={{ headerShown: false }} />
        <Stack.Screen name="help" options={{ headerShown: false }} />
        <Stack.Screen name="chatbot" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
      {account ? <NewMessageNotice /> : null}
      <KeyboardDoneBar />
    </View>
  );
}

const styles = StyleSheet.create({
  startup: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  logo: {
    width: 128,
    height: 128,
  },
  progressTrack: {
    width: 44,
    height: 12,
    marginTop: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBall: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#f97316',
  },
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    configureApi();
    void checkApiHealth().catch(() => undefined);
  }, []);

  if (!fontsLoaded && !fontError) return <StartupLoader />;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <LanguageProvider>
            <AuthProvider>
            <NotificationProvider>
              <ProfileProvider>
                <FundiProvider>
                  <WorkProvider>
                    <ChatProvider>
                      <AdsProvider>
                        <DisputeProvider>
                          <ChatRoomsProvider>
                            <GestureHandlerRootView style={{ flex: 1 }}>
                              <KeyboardProvider>
                                <RootLayoutNav />
                              </KeyboardProvider>
                            </GestureHandlerRootView>
                          </ChatRoomsProvider>
                        </DisputeProvider>
                      </AdsProvider>
                    </ChatProvider>
                  </WorkProvider>
                </FundiProvider>
              </ProfileProvider>
            </NotificationProvider>
            </AuthProvider>
            </LanguageProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
