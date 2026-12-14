import { tr } from '@/i18n';
import { FLAT_BOOKING_FEE, formatBookingFee } from './jobs';

/**
 * How customers reach the Fundi support team. Empty values are hidden on the
 * Help screen; fill them in with the team's real details.
 */
export const SUPPORT_CONTACT = {
  /** E.164, e.g. +250788000000. */
  phone: '',
  /** WhatsApp number in E.164. */
  whatsapp: '',
  email: '',
};

export type Faq = { question: string; answer: string };

/**
 * Answers that match how the app behaves today, in the current language.
 * Update them (in i18n/home.ts) when the flow changes.
 */
export function getFaqs(): Faq[] {
  const text = tr().home;
  return [
    { question: text.faqHowItWorksQ, answer: text.faqHowItWorksA },
    { question: text.faqBookingFeeQ, answer: text.faqBookingFeeA(formatBookingFee(FLAT_BOOKING_FEE)) },
    { question: text.faqCancelQ, answer: text.faqCancelA },
    { question: text.faqDisagreeQ, answer: text.faqDisagreeA },
    { question: text.faqPayQ, answer: text.faqPayA },
    { question: text.faqCheckedQ, answer: text.faqCheckedA },
    { question: text.faqInvoicesQ, answer: text.faqInvoicesA },
  ];
}
