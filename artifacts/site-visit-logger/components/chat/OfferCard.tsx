import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/context/LanguageContext';
import { MessageTicks } from '@/components/chat/MessageTicks';
import type { ReceiptState } from '@/lib/chat-rooms-api';
import type { PriceOfferItem, PriceOfferStatus } from '@/lib/conversations-api';

type Props = {
  offer: PriceOfferItem;
  /** True when the viewer posted this offer. */
  isMine: boolean;
  senderName: string;
  /** Whether the viewer may accept/counter/decline (pending offer from the other side). */
  canRespond: boolean;
  /** Whether a counter-offer is still possible (offer limits, negotiation open). */
  canCounter: boolean;
  busy?: string | null;
  /**
   * For a replaced offer: whether a later offer replaced it. If not, it was
   * withdrawn because the technician left or a new one took the job.
   */
  countered?: boolean;
  onAccept: () => void;
  onCounter: () => void;
  onDecline: () => void;
  time: string;
  /** Our own offer: whether the other side has seen it. */
  receipt?: ReceiptState;
};

type ChatTexts = ReturnType<typeof useLanguage>['t']['chat'];

function statusCopy(status: PriceOfferStatus, text: ChatTexts): string {
  const copy: Record<PriceOfferStatus, string> = {
    PENDING: text.offerPending,
    ACCEPTED: text.offerAgreed,
    DECLINED: text.offerDenied,
    SUPERSEDED: text.offerCountered,
    EXPIRED: text.offerExpired,
  };
  return copy[status];
}

function expiresIn(expiresAt: string | null, text: ChatTexts): string | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return null;
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 1) return text.expiresInHours(hours);
  return text.expiresInMinutes(Math.max(1, Math.round(ms / 60_000)));
}

/** A structured price offer rendered inline in the chat stream. */
export function OfferCard({
  offer,
  isMine,
  senderName,
  canRespond,
  canCounter,
  busy,
  countered = true,
  onAccept,
  onCounter,
  onDecline,
  time,
  receipt,
}: Props) {
  const colors = useColors();
  const { t } = useLanguage();
  const tone =
    offer.status === 'ACCEPTED'
      ? colors.success
      : offer.status === 'DECLINED'
        ? colors.destructive
        : offer.status === 'PENDING'
          ? colors.primary
          : colors.mutedForeground;
  const inactive = offer.status === 'SUPERSEDED' || offer.status === 'EXPIRED';
  const expiry = offer.status === 'PENDING' ? expiresIn(offer.expiresAt, t.chat) : null;

  return (
    <View
      style={[
        styles.card,
        isMine ? styles.mine : styles.theirs,
        {
          backgroundColor: colors.card,
          borderColor: offer.status === 'PENDING' ? colors.primary + '55' : colors.border,
          opacity: inactive ? 0.7 : 1,
        },
      ]}
      testID={`offer-card-${offer.id}`}
    >
      <View style={styles.header}>
        <Ionicons name="pricetag-outline" size={15} color={colors.primary} />
        <Text style={[styles.kicker, { color: colors.mutedForeground }]} numberOfLines={1}>
          {isMine ? t.chat.yourPriceOffer : t.chat.priceOfferFrom(senderName)}
        </Text>
        <View style={[styles.statusChip, { backgroundColor: tone + '1A' }]}>
          <Text style={[styles.statusText, { color: tone }]}>{offer.status === 'SUPERSEDED' && !countered ? t.chat.offerWithdrawn : statusCopy(offer.status, t.chat)}</Text>
        </View>
      </View>

      <Text
        style={[
          styles.amount,
          { color: colors.foreground, textDecorationLine: inactive ? 'line-through' : 'none' },
        ]}
      >
        {offer.currency} {offer.amount.toLocaleString()}
      </Text>
      <Text style={[styles.caption, { color: colors.mutedForeground }]}>
        {t.chat.offerCaption}
      </Text>
      {offer.notes ? <Text style={[styles.notes, { color: colors.foreground }]}>{offer.notes}</Text> : null}

      <View style={styles.metaRow}>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>{time}</Text>
        {receipt ? <MessageTicks state={receipt} color={colors.mutedForeground} /> : null}
        {expiry ? <Text style={[styles.meta, { color: colors.mutedForeground }]}>· {expiry}</Text> : null}
        {offer.status === 'PENDING' && isMine ? (
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>· {t.chat.waitingForResponse}</Text>
        ) : null}
      </View>

      {canRespond ? (
        <View style={styles.actions}>
          <Button
            label={t.chat.accept}
            size="small"
            onPress={onAccept}
            loading={busy === 'accept-offer'}
            disabled={Boolean(busy)}
            style={styles.primaryAction}
            testID={`offer-accept-${offer.id}`}
          />
          {/* Accept gets its own row: three buttons side by side cut their labels on a phone. */}
          {canCounter ? (
            <Button
              label={t.chat.counter}
              size="small"
              variant="outline"
              onPress={onCounter}
              disabled={Boolean(busy)}
              style={styles.flex}
              testID={`offer-counter-${offer.id}`}
            />
          ) : null}
          <Button
            label={t.chat.deny}
            size="small"
            variant="danger"
            onPress={onDecline}
            loading={busy === 'decline-offer'}
            disabled={Boolean(busy)}
            style={styles.flex}
            testID={`offer-deny-${offer.id}`}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, width: '86%', marginVertical: 4 },
  mine: { alignSelf: 'flex-end' },
  theirs: { alignSelf: 'flex-start' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kicker: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12 },
  statusChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  statusText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  amount: { fontFamily: 'Inter_700Bold', fontSize: 22, marginTop: 8 },
  caption: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 2 },
  notes: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, marginTop: 8 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 8 },
  meta: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  primaryAction: { flexBasis: '100%' },
  flex: { flex: 1, paddingHorizontal: 10 },
});
