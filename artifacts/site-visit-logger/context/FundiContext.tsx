import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { jobsKey, LEGACY_JOBS_KEY } from '@/constants/storage';
import { inferUploadMimeType, MAX_UPLOAD_SIZE_BYTES, MAX_UPLOAD_SIZE_LABEL } from '@/constants/uploads';
import { getServiceBookingFee } from '@/constants/services';
import { useAuth } from '@/context/AuthContext';
import {
  cancelCustomerJob,
  confirmJobCooperation,
  createBookingPayment as apiCreateBookingPayment,
  createCustomerJob,
  fetchCustomerJobs,
  proposeTechnician,
  requestJobPhoneVerification,
  verifyJobPhone,
  type BackendJob,
  type CreateBookingPaymentResponse,
  type CreateJobInput,
  type PhoneVerificationRequestResponse,
  type VerifyPhoneResponse,
  jobMediaUrl,
} from '@/lib/jobs-api';
import {
  isClosed,
  type BookingFee,
  type Job,
  type JobEvent,
  type JobStatus,
  type PaymentMethod,
  type PaymentStatus,
  type Quote,
  type RequestLifecycleStatus,
  type RequestStatus,
  type RequestType,
  type ServiceRequest,
  type SettlementMethod,
  type Technician,
} from '@/constants/jobs';

export type {
  BookingFee,
  Job,
  JobStatus,
  PaymentStatus,
  RequestLifecycleStatus,
  RequestStatus,
  RequestType,
  ServiceRequest,
} from '@/constants/jobs';

type RequestMedia = {
  uri: string;
  sizeBytes?: number;
  mimeType?: string;
};

type NewRequest = Pick<
  Job,
  'service' | 'problem' | 'urgency' | 'locationLabel' | 'locationLatitude' | 'locationLongitude' | 'photoUri' | 'videoUri'
> & {
  type?: RequestType;
  bookingFee?: BookingFee;
  photos?: RequestMedia[];
  videos?: RequestMedia[];
  photoSizeBytes?: number;
  photoMimeType?: string;
  videoSizeBytes?: number;
  videoMimeType?: string;
};

/** Jobs on the API have UUIDs; phone-only drafts have ids like job-123-abc. */
const API_JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function mapBackendJobToFrontendJob(backendJob: BackendJob): Job {
  const photoMedia = backendJob.media?.filter((m) => m.type === 'PHOTO') ?? [];
  const videoMedia = backendJob.media?.filter((m) => m.type === 'VIDEO') ?? [];
  const photoUris = photoMedia.map(jobMediaUrl);
  const videoUris = videoMedia.map(jobMediaUrl);

  let status: JobStatus = 'REQUESTED';
  if (backendJob.status === 'CANCELLED') {
    status = 'CANCELLED';
  } else if (backendJob.status === 'COMPLETED') {
    status = 'COMPLETED';
  } else if (backendJob.status === 'IN_PROGRESS') {
    status = 'IN_PROGRESS';
  } else if ((backendJob.status === 'ASSIGNED' || backendJob.status === 'PAUSED')) {
    // Accepted is ACTIVE; once the technician is working (or on hold, or done) it is IN_PROGRESS.
    status = ['IN_PROGRESS', 'ON_HOLD', 'COMPLETED'].includes(backendJob.workStatus) ? 'IN_PROGRESS' : 'ACTIVE';
  } else if (backendJob.status === 'OPEN') {
    if (backendJob.dispatchStatus === 'OFFERED') {
      status = 'OFFERED';
    } else {
      status = backendJob.requestType === 'SOS' ? 'SEARCHING_DISPATCH' : 'REQUESTED';
    }
  }

  let tech: Technician | undefined = undefined;
  if (backendJob.currentTechnician) {
    const prof = backendJob.currentTechnician.profile;
    tech = {
      id: backendJob.currentTechnician.id,
      name: backendJob.currentTechnician.fullName,
      phone: '',
      skill: prof?.serviceExperiences?.[0]?.category?.name || prof?.serviceExperiences?.[0]?.customName || backendJob.service || 'Specialist',
      // The job payload has no ratings; the profile screen loads the real ones.
      rating: null,
      jobsCompleted: null,
      etaMinutes: 15,
      initials: backendJob.currentTechnician.fullName.slice(0, 2).toUpperCase(),
      yearsExperience: prof?.yearsOfExperience || 3,
      location: {
        latitude: backendJob.location?.latitude ?? -1.9441,
        longitude: backendJob.location?.longitude ?? 30.0619,
      },
      avatarUrl: prof?.profilePictureUrl ?? undefined,
      photoUri: prof?.profilePictureUrl ?? undefined,
    };
  }

  const feeAmount = backendJob.bookingPayment?.amount ?? (backendJob.serviceCategory?.bookingFee || 3000);

  return {
    id: backendJob.id,
    reference: `FND-${backendJob.id.slice(-4).toUpperCase()}`,
    service: backendJob.serviceCategory?.name || backendJob.service || 'Service Request',
    serviceCategoryId: backendJob.serviceCategory?.id,
    problem: backendJob.description,
    urgency: backendJob.requestType === 'SOS' || backendJob.priority === 'URGENT' ? 'Emergency' : 'Today',
    locationLabel: backendJob.location?.address || 'Kigali, Rwanda',
    locationLatitude: backendJob.location?.latitude,
    locationLongitude: backendJob.location?.longitude,
    photoUri: photoUris[0],
    photoUris,
    videoUri: videoUris[0],
    videoUris,
    status,
    statusSince: backendJob.updatedAt || backendJob.createdAt,
    createdAt: backendJob.createdAt,
    completedAt: backendJob.completedAt ?? undefined,
    cancellationReason: backendJob.cancellationReason ?? undefined,
    technician: tech,
    routedTechnician: (() => {
      const routed = backendJob.activeOffer ?? backendJob.lastOffer;
      return routed
        ? {
            id: routed.technicianId,
            name: routed.technicianName,
            avatarUrl: routed.technicianProfilePictureUrl ?? undefined,
            pending: Boolean(backendJob.activeOffer),
          }
        : undefined;
    })(),
    type: backendJob.requestType === 'SOS' ? 'SOS' : 'STANDARD',
    agreedPrice: backendJob.offeredAmount || undefined,
    cooperationStatus: backendJob.cooperationStatus,
    workStatus: backendJob.workStatus,
    workStatusReason: backendJob.workStatusReason ?? undefined,
    completionConfirmationDueAt: backendJob.completionConfirmationDueAt ?? undefined,
    paymentId: backendJob.bookingPayment?.id,
    bookingFee: {
      amount: feeAmount,
      currency: backendJob.bookingPayment?.currency || backendJob.currency || 'RWF',
      status: backendJob.bookingPayment ? 'PAID' : 'PENDING',
      paidAt: backendJob.bookingPayment?.paidAt,
      transactionId: backendJob.bookingPayment?.externalPaymentId,
    },
    events: [],
  };
}

