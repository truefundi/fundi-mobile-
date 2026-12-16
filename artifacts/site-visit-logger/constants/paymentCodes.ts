import type { CustomerPaymentMethod, PaymentClaimMethod } from '@/lib/payments-api';

/** A checkout payment method as administrators set it up in the portal. */
export type PaymentCodeOption = {
  method: PaymentClaimMethod;
  title: string;
  code: string | null;
  /** A USSD code the phone can dial for this payment. */
  dial: string | null;
  /** How to pay, in the administrators' own words. */
  instructions: string | null;
};

function dialCode(method: string, code: string | null): string | null {
  const compact = code?.replace(/\s/g, '') ?? '';
  if (/^\*[\d*]+#$/.test(compact)) return compact;
  return method === 'MTN' && /^\d+$/.test(compact) ? `*182*8*1*${compact}#` : null;
}

export function toPaymentCodeOption(method: CustomerPaymentMethod): PaymentCodeOption {
  const code = method.paymentCode?.trim() || null;
  return {
    method: method.code,
    title: method.name,
    code,
    dial: dialCode(method.code, code),
    instructions: method.instructions?.trim() || null,
  };
}
