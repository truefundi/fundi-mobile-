import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardDoneRow, KeyboardSpace, SheetScroll } from '@/components/ui/Keyboard';
import { useColors } from '@/hooks/useColors';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/context/LanguageContext';
import { CONVERSATION_MAX_AMOUNT, CONVERSATION_MAX_MESSAGE_LENGTH } from '@/lib/conversations-api';

function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardSpace>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.topRow}>
            <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
            <Pressable onPress={onClose} accessibilityLabel={t.chat.close} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>
          <SheetScroll showsVerticalScrollIndicator={false}>{children}</SheetScroll>
        </View>
      </View>
      <KeyboardDoneRow />
      </KeyboardSpace>
    </Modal>
  );
}

/** Amount + note sheet used for a first offer and for counter-offers. */
export function OfferSheet({
  visible,
  mode,
  currency,
  referenceAmount,
  remaining,
  busy,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  mode: 'offer' | 'counter';
  currency: string;
  /** The amount being countered, shown for context. */
  referenceAmount?: number;
  remaining: number;
  busy: boolean;
  onClose: () => void;
  onSubmit: (amount: number, notes?: string) => Promise<void>;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setAmount('');
      setNotes('');
      setError(null);
    }
  }, [visible]);

  const submit = async () => {
    const value = Number(amount.replace(/[^\d]/g, ''));
    if (!Number.isInteger(value) || value < 1 || value > CONVERSATION_MAX_AMOUNT) {
      setError(t.chat.enterWholeAmount(currency));
      return;
    }
    if (referenceAmount !== undefined && value === referenceAmount) {
      setError(t.chat.amountAlreadyOnTable);
      return;
    }
    try {
      await onSubmit(value, notes);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.chat.couldNotSendOffer);
    }
  };

  return (
    <Sheet visible={visible} title={mode === 'counter' ? t.chat.counterOffer : t.chat.proposePrice} onClose={onClose}>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        {mode === 'counter' && referenceAmount !== undefined
          ? t.chat.currentOfferHint(`${currency} ${referenceAmount.toLocaleString()}`)
          : t.chat.repairPriceHint}
        {` ${t.chat.offersLeft(remaining)}`}
      </Text>
      <TextInput
        value={amount}
        onChangeText={(v) => {
          setAmount(v);
          setError(null);
        }}
        keyboardType="number-pad"
        placeholder={t.chat.amountIn(currency)}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
        testID="offer-amount-input"
      />
      <TextInput
        value={notes}
        onChangeText={setNotes}
        maxLength={CONVERSATION_MAX_MESSAGE_LENGTH}
        placeholder={t.chat.offerNotePlaceholder}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
      />
      {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
      <Button
        label={mode === 'counter' ? t.chat.sendCounterOffer : t.chat.sendOffer}
        onPress={() => void submit()}
        loading={busy}
        disabled={busy || !amount.trim()}
        style={{ marginTop: 8 }}
        testID="offer-submit"
      />
    </Sheet>
  );
}

/** Collects a reason before a cancel / pull-out / decline. */
export function ReasonSheet({
  visible,
  title,
  description,
  confirmLabel,
  required = true,
  busy,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  required?: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const colors = useColors();
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setReason('');
      setError(null);
    }
  }, [visible]);

  const submit = async () => {
    const text = reason.trim();
    if (required && text.length < 3) {
      setError(t.chat.reasonTooShort);
      return;
    }
    try {
      await onSubmit(text);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.chat.somethingWentWrong);
    }
  };

  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{description}</Text>
      <TextInput
        value={reason}
        onChangeText={(v) => {
          setReason(v);
          setError(null);
        }}
        maxLength={1000}
        multiline
        placeholder={required ? t.chat.reason : t.chat.reasonOptional}
        placeholderTextColor={colors.mutedForeground}
        style={[
          styles.input,
          styles.multiline,
          { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
        ]}
        testID="reason-input"
      />
      {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
      <Button
        label={confirmLabel}
        variant="danger"
        onPress={() => void submit()}
        loading={busy}
        disabled={busy}
        style={{ marginTop: 8 }}
        testID="reason-submit"
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  card: { flexShrink: 1, borderWidth: 1, borderRadius: 18, padding: 18 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginBottom: 10 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    marginBottom: 8,
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, marginBottom: 4 },
});
