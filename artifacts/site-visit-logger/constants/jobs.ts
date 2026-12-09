/**
 * The Fundi job lifecycle:
 * REQUEST INITIATION -> BOOKING FEE PAYMENT (PAYMENT_PENDING -> PAID)
 * -> DISPATCH / TECHNICIAN OFFER (DISPATCHED)
 * -> CONVERSATION & PRICE NEGOTIATION (NEGOTIATING)
 * -> COOPERATION CONFIRMED -> IN PROGRESS -> COMPLETED / CANCELLED
 */
import type { Coordinates } from '@/lib/location';
import { DEFAULT_BOOKING_FEE, getServiceBookingFee } from '@/constants/services';

export { getServiceBookingFee };

export type RequestType = 'STANDARD' | 'SOS';

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';

export type BookingFee = {
  amount: number;
  currency: string;
  status: PaymentStatus;
  paidAt?: string;
  transactionId?: string;
};

export type JobStatus =
  | 'REQUESTED'
  | 'MATCHING'
  | 'SEARCHING_DISPATCH'
  | 'OFFERED'
  | 'ACCEPTED'
  | 'PAYMENT_PENDING'
  | 'PAID'
  | 'VISIT_PAID'
  | 'DISPATCHED'
  | 'NEGOTIATING'
  | 'COOPERATION_CONFIRMED'
  | 'ACTIVE' | 'IN_PROGRESS'
  | 'EN_ROUTE'
  | 'ARRIVED'
  | 'DIAGNOSING'
  | 'DIAGNOSIS_COMPLETE'
  | 'QUOTE_PENDING'
  | 'QUOTE_APPROVED'
  | 'REPAIR_IN_PROGRESS'
  | 'ADDITIONAL_APPROVAL_REQUIRED'
  | 'REPAIR_COMPLETED'
  | 'PAYMENT_REPORTED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DECLINED'
  | 'DISPUTED';

export type RequestStatus = JobStatus;

export type RequestLifecycleStatus =
  | 'REQUEST_RECEIVED'
  | 'PENDING_RESPONSE'
  | 'OFFER_MADE'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'PAYMENT_PENDING'
  | 'PAID'
  | 'DISPATCHED'
  | 'NEGOTIATING'
  | 'COOPERATION_CONFIRMED'
  | 'ACTIVE' | 'IN_PROGRESS';

/** Customer-facing wording for each status. */
export const STATUS_LABEL: Record<JobStatus, string> = {
  REQUESTED: 'Request sent',
  MATCHING: 'Choose a technician',
  SEARCHING_DISPATCH: 'Dispatching technician',
  OFFERED: 'Technician found',
  ACCEPTED: 'Request accepted',
  PAYMENT_PENDING: 'Booking fee pending',
  PAID: 'Booking fee paid · chat ready',
  VISIT_PAID: 'Booking fee paid · chat ready',
  DISPATCHED: 'Technician dispatched',
  NEGOTIATING: 'Price negotiation',
  COOPERATION_CONFIRMED: 'Cooperation confirmed',
  ACTIVE: 'Active', IN_PROGRESS: 'In Progress',
  EN_ROUTE: 'On the way',
  ARRIVED: 'Technician arrived',
  DIAGNOSING: 'Diagnosing',
  DIAGNOSIS_COMPLETE: 'Diagnosis complete',
  QUOTE_PENDING: 'Quote awaiting approval',
  QUOTE_APPROVED: 'Quote approved',
  REPAIR_IN_PROGRESS: 'Repair in progress',
  ADDITIONAL_APPROVAL_REQUIRED: 'Extra work needs approval',
  REPAIR_COMPLETED: 'Repair completed',
  PAYMENT_REPORTED: 'Payment recorded',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  DECLINED: 'Declined',
  DISPUTED: 'Disputed',
};

/** Which palette token a status badge should use. */
export type StatusTone = 'progress' | 'action' | 'success' | 'danger';