type FundiContextValue = {
  jobs: Job[];
  isHydrated: boolean;
  getJob: (id: string) => Job | undefined;
  refreshJobs: () => Promise<void>;
  /** Every status change in reverse-chronological order, newest first. */
  events: (JobEvent & { jobId: string; service: string })[];
  /** Saves a new request; with `replaceId`, updates that unpaid draft instead of adding another. */
  addRequest: (request: NewRequest, replaceId?: string) => Promise<string>;
  createDraftRequest: (data: Partial<ServiceRequest>) => string;
  /** `amount` is what the API charged; without it the fee already on the job is kept. */
  markBookingFeePaid: (requestId: string, transactionId: string, amount?: number) => void;
  /** Records that a payment was reported ("I have paid") and is waiting for Fundi to confirm it. */
  setPaymentReported: (requestId: string, reported: boolean) => void;
  initializeChatId: (requestId: string, chatId?: string) => string;
  /** Customer saw the matched technician and wants to continue. */
  acceptOffer: (id: string) => void;
  payBookingFee: (id: string, method?: PaymentMethod) => void;
  approveQuote: (id: string) => void;
  declineQuote: (id: string) => void;
  approveAdditionalWork: (id: string) => void;
  declineAdditionalWork: (id: string) => void;
  startSettlement: (id: string) => void;
  recordSettlement: (id: string, method: SettlementMethod) => void;
  cancelJob: (id: string, reason?: string, recipientPhones?: string[]) => Promise<void>;
  updateJob: (id: string, updates: Partial<Job>, recipientPhones?: string[]) => void;
  advance: (id: string, next: JobStatus) => void;
  assignEmergencyTechnician: (id: string, technician: Technician) => void;
  /** Assigns a manually selected mock technician to the request. */
  selectTechnician: (id: string, technician: Technician) => void;
  linkChatThread: (id: string, threadId: string) => void;
  findAnotherTechnician: (id: string) => void;
  markArrived: (id: string) => void;
  submitDiagnosis: (id: string, quote: Quote) => void;
  completeRepair: (id: string) => void;
  // Real backend workflow methods
  /** Creates the job on the API; `replacesDraftId` is the phone-only draft it replaces. */
  createBackendJob: (input: CreateJobInput, replacesDraftId?: string) => Promise<BackendJob>;
  requestPhoneVerification: (phoneNumber?: string) => Promise<PhoneVerificationRequestResponse>;
  verifyPhoneOtp: (verificationId: string, otp: string) => Promise<VerifyPhoneResponse>;
  createBookingPayment: (serviceCategoryId: string, requestType?: 'NORMAL' | 'SOS', phoneNumber?: string) => Promise<CreateBookingPaymentResponse>;
  proposeTechnicianToJob: (jobId: string, technicianId: string) => Promise<BackendJob>;
  confirmCooperation: (jobId: string) => Promise<BackendJob>;
};

export const FundiContext = createContext<FundiContextValue | undefined>(undefined);

