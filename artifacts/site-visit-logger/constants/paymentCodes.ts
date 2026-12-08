import type { CustomerPaymentMethod, PaymentClaimMethod } from '@/lib/payments-api';

export type PaymentCodeOption = {
  method: PaymentClaimMethod;
  title: string;
  code: string | null;
  dial: string | null;
  steps: string;
};

export function toPaymentCodeOption(method: CustomerPaymentMethod): PaymentCodeOption {
  const code = method.paymentCode?.trim() || null;
  const defaultSteps =
    method.code === 'MTN'
      ? 'Dial *182*8*1*, enter the merchant code, then confirm the amount with your PIN.'
      : method.code === 'AIRTEL'
        ? 'Open Airtel Money, choose Pay merchant, enter the code and amount, then confirm with your PIN.'
        : 'Follow these instructions, then enter the phone number or transaction reference for your payment.';
  return {
    method: method.code,
    title: method.name,
    code,
    dial: method.code === 'MTN' && code ? `*182*8*1*${code}#` : null,
    steps: method.instructions?.trim() || defaultSteps,
  };
}