export const STATUS_TONE: Record<JobStatus, StatusTone> = {
  REQUESTED: 'progress',
  MATCHING: 'progress',
  SEARCHING_DISPATCH: 'progress',
  OFFERED: 'action',
  ACCEPTED: 'action',
  PAYMENT_PENDING: 'action',
  PAID: 'progress',
  VISIT_PAID: 'progress',
  DISPATCHED: 'progress',
  NEGOTIATING: 'progress',
  COOPERATION_CONFIRMED: 'progress',
  ACTIVE: 'progress', IN_PROGRESS: 'progress',
  EN_ROUTE: 'progress',
  ARRIVED: 'progress',
  DIAGNOSING: 'progress',
  DIAGNOSIS_COMPLETE: 'progress',
  QUOTE_PENDING: 'action',
  QUOTE_APPROVED: 'progress',
  REPAIR_IN_PROGRESS: 'progress',
  ADDITIONAL_APPROVAL_REQUIRED: 'action',
  REPAIR_COMPLETED: 'progress',
  PAYMENT_REPORTED: 'progress',
  COMPLETED: 'success',
  CANCELLED: 'danger',
  DECLINED: 'danger',
  DISPUTED: 'danger',
};

/** A job is finished when it reaches one of these. */
export const CLOSED_STATUSES: JobStatus[] = ['COMPLETED', 'CANCELLED', 'DECLINED'];

export function isClosed(status: JobStatus): boolean {
  return CLOSED_STATUSES.includes(status);
}

/** Whether a job ended prematurely due to cancellation or declining. */
export function isTerminated(status: JobStatus): boolean {
  return status === 'CANCELLED' || status === 'DECLINED';
}

