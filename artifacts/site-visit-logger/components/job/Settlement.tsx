import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { balanceDue, formatBookingFee, formatMoney, getServiceBookingFee, repairTotal, type Job, type SettlementMethod } from '@/constants/jobs';
import { Button } from '@/components/ui/Button';
import { MoneyRow } from '@/components/ui/MoneyRow';
import { Notice } from '@/components/ui/Notice';
import { SectionCard } from '@/components/ui/SectionCard';
import { StageScreen } from '@/components/ui/StageScreen';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';

type Stages = ReturnType<typeof useLanguage>['t']['job']['stages'];

/** The settlement choices, worded in the current language. */
function settlementOptions(
  texts: Stages,
): { id: SettlementMethod; label: string; detail: string; record: string; icon: keyof typeof Ionicons.glyphMap }[] {
  return [
    { id: 'Fundi', label: texts.optionFundi, detail: texts.optionFundiDetail, record: '', icon: 'shield-checkmark-outline' },
    { id: 'Cash', label: texts.optionCash, detail: texts.optionCashDetail, record: texts.recordCash, icon: 'cash-outline' },
    { id: 'Mobile Money', label: texts.optionMobileMoney, detail: texts.optionMobileMoneyDetail, record: texts.recordMobileMoney, icon: 'phone-portrait-outline' },
    { id: 'Other', label: texts.optionOther, detail: texts.optionOtherDetail, record: texts.recordOther, icon: 'ellipsis-horizontal-circle-outline' },
  ];
}

/**
 * Spec 17 — how the repair balance was settled.
 *
 * Only the Fundi option runs money through the platform; the others record the
 * settlement without forcing the transaction through Fundi.
 */
export function Settlement({ job, onRecord, onBack }: { job: Job; onRecord: (method: SettlementMethod) => void; onBack?: () => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  const OPTIONS = settlementOptions(t.job.stages);
  const [method, setMethod] = useState<SettlementMethod>('Fundi');
  const [submitting, setSubmitting] = useState(false);
  const due = balanceDue(job);

  return (
    <StageScreen
      eyebrow={t.job.stages.paymentEyebrow}
      title={t.job.stages.settlementTitle}
      subtitle={t.job.stages.settlementSubtitle}
      onBack={onBack}
      footer={
        <Button
          label={method === 'Fundi' ? t.job.stages.payWithFundi(formatMoney(due)) : OPTIONS.find((o) => o.id === method)!.record}
          loading={submitting}
          onPress={() => {
            setSubmitting(true);
            onRecord(method);
          }}
          testID="settlement-confirm-button"
        />
      }
    >
      <SectionCard emphasis>
        <Text style={[styles.dueLabel, { color: colors.primaryForeground }]}>{t.job.stages.repairBalance}</Text>
        <Text style={[styles.due, { color: colors.primaryForeground }]}>{formatMoney(due)}</Text>
      </SectionCard>

      <SectionCard title={t.job.stages.settlementMethod}>
        {OPTIONS.map((option, index) => {
          const selected = option.id === method;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              testID={`settlement-${option.id}`}
              onPress={() => setMethod(option.id)}
              style={({ pressed }) => [
                styles.option,
                index < OPTIONS.length - 1 && { borderBottomColor: colors.border, borderBottomWidth: 1 },
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <View style={[styles.optionIcon, { backgroundColor: selected ? colors.secondary : colors.muted }]}>
                <Ionicons name={option.icon} size={18} color={selected ? colors.primary : colors.mutedForeground} />
              </View>
              <View style={styles.optionCopy}>
                <Text style={[styles.optionLabel, { color: colors.foreground }]}>{option.label}</Text>
                <Text style={[styles.optionDetail, { color: colors.mutedForeground }]}>{option.detail}</Text>
              </View>
              <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.input }]}>
                {selected && <View style={[styles.radioDot, { backgroundColor: colors.primary }]} />}
              </View>
            </Pressable>
          );
        })}
      </SectionCard>

      <SectionCard title={t.job.stages.howBalanceWorked}>
        <MoneyRow label={t.job.repairTotal} value={formatMoney(repairTotal(job))} />
        <MoneyRow label={t.job.bookingFeePaid} value={formatBookingFee(job.bookingFee?.amount ?? getServiceBookingFee(job.service))} credit />
      </SectionCard>

      {method !== 'Fundi' ? (
        <Notice
          tone="info"
          icon="information-circle-outline"
          text={t.job.stages.settlementNotice}
        />
      ) : null}
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  dueLabel: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.3 },
  due: { fontFamily: 'Inter_700Bold', fontSize: 40, letterSpacing: -1.4, marginTop: 3 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  optionIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  optionCopy: { flex: 1 },
  optionLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  optionDetail: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginTop: 2 },
  radio: { width: 21, height: 21, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
