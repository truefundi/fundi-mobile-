import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { PaymentCodeOption } from '@/constants/paymentCodes';
import { formatBookingFee } from '@/constants/jobs';
import { useColors } from '@/hooks/useColors';
import { useTheme } from '@/context/ThemeContext';
import type { PaymentClaim, PaymentClaimMethod } from '@/lib/payments-api';
import { Button } from '@/components/ui/Button';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useLanguage } from '@/context/LanguageContext';

type PayByCodeProps = {
  method: PaymentClaimMethod;
  onMethodChange: (method: PaymentClaimMethod) => void;
  options: PaymentCodeOption[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  payerNumber: string;
  onPayerNumberChange: (value: string) => void;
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
  payerNumber,
  onPayerNumberChange,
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
  const isMobileMoney = selected?.method === 'MTN' || selected?.method === 'AIRTEL';
  const canDial = Platform.OS !== 'web' && !!selected?.dial;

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
          {selected.dial ? (
            <Text selectable style={[styles.dial, { color: colors.foreground, backgroundColor: inputBg }]} testID="pay-code-dial">
              {selected.dial}
            </Text>
          ) : null}
          {canDial ? (
            <Button
              label={tx.dialNow}
              icon="call-outline"
              variant="outline"
              size="small"
              onPress={() => void Linking.openURL(`tel:${selected.dial!.replace(/#/g, '%23')}`)}
              testID="pay-code-dial-button"
            />
          ) : null}

          <Text style={[styles.inputLabel, { color: colors.foreground }]}>
            {isMobileMoney ? tx.phoneOrReference : tx.transactionReference}
          </Text>
          <View style={[styles.inputWrap, { backgroundColor: inputBg, borderColor: inputBorder }]}>
            <Ionicons name="call-outline" size={16} color={colors.primary} style={{ marginRight: 8 }} />
            <TextInput
              value={payerNumber}
              onChangeText={onPayerNumberChange}
              editable={!disabled}
              keyboardType="default"
              placeholder={
                isMobileMoney
                  ? tx.payerPlaceholder
                  : tx.transactionReference
              }
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel={
                isMobileMoney
                  ? tx.payerLabel
                  : tx.transactionReference
              }
              testID="pay-code-payer-number"
              style={[styles.input, { color: colors.foreground }]}
            />
          </View>
        </View>
      ) : null}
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
          {claim.reviewNote?.trim() || tx.rejectedText(method, formatBookingFee(claim.amount), claim.paymentNumber)}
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
        {tx.pendingText(formatBookingFee(claim.amount), method, claim.paymentNumber)}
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
  dial: {
    fontFamily: 'Inter_700Bold',
    fontSize: 18,
    letterSpacing: 1,
    textAlign: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    overflow: 'hidden',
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