export function formatCompactAmount(amount: number): string {
  const absolute = Math.abs(amount);
  if (absolute >= 999_500) {
    return `${(amount / 1_000_000).toFixed(absolute >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  }
  if (absolute >= 1_000) {
    return `${(amount / 1_000).toFixed(absolute >= 100_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  return Math.round(amount).toLocaleString('en-US');
}

export type Technician = {
  id: string;
  name: string;
  skill: string;
  /** Average customer score; null when unknown or not rated yet (never estimated). */
  rating: number | null;
  reviewsCount?: number;
  /** Null when unknown on this screen. */
  jobsCompleted: number | null;
  distanceKm?: number;
  etaMinutes: number;
  initials: string;
  phone: string;
  email?: string | null;
  yearsExperience: number;
  location?: Coordinates;
  avatarUrl?: string;
  photoUri?: string;
};

export type QuoteLine = {
  label: string;
  quantity: number;
  unitPrice: number;
};

export type Quote = {
  diagnosis: string;
  parts: QuoteLine[];
  labour: number;
};

export type AdditionalWork = {
  reason: string;
  parts: QuoteLine[];
  labour: number;
};

export type Rating = {
  overall: number;
  quality: number;
  professionalism: number;
  arrival: number;
  communication: number;
  value: number;
  comment: string;
};

export type SettlementMethod = 'Fundi' | 'Cash' | 'Mobile Money' | 'Other';
export type PaymentMethod = 'Card' | 'Mobile Money' | 'Fundi Wallet';

export type JobEvent = {
  id: string;
  status: JobStatus;
  title: string;
  text: string;
  at: string;
};

export interface ServiceRequest {
  id: string;
  reference: string;
  service: string;
  problem: string;
  urgency: 'Emergency' | 'Today' | 'Schedule';
  scheduledFor?: string;
  locationLabel: string;
  locationLatitude?: number;
  locationLongitude?: number;
  photoUri?: string;
  photoUris?: string[];
  /**
   * Local video the customer attached. Like photoUri it is a device URI until
   * the backend's upload endpoint (POST /uploads/presign) exists; the request
   * payload then carries the uploaded URL instead.
   */
  videoUri?: string;
  videoUris?: string[];
  status: JobStatus;
  /** ISO timestamp of the last status change. */
  statusSince: string;
  createdAt: string;
  technician?: Technician;
  chatThreadId?: string;
  chatId?: string;
  quote?: Quote;
  additionalWork?: AdditionalWork;
  additionalWorkApproved?: boolean;
  settlementMethod?: SettlementMethod;
  rating?: Rating;
  completedAt?: string;
  clientName?: string;
  clientPhone?: string;
  clientAvatarUrl?: string;
  agreedPrice?: number;
  proposedPrice?: number;
  completedPhotoUri?: string;
  cancellationReason?: string;
  cooperationStatus?: 'PENDING' | 'CONFIRMED';
  workStatus?: 'PENDING' | 'HEADING_TO_LOCATION' | 'ARRIVED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED';
  workStatusReason?: string;
  /** The client confirms the finished work before this, or it completes on its own. */
  completionConfirmationDueAt?: string;
  paymentId?: string;
  /** For a request booked again after it was cancelled: the request it replaces. */
  rebookOf?: string;
  /** The client tapped "I have paid" and Fundi is checking the payment. */
  paymentReported?: boolean;
  phoneVerificationId?: string;
  serviceCategoryId?: string;
  offerId?: string;
  /** Before assignment: the technician the client's request is routed to (or who last let it go). */
  routedTechnician?: { id: string; name: string; avatarUrl?: string; pending: boolean };
  events: JobEvent[];
  type: RequestType;
  bookingFee: {
    amount: number;
    currency: string;
    status: PaymentStatus;
    paidAt?: string;
    transactionId?: string;
  };
}

export interface Job extends ServiceRequest {}

/** Single flat Service Booking Fee paid to confirm the booking and unlock direct technician messaging. */
export const FLAT_BOOKING_FEE = DEFAULT_BOOKING_FEE;
export const FLAT_BOOKING_FEE_CURRENCY = 'RWF';

export function formatBookingFee(amount: number = FLAT_BOOKING_FEE, currency: string = FLAT_BOOKING_FEE_CURRENCY): string {
  if (currency === 'RWF') {
    return `RWF ${amount.toLocaleString()}`;
  }
  return `$${amount.toLocaleString()}`;
}

export const EMERGENCY_DISPATCH_FEE = 5000;

/** Fundi platform commission rate on services. */
export const COMMISSION_RATE = 0.3;

/** "Tue 8 Oct, 10:00" — the day and time a scheduled visit was booked for. */
export function formatSchedule(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${day}, ${time}`;
}

/** Urgency as the customer reads it, with the booked time for a scheduled visit. */
export function urgencyText(job: Pick<Job, 'urgency' | 'scheduledFor'>): string {
  return job.urgency === 'Schedule' && job.scheduledFor ? `Schedule · ${formatSchedule(job.scheduledFor)}` : job.urgency;
}

export function quoteSubtotal(quote: Quote): number {
  const parts = quote.parts.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  return parts + quote.labour;
}

export function additionalSubtotal(work: AdditionalWork): number {
  const parts = work.parts.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  return parts + work.labour;
}

/** Repair total including any approved extra work. */
export function repairTotal(job: Job): number {
  const base = job.quote ? quoteSubtotal(job.quote) : 0;
  const extra = job.additionalWork && job.additionalWorkApproved ? additionalSubtotal(job.additionalWork) : 0;
  return base + extra;
}

/** What the customer still owes: repair total minus the Service Booking Fee already paid. */
export function balanceDue(job: Job): number {
  const paidBookingFee = job.bookingFee?.status === 'PAID' ? job.bookingFee.amount : 0;
  return Math.max(repairTotal(job) - paidBookingFee, 0);
}

/** Amounts in the app are Rwandan francs, which have no minor unit. */
export function formatMoney(amount: number): string {
  return `RWF ${Math.round(amount).toLocaleString('en-US')}`;
}
