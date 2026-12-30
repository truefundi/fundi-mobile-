import { apiRequest } from '@/lib/api';

export type BookingRequestType = 'NORMAL' | 'SOS';

/** One admin-configured charge on a service's booking fee. */
export interface PaymentQuoteCharge {
  id: string;
  name: string;
  description: string | null;
  chargeType: 'FIXED' | 'PERCENTAGE';
  /** The configured value: RWF for FIXED, a percentage for PERCENTAGE. */
  value: number;
  /** CUSTOMER charges are added to what the client pays; FUNDI charges Fundi absorbs. */
  payer: 'CUSTOMER' | 'FUNDI';
  /** What the charge comes to, in RWF. */
  amount: number;
}

/** GET /api/v1/payments/quote: the price the API will charge for a booking. */
export interface PaymentQuote {
  serviceCategory: { id: string; name: string };
  requestType: BookingRequestType;
  currency: 'RWF';
  baseFee: number;
  charges: PaymentQuoteCharge[];
  /** What the client pays: the base fee plus every CUSTOMER charge. */
  customerTotal: number;
  fundiTotal: number;
  total: number;
}

export interface CustomerPaymentMethod {
  code: string;
  name: string;
  paymentCode: string | null;
  instructions: string | null;
}

export async function fetchPaymentMethods(): Promise<CustomerPaymentMethod[]> {
  const methods = await apiRequest<CustomerPaymentMethod[]>('/api/v1/payments/methods', {
    authenticated: true,
  });
  if (!Array.isArray(methods)) {
    throw new Error('The server returned an invalid payment-method list.');
  }
  return withProviderCodes(methods);
}

/**
 * MTN and Airtel codes can also be saved in the provider settings. When the
 * method itself has none, the provider's is used.
 */
async function withProviderCodes(methods: CustomerPaymentMethod[]): Promise<CustomerPaymentMethod[]> {
  const missing = methods.some((row) => !row.paymentCode?.trim() && (row.code === 'MTN' || row.code === 'AIRTEL'));
  if (!missing) return methods;
  // Checkout still works from the instructions when this cannot be read.
  const providers = await apiRequest<Array<{ provider: string; paymentCode: string | null }>>(
    '/api/v1/payments/providers',
    { authenticated: true },
  ).catch(() => []);
  if (!Array.isArray(providers)) return methods;
  return methods.map((row) =>
    row.paymentCode?.trim()
      ? row
      : { ...row, paymentCode: providers.find((item) => item.provider === row.code)?.paymentCode ?? null },
  );
}

export async function fetchPaymentQuote(
  serviceCategoryId: string,
  requestType: BookingRequestType = 'NORMAL',
): Promise<PaymentQuote> {
  const query = new URLSearchParams({ serviceCategoryId, requestType });
  return apiRequest<PaymentQuote>(`/api/v1/payments/quote?${query.toString()}`, { authenticated: true });
}

/** One booking fee the customer paid, from GET /api/v1/payments/mine. */
export interface MyBookingPayment {
  id: string;
  externalPaymentId: string;
  jobId: string | null;
  serviceCategoryId: string;
  service: string;
  requestType: BookingRequestType;
  status: 'VALID' | 'EXPIRED' | 'PAUSED' | 'RESUMED' | 'COMPLETED';
  amount: number;
  currency: string;
  paidAt: string;
  validUntil: string;
  /** How the amount was priced at the time; null for payments made before charges existed. */
  pricingDetails: PaymentQuote | null;
}

export async function fetchMyPayments(): Promise<MyBookingPayment[]> {
  const rows = await apiRequest<MyBookingPayment[]>('/api/v1/payments/mine', { authenticated: true });
  return Array.isArray(rows) ? rows : [];
}

/**
 * A booking fee already paid for this service that no request uses yet (a
 * request that failed after paying, say). Paying again would charge twice.
 */
export async function findUnusedPayment(
  serviceCategoryId: string,
  requestType: BookingRequestType,
): Promise<MyBookingPayment | null> {
  const rows = await fetchMyPayments().catch(() => [] as MyBookingPayment[]);
  const now = Date.now();
  return (
    rows.find(
      (row) =>
        !row.jobId &&
        row.serviceCategoryId === serviceCategoryId &&
        row.requestType === requestType &&
        (row.status === 'VALID' || row.status === 'RESUMED') &&
        new Date(row.validUntil).getTime() > now,
    ) ?? null
  );
}

/** Charges the client pays on top of the base fee. */
export function customerCharges(quote: PaymentQuote | null | undefined): PaymentQuoteCharge[] {
  return quote?.charges.filter((charge) => charge.payer === 'CUSTOMER' && charge.amount > 0) ?? [];
}

/** How the customer paid outside the app. */
export type PaymentClaimMethod = string;

/**
 * "I have paid": a customer's report of a booking fee paid to Fundi's mobile
 * money code. An admin checks it; once APPROVED it carries the booking payment
 * the job is created with.
 */
export interface PaymentClaim {
  id: string;
  serviceCategoryId: string;
  requestType: BookingRequestType;
  amount: number;
  paymentMethod: PaymentClaimMethod;
  /** Who paid: the payer's name (older claims hold a phone number or a reference). */
  paymentNumber: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  bookingPayment: {
    id: string;
    jobId: string | null;
    status: MyBookingPayment['status'];
    amount: number;
    paidAt: string;
    validUntil: string;
  } | null;
  pricingDetails: PaymentQuote | null;
}

export interface SubmitPaymentClaimInput {
  serviceCategoryId: string;
  requestType: BookingRequestType;
  /** Must equal the quote's customerTotal, or the API answers 400 with expectedAmount. */
  amount: number;
  paymentMethod: PaymentClaimMethod;
  /** The name on the account the customer paid from. */
  payerName: string;
}

/**
 * The API has no payer name or screenshot field yet and refuses unknown ones, so
 * the name goes in `paymentNumber` (free text, 2 to 120 characters) and the
 * screenshot stays on the phone (see usePaymentClaim). Change both here once it does.
 */
export async function submitPaymentClaim({ payerName, ...claim }: SubmitPaymentClaimInput): Promise<PaymentClaim> {
  return apiRequest<PaymentClaim>('/api/v1/payments/claims', {
    method: 'POST',
    authenticated: true,
    body: { ...claim, paymentNumber: payerName },
  });
}

export async function fetchMyPaymentClaims(): Promise<PaymentClaim[]> {
  const rows = await apiRequest<PaymentClaim[]>('/api/v1/payments/claims/mine', { authenticated: true });
  return Array.isArray(rows) ? rows : [];
}