/** Customer-facing copy for the notification feed, one entry per status change. */
const EVENT_COPY: Partial<Record<JobStatus, { title: string; text: string }>> = {
  REQUESTED: { title: 'Request sent', text: 'Choose an available technician for your request.' },
  MATCHING: { title: 'Choose a technician', text: 'Browse the available technicians.' },
  SEARCHING_DISPATCH: { title: 'Emergency Dispatch Active', text: 'Alerting nearby verified emergency technicians...' },
  OFFERED: { title: 'Technician selected', text: 'Review the technician you selected before continuing.' },
  ACCEPTED: { title: 'Request accepted', text: 'Confirm the Service Booking Fee to unlock technician dispatch and chat.' },
  PAYMENT_PENDING: { title: 'Booking fee pending', text: 'Confirm the Service Booking Fee to unlock technician dispatch and chat.' },
  PAID: { title: 'Booking fee confirmed', text: 'Service Booking Fee received. Your technician is dispatched and chat is ready.' },
  VISIT_PAID: { title: 'Booking fee confirmed', text: 'Service Booking Fee received. Your technician is dispatched and chat is ready.' },
  DISPATCHED: { title: 'Technician dispatched', text: 'A technician has been dispatched to your service location.' },
  NEGOTIATING: { title: 'Price negotiation active', text: 'Review and agree upon service pricing with your technician in chat.' },
  COOPERATION_CONFIRMED: { title: 'Cooperation confirmed', text: 'Both parties agreed on terms and confirmed cooperation.' },
  ACTIVE: { title: 'Technician accepted request', text: 'Technician accepted the job. Coordinate details in chat.' },
  IN_PROGRESS: { title: 'Job in progress', text: 'Technician has started work on your job.' },
  EN_ROUTE: { title: 'Your technician is on the way', text: 'Follow the arrival time on the tracking screen.' },
  ARRIVED: { title: 'Your technician has arrived', text: 'Diagnosis will begin shortly.' },
  DIAGNOSING: { title: 'Diagnosis in progress', text: 'Your technician is inspecting the problem.' },
  DIAGNOSIS_COMPLETE: { title: 'Diagnosis completed', text: 'A repair quote is being prepared for you.' },
  QUOTE_PENDING: { title: 'Quote received', text: 'Review the repair quote and approve it to continue.' },
  QUOTE_APPROVED: { title: 'Repair approved', text: 'Your technician is starting the repair.' },
  REPAIR_IN_PROGRESS: { title: 'Repair in progress', text: 'We will let you know as soon as the work is done.' },
  ADDITIONAL_APPROVAL_REQUIRED: { title: 'Extra work needs your approval', text: 'Nothing is charged until you approve it.' },
  REPAIR_COMPLETED: { title: 'Repair completed', text: 'Review the summary and settle the balance.' },
  PAYMENT_REPORTED: { title: 'Payment recorded', text: 'Your invoice is ready to view.' },
  COMPLETED: { title: 'Job completed', text: 'Thanks for using Fundi. Rate your technician to help others.' },
  CANCELLED: { title: 'Request cancelled', text: 'This job was cancelled.' },
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function mapJob(job: BackendJob): Job {
  const technician = job.currentTechnician
    ? {
        id: job.currentTechnician.id,
        name: job.currentTechnician.fullName,
        skill: job.service ?? 'Technician',
        rating: 0,
        jobsCompleted: 0,
        distanceKm: 0,
        etaMinutes: 0,
        initials: job.currentTechnician.fullName
          .split(/\s+/u)
          .map((part) => part[0] ?? '')
          .join('')
          .slice(0, 2)
          .toUpperCase(),
        phone: job.currentTechnician.phoneNumber ?? '',
        email: job.currentTechnician.email ?? null,
        yearsExperience: 0,
      }
    : undefined;
  const priorityToUrgency: Record<BackendJob['priority'], Job['urgency']> = {
    LOW: 'Schedule',
    NORMAL: 'Schedule',
    HIGH: 'Today',
    URGENT: 'Emergency',
  };
  return {
    id: job.id,
    reference: job.reference,
    service: job.service ?? 'Unspecified service',
    problem: job.description,
    urgency: job.scheduledFor
      ? 'Schedule'
      : priorityToUrgency[job.priority],
    scheduledFor: job.scheduledFor ?? undefined,
    locationLabel: job.location.address,
    photoUri: job.media?.[0]?.downloadPath,
    status: mapStatus(job),
    statusSince: job.updatedAt,
    createdAt: job.createdAt,
    technician,
    takenByTechnician: Boolean(technician),
    visitFee: job.bookingPayment?.amount ?? 0,
    visitPaymentMethod: job.bookingPayment
      ? job.bookingPayment.provider === 'MTN'
        ? 'MTN Mobile Money'
        : job.bookingPayment.provider === 'AIRTEL'
          ? 'Airtel Money'
          : job.bookingPayment.provider === 'CREDIT_CARD'
            ? 'Credit card'
            : 'Booking payment'
      : undefined,
    quote: job.quote ?? undefined,
    additionalWork: job.additionalWork ?? undefined,
    additionalWorkApproved:
      job.additionalWorkApproved ?? job.additionalWorkStatus === 'APPROVED',
    settlementMethod: job.settlementMethod as SettlementMethod | undefined,
    completedAt: job.completedAt ?? undefined,
    rating: job.rating ?? undefined,
    cancellationReason: job.cancellationReason ?? undefined,
    events: [],
    offerId: job.activeOffer?.id,
    workStatusReason: job.workStatusReason ?? undefined,
    completionConfirmationDueAt: job.completionConfirmationDueAt ?? undefined,
  };
}

/**
 * Moves a job to `next`, attaching whatever data that stage introduces and
 * appending a notification event. Pure — callers replace the job in state.
 */
function transition(job: Job, next: JobStatus): Job {
  if (next === 'ACTIVE' && job.bookingFee?.status !== 'PAID') {
    throw new Error(`Cannot transition unpaid request (${job.id}) to ACTIVE status: booking fee must be PAID.`);
  }

  const now = new Date().toISOString();
  const moved: Job = { ...job, status: next, statusSince: now };

  if (next === 'COMPLETED') {
    moved.completedAt = now;
  }

  const copy = EVENT_COPY[next];
  if (copy) {
    const event: JobEvent = { id: makeId('evt'), status: next, title: copy.title, text: copy.text, at: now };
    moved.events = [...job.events, event];
  }
  return moved;
}

/**
 * Reads one account's jobs. Installs from before sign-in existed kept a single
 * unscoped list, so the first account to sign in adopts it.
 */
async function loadJobs(key: string): Promise<Job[]> {
  let stored = await AsyncStorage.getItem(key);
  if (stored === null) {
    const legacy = await AsyncStorage.getItem(LEGACY_JOBS_KEY);
    if (legacy !== null) {
      await AsyncStorage.setItem(key, legacy);
      await AsyncStorage.removeItem(LEGACY_JOBS_KEY);
      stored = legacy;
    }
  }
  if (!stored) return [];
  try {
    const parsed = JSON.parse(stored) as Partial<Job>[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => ({
      ...item,
      type: item.type ?? 'STANDARD',
      bookingFee: item.bookingFee ?? {
        amount: getServiceBookingFee(item.service),
        currency: 'RWF',
        status: item.status === 'PAID' || item.status === 'VISIT_PAID' ? 'PAID' : 'PENDING',
        paidAt: item.status === 'PAID' || item.status === 'VISIT_PAID' ? item.statusSince : undefined,
      },
    })) as Job[];
  } catch {
    return [];
  }
}

export function FundiProvider({ children }: { children: ReactNode }) {
  const { account, isHydrated: sessionReady, apiRequest } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const jobsRef = useRef<Job[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  // Job history belongs to the phone number that created it.
  const storageKey = account ? jobsKey(account.phone) : null;
  const isHydrated = sessionReady && (storageKey === null || loadedKey === storageKey);

  const refreshJobs = useCallback(async () => {
    if (!account) return;
    try {
      const serverJobs = await fetchCustomerJobs();
      const mapped = serverJobs.map(mapBackendJobToFrontendJob);
      const serverIds = new Set(mapped.map((j) => j.id));
      // Phone-only drafts that are not on the API yet. A draft marked paid is a
      // leftover copy of a request the API already has (older app versions kept it).
      const localOnly = jobsRef.current.filter(
        (j) => !serverIds.has(j.id) && !(j.bookingFee?.status === 'PAID' && !API_JOB_ID.test(j.id)),
      );
      const combined = [...mapped, ...localOnly];
      jobsRef.current = combined;
      setJobs(combined);
      if (storageKey) {
        await AsyncStorage.setItem(storageKey, JSON.stringify(combined)).catch(() => {});
      }
    } catch {
      // Backend fetch failure is non-fatal: offline/local storage continues to work
    }
  }, [account, storageKey]);

  useEffect(() => {
    if (!storageKey) {
      jobsRef.current = [];
      setJobs([]);
      setNotifications([]);
      setLoadedAccount(null);
      return;
    }
    let mounted = true;
    jobsRef.current = [];
    setJobs([]);
    setLoadedKey(null);
    loadJobs(storageKey)
      .then((stored) => {
        if (!mounted) return;
        jobsRef.current = stored;
        setJobs(stored);
        setLoadedKey(storageKey);
        // Refresh from real backend API immediately after loading cached jobs
        void refreshJobs();
      })
      .catch(() => {
        if (!mounted) return;
        setJobs([]);
        setLoadedKey(storageKey);
      });
    return () => {
      mounted = false;
    };
  }, [storageKey, refreshJobs]);

  // Persist after hydration only, so an early write cannot clobber saved jobs.
  useEffect(() => {
    if (!storageKey || loadedKey !== storageKey) return;
    AsyncStorage.setItem(storageKey, JSON.stringify(jobs)).catch(() => {
      // Storage failures are non-fatal: the journey keeps working in memory.
    });
  }, [jobs, loadedKey, storageKey]);

  const update = useCallback((id: string, change: (job: Job) => Job, recipientPhones?: string[]) => {
    const currentJob = jobsRef.current.find((job) => job.id === id);
    if (!currentJob) return;
    const updatedJob = change(currentJob);

    if (updatedJob.status === 'ACTIVE' && updatedJob.bookingFee?.status !== 'PAID') {
      throw new Error(`Cannot transition unpaid request (${updatedJob.id}) to ACTIVE status: booking fee must be PAID.`);
    }

    if (updatedJob.chatId && updatedJob.bookingFee?.status !== 'PAID') {
      throw new Error(`Cannot initialize chatId on unpaid request (${updatedJob.id}): booking fee must be PAID.`);
    }

    const updatedJobs = jobsRef.current.map((job) => (job.id === id ? updatedJob : job));
    jobsRef.current = updatedJobs;
    setJobs(updatedJobs);
  }, []);

  const advance = useCallback(
    (id: string, next: JobStatus) => {
      update(id, (job) => transition(job, next));
    },
    [update],
  );

  const selectTechnician = useCallback(
    (id: string, technician: Technician) => {
      // Any request not paid yet can have its technician chosen or changed.
      update(id, (job) =>
        job.bookingFee?.status !== 'PAID' &&
        ['REQUESTED', 'MATCHING', 'OFFERED', 'ACCEPTED', 'PAYMENT_PENDING', 'CANCELLED', 'SEARCHING_DISPATCH'].includes(job.status)
          ? transition({ ...job, technician }, 'OFFERED')
          : job,
      );
    },
    [update],
  );

  const assignEmergencyTechnician = useCallback(
    (id: string, technician: Technician) => {
      update(id, (job) => transition({ ...job, technician }, 'ACCEPTED'));
    },
    [update],
  );

  const linkChatThread = useCallback(
    (id: string, threadId: string) => {
      update(id, (job) => {
        if (job.bookingFee?.status !== 'PAID' && (job.status === 'PAYMENT_PENDING' || job.type === 'SOS')) {
          throw new Error(`Cannot initialize chatId on unpaid request (${job.id}): booking fee must be PAID.`);
        }
        return {
          ...job,
          chatThreadId: threadId,
          ...(job.bookingFee?.status === 'PAID' ? { chatId: threadId } : {}),
        };
      });
    },
    [update],
  );

  const initializeChatId = useCallback(
    (requestId: string, explicitChatId?: string): string => {
      const job = jobsRef.current.find((j) => j.id === requestId);
      if (!job) throw new Error(`Request not found: ${requestId}`);
      if (job.bookingFee?.status !== 'PAID') {
        throw new Error(`Cannot initialize chatId on unpaid request (${requestId}): booking fee must be PAID.`);
      }
      const finalChatId = explicitChatId || makeId('chat');
      update(requestId, (current) => ({
        ...current,
        chatId: finalChatId,
        chatThreadId: current.chatThreadId ?? finalChatId,
      }));
      return finalChatId;
    },
    [update],
  );

  const createDraftRequest = useCallback(
    (data: Partial<ServiceRequest>): string => {
      const bookingFeeStatus: PaymentStatus = data.bookingFee?.status ?? 'PENDING';
      const isPaid = bookingFeeStatus === 'PAID';

      if (!isPaid && data.status === 'ACTIVE') {
        throw new Error('Cannot transition unpaid request to ACTIVE status: booking fee must be PAID.');
      }
      if (!isPaid && data.chatId) {
        throw new Error('Cannot initialize chatId on unpaid request: booking fee must be PAID.');
      }

      const now = new Date().toISOString();
      const id = data.id ?? makeId('job');
      const urgency = data.urgency ?? (data.type === 'SOS' ? 'Emergency' : 'Today');
      const initialStatus: JobStatus = data.status ?? 'PAYMENT_PENDING';
      const feeAmount = data.bookingFee?.amount ?? getServiceBookingFee(data.service);

      const draft: Job = {
        id,
        reference: data.reference ?? makeReference(),
        service: data.service ?? (data.type === 'SOS' ? 'Emergency SOS' : 'General Maintenance'),
        serviceCategoryId: data.serviceCategoryId,
        problem: data.problem ?? '',
        urgency,
        locationLabel: data.locationLabel ?? 'Current Location',
        locationLatitude: data.locationLatitude,
        locationLongitude: data.locationLongitude,
        photoUri: data.photoUri,
        photoUris: data.photoUris ?? (data.photoUri ? [data.photoUri] : []),
        videoUri: data.videoUri,
        videoUris: data.videoUris ?? (data.videoUri ? [data.videoUri] : []),
        scheduledFor: data.scheduledFor,
        status: initialStatus,
        statusSince: now,
        createdAt: data.createdAt ?? now,
        technician: data.technician,
        rebookOf: data.rebookOf,
        chatThreadId: isPaid ? (data.chatThreadId ?? data.chatId) : undefined,
        chatId: isPaid ? (data.chatId ?? data.chatThreadId) : undefined,
        quote: data.quote,
        additionalWork: data.additionalWork,
        additionalWorkApproved: data.additionalWorkApproved,
        settlementMethod: data.settlementMethod,
        rating: data.rating,
        completedAt: data.completedAt,
        type: data.type ?? 'STANDARD',
        bookingFee: {
          amount: feeAmount,
          currency: data.bookingFee?.currency ?? 'RWF',
          status: bookingFeeStatus,
          paidAt: data.bookingFee?.paidAt,
          transactionId: data.bookingFee?.transactionId,
        },
        events: data.events ?? [],
      };

      const copy = EVENT_COPY[initialStatus];
      if (copy && draft.events.length === 0) {
        draft.events = [{ id: makeId('evt'), status: initialStatus, title: copy.title, text: copy.text, at: now }];
      }

      const updatedJobs = [draft, ...jobsRef.current];
      jobsRef.current = updatedJobs;
      setJobs(updatedJobs);

      if (draft.events[0]) {
      }

      return id;
    },
    [],
  );

  const setPaymentReported = useCallback(
    (requestId: string, reported: boolean) => {
      const current = jobsRef.current.find((job) => job.id === requestId);
      if (!current || Boolean(current.paymentReported) === reported) return;
      update(requestId, (job) => ({ ...job, paymentReported: reported }));
    },
    [update],
  );

  const markBookingFeePaid = useCallback(
    (requestId: string, transactionId: string, amount?: number) => {
      update(requestId, (job) => {
        const now = new Date().toISOString();
        const updatedBookingFee: BookingFee = {
          ...job.bookingFee,
          amount: amount ?? job.bookingFee?.amount ?? getServiceBookingFee(job.service),
          currency: job.bookingFee?.currency ?? 'RWF',
          status: 'PAID',
          paidAt: now,
          transactionId,
        };
        const nextStatus: JobStatus =
          job.type === 'SOS'
            ? 'SEARCHING_DISPATCH'
            : job.status === 'PAYMENT_PENDING' || job.status === 'ACCEPTED' || job.status === 'VISIT_PAID'
              ? 'PAID'
              : job.status;

        const updatedJob: Job = {
          ...job,
          bookingFee: updatedBookingFee,
        };

        return nextStatus !== job.status ? transition(updatedJob, nextStatus) : updatedJob;
      });
    },
    [update],
  );

  const findAnotherTechnician = useCallback(
    (id: string) => {
      update(id, (job) => {
        if (isClosed(job.status)) return job;
        const { technician: _technician, chatThreadId: _chatThreadId, ...availableJob } = job;
        return job.status === 'MATCHING' ? availableJob : transition(availableJob, 'MATCHING');
      });
    },
    [update],
  );

  const markArrived = useCallback(
    (id: string) => {
      update(id, (job) => (job.status === 'EN_ROUTE' ? transition(job, 'ARRIVED') : job));
    },
    [update],
  );

  const submitDiagnosis = useCallback(
    (id: string, quote: Quote) => {
      update(id, (job) =>
        job.status === 'ARRIVED' || job.status === 'DIAGNOSING'
          ? transition({ ...job, quote }, 'DIAGNOSIS_COMPLETE')
          : job,
      );
      if (!service) throw new Error('This service is not available in the Fundi catalog yet.');
      const quote = await apiRequest<{ customerTotal: number; currency: string }>(
        `/api/v1/payments/quote?serviceCategoryId=${encodeURIComponent(service.id)}&requestType=${requestType}`,
        { method: 'GET' },
      );
      if (quote.currency !== 'RWF') {
        throw new Error(`The mobile app cannot process booking fees in ${quote.currency}.`);
      }
      return quote;
    },
    [apiRequest],
  );

  const addRequest = useCallback(
    async (request: NewRequest) => {
      if (!account) throw new Error('Sign in before requesting a service.');
      const services = await apiRequest<{ id: string; name: string }[]>(
        `/api/v1/catalog/services/search?name=${encodeURIComponent(request.service)}`,
        { method: 'GET' },
      );
      const service = services.find(
        (candidate) => candidate.name.trim().toLowerCase() === request.service.trim().toLowerCase(),
      );
      if (!service) throw new Error('This service is not available in the Fundi catalog yet.');

      if (
        request.requestType === 'NORMAL' &&
        !request.technicianId &&
        !request.companyId
      ) {
        throw new Error('Choose a technician or company before sending your request.');
      }
      const body = new FormData();
      body.append('paymentId', request.paymentId);
      body.append('serviceCategoryId', service.id);
      body.append('requestType', request.requestType);
      body.append('description', request.problem.trim());
      body.append('locationAddress', request.locationLabel.trim());
      body.append('latitude', String(request.latitude));
      body.append('longitude', String(request.longitude));
      if (request.scheduledFor) body.append('scheduledFor', request.scheduledFor);
      body.append(
        'priority',
        request.urgency === 'Emergency'
          ? 'URGENT'
          : request.urgency === 'Today'
            ? 'HIGH'
            : 'NORMAL',
      );
      if (request.photoUri) {
        const photoResponse = await fetch(request.photoUri);
        if (!photoResponse.ok) throw new Error('Could not read the selected job photo.');
        body.append('photos', await photoResponse.blob(), 'job-photo.jpg');
      }
      const created = await apiRequest<BackendJob>(
        request.requestType === 'SOS' ? '/api/v1/jobs/sos' : '/api/v1/jobs',
        { body },
      );
      if (request.requestType === 'SOS') {
        await refreshJobs();
        return created.id;
      }
      if (request.companyId) {
        await apiRequest(`/api/v1/jobs/mine/${created.id}/company-requests`, {
          body: { companyId: request.companyId },
        });
      } else {
        const requestRoute =
          request.availabilityStatus === 'OFFLINE'
            ? 'offline-requests'
            : 'requests';
        await apiRequest(
          `/api/v1/jobs/mine/${created.id}/${requestRoute}`,
          { body: { technicianId: request.technicianId } },
        );
      }
      await refreshJobs();
      return created.id;
    },
    [account, apiRequest, refreshJobs],
  );

  const addRequest = useCallback(async (request: NewRequest, replaceId?: string) => {
    const photos = request.photos ?? (request.photoUri
      ? [{ uri: request.photoUri, sizeBytes: request.photoSizeBytes, mimeType: request.photoMimeType }]
      : []);
    const videos = request.videos ?? (request.videoUri
      ? [{ uri: request.videoUri, sizeBytes: request.videoSizeBytes, mimeType: request.videoMimeType }]
      : []);

    for (const photo of photos) {
      if (photo.sizeBytes === undefined || !Number.isFinite(photo.sizeBytes) || photo.sizeBytes < 0) {
        throw new Error(`Choose each photo again so its size can be checked (maximum ${MAX_UPLOAD_SIZE_LABEL}).`);
      }
      if (photo.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
        throw new Error(`Each photo must be no larger than ${MAX_UPLOAD_SIZE_LABEL}.`);
      }
      if (!inferUploadMimeType(photo.uri, photo.mimeType)?.startsWith('image/')) {
        throw new Error('Choose photos, not videos or documents.');
      }
    }
    for (const video of videos) {
      if (video.sizeBytes === undefined || !Number.isFinite(video.sizeBytes) || video.sizeBytes < 0) {
        throw new Error(`Choose the video again so its size can be checked (maximum ${MAX_UPLOAD_SIZE_LABEL}).`);
      }
      if (video.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
        throw new Error(`Video must be no larger than ${MAX_UPLOAD_SIZE_LABEL}.`);
      }
      if (!inferUploadMimeType(video.uri, video.mimeType)?.startsWith('video/')) {
        throw new Error('Choose a video, not a photo or document.');
      }
    }
    const {
      photos: _photos,
      videos: _videos,
      photoSizeBytes: _photoSizeBytes,
      photoMimeType: _photoMimeType,
      videoSizeBytes: _videoSizeBytes,
      videoMimeType: _videoMimeType,
      ...jobRequest
    } = request;
    const now = new Date().toISOString();
    const id = makeId('job');
    const fee = getServiceBookingFee(request.service);
    const base: Job = {
      ...jobRequest,
      photoUri: photos[0]?.uri,
      photoUris: photos.map((photo) => photo.uri),
      videoUri: videos[0]?.uri,
      videoUris: videos.map((video) => video.uri),
      id,
      reference: makeReference(),
      status: 'REQUESTED',
      statusSince: now,
      createdAt: now,
      type: request.type ?? (request.urgency === 'Emergency' ? 'SOS' : 'STANDARD'),
      bookingFee: request.bookingFee ?? {
        amount: fee,
        currency: 'RWF',
        status: 'PENDING',
      },
      events: [],
    };
    // Back on the review screen and sent again: the same request, with its new details.
    const draft = replaceId
      ? jobsRef.current.find((job) => job.id === replaceId && job.bookingFee?.status !== 'PAID')
      : undefined;
    if (draft) {
      const sameService = draft.service === base.service;
      const revised: Job = {
        ...base,
        id: draft.id,
        reference: draft.reference,
        status: draft.status,
        statusSince: draft.statusSince,
        createdAt: draft.createdAt,
        events: draft.events,
        rebookOf: draft.rebookOf,
        // A technician chosen for another service no longer fits the request.
        technician: sameService ? draft.technician : undefined,
      };
      const revisedJobs = jobsRef.current.map((job) => (job.id === draft.id ? revised : job));
      jobsRef.current = revisedJobs;
      setJobs(revisedJobs);
      return draft.id;
    }
    const copy = EVENT_COPY.REQUESTED!;
    base.events = [{ id: makeId('evt'), status: 'REQUESTED', title: copy.title, text: copy.text, at: now }];
    const updatedJobs = [base, ...jobsRef.current];
    jobsRef.current = updatedJobs;
    setJobs(updatedJobs);
    return id;
  }, []);

  const cancelJob = useCallback(
    async (id: string, reason?: string, recipientPhones?: string[]) => {
      try {
        if (account) {
          await cancelCustomerJob(id, reason || 'Client cancelled request');
        }
      } catch (err) {
        console.warn('Backend job cancellation non-fatal error:', err);
      }
      update(
        id,
        (job) => ({
          ...transition(job, 'CANCELLED'),
          ...(reason ? { cancellationReason: reason } : {}),
        }),
        recipientPhones,
      );
    },
    [account, update],
  );

  const createBackendJob = useCallback(async (input: CreateJobInput, replacesDraftId?: string): Promise<BackendJob> => {
    const backendJob = await createCustomerJob(input);
    const mapped = mapBackendJobToFrontendJob(backendJob);
    // The API job takes the draft's place; keeping both listed the request twice.
    const updated = [mapped, ...jobsRef.current.filter((j) => j.id !== mapped.id && j.id !== replacesDraftId)];
    jobsRef.current = updated;
    setJobs(updated);
    if (storageKey) {
      await AsyncStorage.setItem(storageKey, JSON.stringify(updated)).catch(() => {});
    }
    return backendJob;
  }, [storageKey]);

  const requestPhoneVerification = useCallback(async (phoneNumber?: string): Promise<PhoneVerificationRequestResponse> => {
    return requestJobPhoneVerification(phoneNumber);
  }, []);

  const verifyPhoneOtp = useCallback(async (verificationId: string, otp: string): Promise<VerifyPhoneResponse> => {
    return verifyJobPhone(verificationId, otp);
  }, []);

  const createBookingPayment = useCallback(async (
    serviceCategoryId: string,
    requestType?: 'NORMAL' | 'SOS',
    phoneNumber?: string,
  ): Promise<CreateBookingPaymentResponse> => {
    return apiCreateBookingPayment(serviceCategoryId, requestType, phoneNumber);
  }, []);

  const proposeTechnicianToJob = useCallback(async (jobId: string, technicianId: string): Promise<BackendJob> => {
    const backendJob = await proposeTechnician(jobId, technicianId);
    const mapped = mapBackendJobToFrontendJob(backendJob);
    const updated = jobsRef.current.map((j) => (j.id === jobId ? mapped : j));
    jobsRef.current = updated;
    setJobs(updated);
    if (storageKey) {
      await AsyncStorage.setItem(storageKey, JSON.stringify(updated)).catch(() => {});
    }
    return backendJob;
  }, [storageKey]);

  const confirmCooperation = useCallback(async (jobId: string): Promise<BackendJob> => {
    const backendJob = await confirmJobCooperation(jobId, 'customer');
    const mapped = mapBackendJobToFrontendJob(backendJob);
    const updated = jobsRef.current.map((j) => (j.id === jobId ? mapped : j));
    jobsRef.current = updated;
    setJobs(updated);
    if (storageKey) {
      await AsyncStorage.setItem(storageKey, JSON.stringify(updated)).catch(() => {});
    }
    return backendJob;
  }, [storageKey]);

  const value = useMemo<FundiContextValue>(() => {
    const statusPath = (id: string, side: 'customer' | 'technician') =>
      `/api/v1/jobs/${side === 'customer' ? 'mine' : 'technician/mine'}/${id}/status`;

    return {
      jobs,
      isHydrated: sessionReady && (!account || loadedAccount === account.id),
      getJob: (id) => jobs.find((job) => job.id === id),
      refreshJobs,
      addRequest,
      createDraftRequest,
      markBookingFeePaid,
      setPaymentReported,
      initializeChatId,
      acceptOffer: (id) => advance(id, 'ACCEPTED'),
      payBookingFee: (id, _method) =>
        update(id, (job) =>
          transition(
            {
              ...job,
              bookingFee: {
                ...job.bookingFee,
                amount: job.bookingFee?.amount ?? getServiceBookingFee(job.service),
                currency: job.bookingFee?.currency ?? 'RWF',
                status: 'PAID',
                paidAt: new Date().toISOString(),
                transactionId: job.bookingFee?.transactionId ?? makeId('tx'),
              },
            },
            'PAID',
          ),
        ),
      approveQuote: (id) => advance(id, 'QUOTE_APPROVED'),
      declineQuote: (id) => advance(id, 'CANCELLED'),
      approveAdditionalWork: (id) =>
        update(id, (job) => transition({ ...job, additionalWorkApproved: true }, 'REPAIR_IN_PROGRESS')),
      declineAdditionalWork: (id) =>
        update(id, (job) => transition({ ...job, additionalWorkApproved: false }, 'REPAIR_IN_PROGRESS')),
      startSettlement: (id) => advance(id, 'PAYMENT_PENDING'),
      recordSettlement: (id, method) =>
        update(id, (job) => transition({ ...job, settlementMethod: method }, 'PAYMENT_REPORTED')),
      cancelJob,
      updateJob: (id, updates, recipientPhones) => update(id, (job) => { const now = new Date().toISOString(); const nextStatus = updates.status ?? job.status; let moved: Job = { ...job, ...updates, status: nextStatus, statusSince: nextStatus !== job.status ? now : job.statusSince }; if (nextStatus === 'COMPLETED') { moved.completedAt = updates.completedAt ?? now; } if (nextStatus !== job.status && EVENT_COPY[nextStatus]) { const copy = EVENT_COPY[nextStatus]!; moved.events = [...job.events, { id: makeId('evt'), status: nextStatus, title: copy.title, text: copy.text, at: now }]; } return moved; }, recipientPhones),

      advance,
      assignEmergencyTechnician,
      selectTechnician,
      linkChatThread,
      findAnotherTechnician,
      markArrived,
      submitDiagnosis,
      completeRepair,

      createBackendJob,
      requestPhoneVerification,
      verifyPhoneOtp,
      createBookingPayment,
      proposeTechnicianToJob,
      confirmCooperation,
    };
  }, [
    jobs,
    isHydrated,
    refreshJobs,
    addRequest,
    createDraftRequest,
    markBookingFeePaid,
    setPaymentReported,
    initializeChatId,
    cancelJob,
    advance,
    assignEmergencyTechnician,
    selectTechnician,
    linkChatThread,
    findAnotherTechnician,
    markArrived,
    submitDiagnosis,
    completeRepair,
    createBackendJob,
    requestPhoneVerification,
    verifyPhoneOtp,
    createBookingPayment,
    proposeTechnicianToJob,
    confirmCooperation,
    update,
  ]);

  return <FundiContext.Provider value={value}>{children}</FundiContext.Provider>;
}

export function useFundi() {
  const context = useContext(FundiContext);
  if (!context) throw new Error('useFundi must be used inside FundiProvider');
  return context;
}

export function useJob(id: string | undefined) {
  const { getJob, isHydrated } = useFundi();
  return { job: id ? getJob(id) : undefined, isHydrated };
}

export function isClosed(status: JobStatus): boolean {
  return status === 'COMPLETED' || status === 'CANCELLED';
}
