import React, { useEffect, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { PaymentCodeOption } from '@/constants/paymentCodes';
import { formatBookingFee } from '@/constants/jobs';
import { MAX_UPLOAD_SIZE_BYTES, MAX_UPLOAD_SIZE_LABEL } from '@/constants/uploads';
import { useColors } from '@/hooks/useColors';
import { useTheme } from '@/context/ThemeContext';
import type { PaymentClaim, PaymentClaimMethod } from '@/lib/payments-api';
import { Button } from '@/components/ui/Button';
import { useMediaSourceDialog } from '@/components/ui/MediaSourceDialog';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useRequestMediaUri } from '@/hooks/useRequestMediaUri';
import { vibrate } from '@/lib/haptics';
import { CameraPermissionError, pickMedia, type MediaSource, type PickedFile } from '@/lib/media-source';
import { pickRecoverably, recoverPickedFiles, takePickerRecovery } from '@/lib/picker-recovery';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { useMounted } from '@/hooks/useMounted';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';

type PayByCodeProps = {
  method: PaymentClaimMethod;
  onMethodChange: (method: PaymentClaimMethod) => void;
  options: PaymentCodeOption[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** The name on the account the client paid from. */
  payerName: string;
  onPayerNameChange: (value: string) => void;
  /** The saved payment screenshot, if one was added. */
  screenshot: string | null;
  onScreenshotChange: (file: PickedFile | null) => Promise<void>;
  amount: number;
  /** Locks the choices once a claim is waiting for review. */
  disabled?: boolean;
  /** Light colours for a dark (SOS) screen. */
  tone?: 'default' | 'danger';
};

/** Displays the payment methods configured by administrators for checkout. */
export function PayByCode({
  method,
  onMethodChange,
  options,
  loading = false,
  error,
  onRetry,
  payerName,
  onPayerNameChange,
  screenshot,
  onScreenshotChange,
  amount,
  disabled,
  tone = 'default',
}: PayByCodeProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.payByCode;
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141416' : '#f8fafc';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const inputBg = isDark ? '#1e1e22' : '#ffffff';
  const inputBorder = isDark ? '#34343a' : '#cbd5e1';
  const accent = tone === 'danger' ? colors.destructive : colors.primary;
  const selected = options.find((option) => option.method === method);

  return (
    <View style={styles.wrap}>
      {loading ? (
        <SkeletonRows count={2} label={tx.loadingMethods} testID="payment-methods-loading" />
      ) : error ? (
        <View style={styles.wrap}>
          <Text accessibilityRole="alert" style={[styles.steps, { color: colors.destructive }]}>
            {tx.loadFailed(error)}
          </Text>
          {onRetry ? (
            <Button label={t.booking.retry} variant="outline" size="small" onPress={onRetry} />
          ) : null}
        </View>
      ) : options.length === 0 ? (
        <Text accessibilityRole="alert" style={[styles.steps, { color: colors.mutedForeground }]}>
          {tx.noMethods}
        </Text>
      ) : (
        <View style={[styles.group, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          {options.map((option, index) => {
            const isSelected = option.method === method;
            return (
              <Pressable
                key={option.method}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected, disabled }}
                disabled={disabled}
                onPress={() => onMethodChange(option.method)}
                testID={`pay-code-${option.method.toLowerCase()}`}
                style={[
                  styles.option,
                  index < options.length - 1 && { borderBottomColor: cardBorder, borderBottomWidth: 1 },
                  disabled && !isSelected && { opacity: 0.5 },
                ]}
              >
                <View style={[styles.icon, { backgroundColor: isSelected ? accent + '18' : colors.muted }]}>
                  <Ionicons name="wallet-outline" size={20} color={isSelected ? accent : colors.mutedForeground} />
                </View>
                <View style={styles.copy}>
                  <Text style={[styles.title, { color: colors.foreground }]}>{option.title}</Text>
                  {option.code ? (
                    <Text style={[styles.codeLine, { color: colors.mutedForeground }]}>
                      {tx.code}{' '}
                      <Text selectable style={[styles.code, { color: colors.foreground }]}>
                        {option.code}
                      </Text>
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.radio, { borderColor: isSelected ? accent : inputBorder }]}>
                  {isSelected ? <View style={[styles.radioInner, { backgroundColor: accent }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {selected && !loading && !error ? (
        <View style={[styles.box, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <Text style={[styles.boxTitle, { color: colors.foreground }]}>
            {tx.payAmount(formatBookingFee(amount), selected.title)}
          </Text>
          {selected.instructions ? (
            <Text selectable style={[styles.steps, { color: colors.foreground }]} testID="pay-code-instructions">
              {selected.instructions}
            </Text>
          ) : null}
          <PayCode key={`${selected.method}:${selected.code}`} option={selected} accent={accent} />

          <Text style={[styles.inputLabel, { color: colors.foreground }]}>{tx.payerLabel}</Text>
          <View style={[styles.inputWrap, { backgroundColor: inputBg, borderColor: inputBorder }]}>
            <Ionicons name="person-outline" size={16} color={accent} style={{ marginRight: 8 }} />
            <TextInput
              value={payerName}
              onChangeText={onPayerNameChange}
              editable={!disabled}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              maxLength={120}
              placeholder={tx.payerPlaceholder}
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel={tx.payerLabel}
              testID="pay-code-payer-name"
              style={[styles.input, { color: colors.foreground }]}
            />
          </View>

          <PaymentScreenshot uri={screenshot} onChange={onScreenshotChange} disabled={disabled} accent={accent} />
        </View>
      ) : null}
    </View>
  );
}

/** The code to pay with: tap to copy it, or open the phone dialer with it filled in. */
function PayCode({ option, accent }: { option: PaymentCodeOption; accent: string }) {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.payByCode;
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const { dial } = option;
  const code = dial ?? option.code;
  if (!code) return null;

  const copy = async (): Promise<boolean> => {
    try {
      await Clipboard.setStringAsync(code);
    } catch {
      return false;
    }
    if (timer.current) clearTimeout(timer.current);
    setCopied(true);
    timer.current = setTimeout(() => setCopied(false), 2000);
    return true;
  };

  const copyOnly = async () => {
    const done = await copy();
    setNote(done ? null : tx.copyFailed);
    if (done) void vibrate();
  };

  const dialToPay = async () => {
    if (!dial) return;
    // Copied first: some phones, iPhones above all, open the dialer without a * or # code.
    const done = await copy();
    try {
      await Linking.openURL(`tel:${encodeURIComponent(dial)}`);
      setNote(done ? tx.dialHint : null);
    } catch {
      setNote(tx.dialFailed);
    }
  };

  return (
    <>
      <View style={[styles.codeBox, { backgroundColor: colors.background, borderColor: accent }]}>
        <Text selectable style={[styles.dial, { color: colors.foreground }]} testID="pay-code-dial">
          {code}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copied ? tx.copied : tx.copyCode(code)}
          onPress={() => void copyOnly()}
          hitSlop={6}
          testID="pay-code-copy"
          style={({ pressed }) => [styles.copyButton, { backgroundColor: accent + '18', opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={accent} />
          <Text style={[styles.copyText, { color: accent }]}>{copied ? tx.copied : tx.copy}</Text>
        </Pressable>
      </View>
      {dial && Platform.OS !== 'web' ? (
        <Button label={tx.dialToPay} icon="call" size="small" onPress={() => void dialToPay()} testID="pay-code-dial-button" />
      ) : null}
      {note ? (
        <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: colors.mutedForeground }]}>
          {note}
        </Text>
      ) : null}
    </>
  );
}

function ScreenshotImage({ uri }: { uri: string }) {
  const resolved = useRequestMediaUri(uri);
  return resolved ? <Image source={{ uri: resolved }} style={styles.screenshotImage} resizeMode="cover" /> : null;
}

/** An optional picture of the payment confirmation. */
function PaymentScreenshot({
  uri,
  onChange,
  disabled,
  accent,
}: {
  uri: string | null;
  onChange: (file: PickedFile | null) => Promise<void>;
  disabled?: boolean;
  accent: string;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.payByCode;
  const source = useMediaSourceDialog();
  const [error, setError] = useState<string | null>(null);

  const { account } = useAuth();
  const pathname = usePathname();
  const params = useGlobalSearchParams<Record<string, string>>();
  const mounted = useMounted();

  const pick = async (from: MediaSource) => {
    setError(null);
    await add(() =>
      pickRecoverably(
        { accountId: account?.id ?? '', slot: 'payment-screenshot', source: from, pathname, params },
        () => mounted.current,
        () => pickMedia(from),
      ),
    );
  };

  const add = async (getFiles: () => Promise<PickedFile[]>) => {
    try {
      const [file] = await getFiles();
      if (!file) return;
      if (file.mimeType && !file.mimeType.startsWith('image/')) {
        setError(tx.screenshotFailed);
        return;
      }
      if (file.size && file.size > MAX_UPLOAD_SIZE_BYTES) {
        setError(t.booking.request.photoTooLarge(MAX_UPLOAD_SIZE_LABEL));
        return;
      }
      await onChange(file);
    } catch (cause) {
      setError(cause instanceof CameraPermissionError ? t.booking.request.cameraPermission : tx.screenshotFailed);
    }
  };

  // The app was closed behind the picker: add the picture taken then.
  useEffect(() => {
    const note = takePickerRecovery(['payment-screenshot']);
    if (!note) return;
    void add(async () => {
      const files = await recoverPickedFiles(note);
      if (!files.length) setError(t.common.pickerRestarted);
      return files;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nothing was added before the payment was reported, so there is nothing to show.
  if (disabled && !uri) return null;

  return (
    <View style={styles.screenshot}>
      <Text style={[styles.inputLabel, { color: colors.foreground }]}>{tx.screenshotLabel}</Text>
      {uri ? (
        <View style={[styles.screenshotFrame, { borderColor: colors.border, backgroundColor: colors.muted }]}>
          <ScreenshotImage uri={uri} />
          {disabled ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tx.removeScreenshot}
              onPress={() => void onChange(null)}
              hitSlop={8}
              testID="payment-screenshot-remove"
              style={[styles.screenshotRemove, { backgroundColor: colors.destructive }]}
            >
              <Ionicons name="close" size={14} color="#ffffff" />
            </Pressable>
          )}
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => source.choose(tx.addScreenshot, (from) => void pick(from))}
          testID="payment-screenshot-add"
          style={({ pressed }) => [styles.screenshotAdd, { borderColor: accent, opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="image-outline" size={18} color={accent} />
          <Text style={[styles.copyText, { color: accent }]}>{tx.addScreenshot}</Text>
        </Pressable>
      )}
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{tx.screenshotHint}</Text>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>
          {error}
        </Text>
      ) : null}
      {source.dialog}
    </View>
  );
}

type ClaimStatusProps = {
  claim: PaymentClaim;
  /** The methods on offer, for the name of the one that was used. */
  options: PaymentCodeOption[];
  checking: boolean;
  onCheck: () => void;
  onRetry: () => void;
  /** Sends the request with the confirmed payment again, e.g. after it failed. */
  onContinue: () => void;
  /** True while the request is being sent. */
  continuing: boolean;
};

/** Where an "I have paid" report stands: waiting, confirmed or not found. */
export function ClaimStatus({ claim, options, checking, onCheck, onRetry, onContinue, continuing }: ClaimStatusProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const tx = t.booking.payByCode;
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141416' : '#f8fafc';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const inputBg = isDark ? '#1e1e22' : '#ffffff';
  const inputBorder = isDark ? '#34343a' : '#cbd5e1';
  // One that has since been switched off is no longer in the list.
  const method =
    options.find((option) => option.method === claim.paymentMethod)?.title ??
    (claim.paymentMethod === 'AIRTEL'
      ? 'Airtel Money'
      : claim.paymentMethod === 'MTN'
        ? 'MTN Mobile Money'
        : claim.paymentMethod);

  if (claim.status === 'REJECTED') {
    return (
      <View style={[styles.status, { backgroundColor: colors.card, borderColor: colors.destructive }]} testID="claim-status-rejected">
        <View style={styles.statusHead}>
          <Ionicons name="close-circle" size={20} color={colors.destructive} />
          <Text style={[styles.statusTitle, { color: colors.foreground }]}>{tx.rejectedTitle}</Text>
        </View>
        <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
          {claim.reviewNote?.trim() || tx.rejectedText(method, formatBookingFee(claim.amount), claim.payerName ?? claim.paymentNumber)}
        </Text>
        <Button label={tx.reportAgain} icon="refresh" variant="outline" size="small" onPress={onRetry} testID="claim-retry-button" />
      </View>
    );
  }

  if (claim.status === 'APPROVED') {
    return (
      <View style={[styles.status, { backgroundColor: colors.card, borderColor: colors.success }]} testID="claim-status-approved">
        <View style={styles.statusHead}>
          <Ionicons name="checkmark-circle" size={20} color={colors.success} />
          <Text style={[styles.statusTitle, { color: colors.foreground }]}>{tx.approvedTitle}</Text>
        </View>
        <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
          {tx.received(formatBookingFee(claim.amount))} {continuing
            ? tx.sendingNow
            : tx.sentAutomatically}
        </Text>
        {continuing ? null : (
          <Button label={tx.retrySending} icon="send" size="small" onPress={onContinue} testID="claim-continue-button" />
        )}
      </View>
    );
  }

  return (
    <View style={[styles.status, { backgroundColor: colors.card, borderColor: colors.warning }]} testID="claim-status-pending">
      <View style={styles.statusHead}>
        <Ionicons name="time-outline" size={20} color={colors.warning} />
        <Text style={[styles.statusTitle, { color: colors.foreground }]}>{tx.pendingTitle}</Text>
      </View>
      <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
        {tx.pendingText(formatBookingFee(claim.amount), method, claim.payerName ?? claim.paymentNumber)}
      </Text>
      <Button
        label={checking ? tx.checking : tx.checkNow}
        icon="refresh"
        variant="outline"
        size="small"
        loading={checking}
        onPress={onCheck}
        testID="claim-check-button"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  group: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  codeLine: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  code: { fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 0.5 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioInner: { width: 10, height: 10, borderRadius: 5 },
  box: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  boxTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  codeBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 10 },
  dial: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 15, letterSpacing: 0.3 },
  copyButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 10 },
  copyText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  screenshot: { gap: 8 },
  screenshotAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
  },
  screenshotFrame: { width: 96, height: 128, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  screenshotImage: { width: '100%', height: '100%' },
  screenshotRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  steps: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18 },
  inputLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 13, marginTop: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, minHeight: 46 },
  input: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 15, paddingVertical: 10 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  status: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  statusHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, flex: 1 },
  statusText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
});
