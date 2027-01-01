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

const PHONE_NUMBER = /^(?:\+?250|0)?7\d{8}$/;

/** The USSD code to dial: the one administrators entered, or one built from a merchant number. */
function dialCode(method: string, code: string | null): string | null {
  const compact = code?.replace(/\s/g, '') ?? '';
  if (/^\*\d[\d*]*#?$/.test(compact)) return compact.endsWith('#') ? compact : `${compact}#`;
  // *182*8*1* pays a merchant code; a phone number typed there would not reach its owner.
  if (!/^\d+$/.test(compact) || PHONE_NUMBER.test(compact)) return null;
  return /MTN|MOMO|AIRTEL/i.test(method) ? `*182*8*1*${compact}#` : null;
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
