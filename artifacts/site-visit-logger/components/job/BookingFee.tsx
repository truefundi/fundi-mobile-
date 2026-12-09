import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatBookingFee, getServiceBookingFee, type Job, type PaymentMethod } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { Notice } from '@/components/ui/Notice';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { TechnicianCard } from '@/components/ui/TechnicianCard';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

const METHODS: { id: PaymentMethod; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'Card', icon: 'card-outline' },
  { id: 'Mobile Money', icon: 'phone-portrait-outline' },
  { id: 'Fundi Wallet', icon: 'wallet-outline' },
];

/** Name and detail line for a payment method, in the current language. */
function methodText(id: PaymentMethod, texts: ReturnType<typeof useLanguage>['t']['job']['stages']) {
  switch (id) {
    case 'Card':
      return { name: texts.methodCard, detail: 'Visa, Mastercard' };
    case 'Mobile Money':
      return { name: texts.methodMobileMoney, detail: 'MTN, Airtel' };
    case 'Fundi Wallet':
      return { name: texts.methodWallet, detail: texts.walletBalance('$0.00') };
  }
}

/**
 * Service Booking Fee explainer and payment sheet.
 */
export function BookingFee({
  job,
  onPay,
  onCancel,
  onBack,
}: {
  job: Job;
  onPay: (method: PaymentMethod) => void;
  onCancel: () => void;
  onBack?: () => void;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const [showPayment, setShowPayment] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('Card');
  const [paying, setPaying] = useState(false);

  if (!job.technician) return null;
  const bookingAmount = job.bookingFee?.amount ?? getServiceBookingFee(job.service);

  if (!showPayment) {
    return (
      <StageScreen
        eyebrow={t.job.serviceBookingFeeEyebrow}
        title={t.job.serviceBookingFee}
        onBack={onBack}
        footer={
          <>
            <Button label={t.job.continueToPayment} icon="arrow-forward" onPress={() => setShowPayment(true)} testID="booking-fee-continue-button" />
            <Button label={t.job.cancelRequest} variant="outline" onPress={onCancel} testID="booking-fee-cancel-button" />
          </>
        }
      >
        <SectionCard emphasis>
          <Text style={[styles.priceLabel, { color: colors.primaryForeground }]}>
            {job.urgency === 'Emergency' ? t.job.stages.emergencyFee : t.job.stages.standardFee}
          </Text>
          <Text style={[styles.price, { color: colors.primaryForeground }]}>{formatBookingFee(bookingAmount)}</Text>
          <Text style={[styles.priceText, { color: colors.secondary }]}>
            {t.job.stages.feeConfirms}
          </Text>
        </SectionCard>

        <TechnicianCard requestId={job.id} technician={job.technician} compact caption={t.job.stages.availableNow} />

        <SectionCard title={t.job.stages.included}>
          <MoneyRow label={t.job.stages.directChat} value={t.job.stages.unlocked} />
          <MoneyRow label={t.job.stages.dispatchLock} value={t.job.stages.included} />
          <MoneyRow label={t.job.stages.negotiationInChat} value={t.job.stages.included} />
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <MoneyRow label={t.job.stages.estimatedArrival} value={t.job.stages.minutes(job.technician.etaMinutes)} />
        </SectionCard>

        <Notice
          tone="neutral"
          icon="shield-checkmark-outline"
          text={t.job.stages.feeSecures}
        />
      </StageScreen>
    );
  }

  return (
    <StageScreen
      eyebrow={t.job.stages.securePaymentEyebrow}
      title={t.job.payServiceBookingFee}
      onBack={() => setShowPayment(false)}
      footer={
        <Button
          label={t.job.stages.pay(formatBookingFee(bookingAmount))}
          loading={paying}
          onPress={() => {
            setPaying(true);
            onPay(method);
          }}
          testID="pay-booking-fee-button"
        />
      }
    >
      <SectionCard emphasis>
        <Text style={[styles.priceLabel, { color: colors.primaryForeground }]}>{t.job.stages.amountDue}</Text>
        <Text style={[styles.price, { color: colors.primaryForeground }]}>{formatBookingFee(bookingAmount)}</Text>
      </SectionCard>

      <SectionCard title={t.job.stages.paymentMethod}>
        {METHODS.map((option, index) => {
          const selected = option.id === method;
          const text = methodText(option.id, t.job.stages);
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              testID={`payment-method-${option.id}`}
              onPress={() => setMethod(option.id)}
              style={({ pressed }) => [
                styles.method,
                index < METHODS.length - 1 && { borderBottomColor: colors.border, borderBottomWidth: 1 },
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <View style={[styles.methodIcon, { backgroundColor: selected ? colors.secondary : colors.muted }]}>
                <Ionicons name={option.icon} size={18} color={selected ? colors.primary : colors.mutedForeground} />
              </View>
              <View style={styles.methodCopy}>
                <Text style={[styles.methodName, { color: colors.foreground }]}>{text.name}</Text>
                <Text style={[styles.methodDetail, { color: colors.mutedForeground }]}>{text.detail}</Text>
              </View>
              <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.input }]}>
                {selected && <View style={[styles.radioDot, { backgroundColor: colors.primary }]} />}
              </View>
            </Pressable>
          );
        })}
      </SectionCard>

      <Notice tone="success" icon="lock-closed" text={t.job.stages.securedBy} />
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  priceLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  price: { fontFamily: 'Inter_700Bold', fontSize: 44, letterSpacing: -1.5, marginTop: 4 },
  priceText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20, marginTop: 6 },
  divider: { height: 1, marginVertical: 8 },
  method: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  methodIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  methodCopy: { flex: 1 },
  methodName: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  methodDetail: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  radio: { width: 21, height: 21, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
