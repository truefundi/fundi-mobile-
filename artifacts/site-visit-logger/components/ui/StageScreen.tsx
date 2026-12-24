import React, { type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/ui/BackButton';
import { PageHeading } from '@/components/ui/PageHeading';
import { FloatingActionGroup, type FloatingActionGroupProps } from '@/components/ui/FloatingActionGroup';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { FOOTER_HEIGHT, KeyboardFooter } from '@/components/ui/Keyboard';
import { useColors } from '@/hooks/useColors';
import { useResponsive } from '@/hooks/useResponsive';

type Props = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
  /** Sticky action area pinned to the bottom of the screen. */
  footer?: ReactNode;
  onBack?: () => void;
  /** Hide the back control on stages the customer cannot reverse out of. */
  hideBack?: boolean;
  /** Custom floating action overlay or components. */
  floatingActions?: ReactNode;
  /** Whether to render the default FloatingActionGroup on this stage screen. */
  showFloatingActions?: boolean;
  /** Options for the default FloatingActionGroup if showFloatingActions is true. */
  floatingActionOptions?: Partial<FloatingActionGroupProps>;
};

/** Shared chrome for every stage of the job journey. */
export function StageScreen({
  eyebrow,
  title,
  subtitle,
  children,
  footer,
  onBack,
  hideBack,
  floatingActions,
  showFloatingActions = false,
  floatingActionOptions,
}: Props) {
  const colors = useColors();
  const { safeTop, safeBottom, gutter } = useResponsive();
  const router = useRouter();

  const goBack = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/activity')));

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: safeTop + 8, paddingHorizontal: gutter }]}>
        {hideBack ? <View style={styles.backSpacer} /> : <BackButton onPress={goBack} testID="stage-back-button" />}
      </View>
      <KeyboardAwareScrollViewCompat
        footerHeight={footer ? FOOTER_HEIGHT : 0}
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: gutter, paddingBottom: footer ? 24 : safeBottom + 28 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <PageHeading eyebrow={eyebrow} title={title} subtitle={subtitle} />
        <View style={styles.body}>{children}</View>
      </KeyboardAwareScrollViewCompat>
      {footer ? (
        <KeyboardFooter safeBottom={safeBottom}>
        <View
          style={[
            styles.footer,
            { backgroundColor: colors.card, borderTopColor: colors.border, paddingHorizontal: gutter, paddingBottom: safeBottom + 14 },
          ]}
        >
          {footer}
        </View>
        </KeyboardFooter>
      ) : null}

      {floatingActions ? (
        floatingActions
      ) : showFloatingActions ? (
        <FloatingActionGroup
          isTabScreen={false}
          bottomOffset={footer ? safeBottom + 80 : undefined}
          {...floatingActionOptions}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 0 },
  // Keeps the title at the same height on stages that hide the back arrow.
  backSpacer: { height: 44 },
  content: { paddingHorizontal: 20, paddingTop: 0 },
  body: { marginTop: 16, gap: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 14, borderTopWidth: 1, gap: 10 },
});