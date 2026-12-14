import { Stack, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLanguage } from '@/context/LanguageContext';
import { useColors } from '@/hooks/useColors';

export default function NotFoundScreen() {
  const colors = useColors();
  const { t } = useLanguage();
  const router = useRouter();

  return (
    <>
      <Stack.Screen options={{ title: t.common.pageNotFound, headerShown: false }} />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <EmptyState
          icon="compass"
          title={t.common.pageMissingTitle}
          text={t.common.pageMissingText}
        />
        <Button label={t.common.goHome} onPress={() => router.replace('/')} testID="not-found-home-button" style={styles.action} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 20 },
  action: { marginTop: 16 },
});
