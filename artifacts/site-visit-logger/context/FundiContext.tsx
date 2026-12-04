import React, {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Alert } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import type {
  Job,
  JobEvent,
  JobStatus,
  Quote,
  Rating,
  SettlementMethod,
  Technician,
} from '@/constants/jobs';

export type { Job, JobStatus } from '@/constants/jobs';

type NewRequest = Pick<Job, 'service' | 'problem' | 'urgency' | 'locationLabel' | 'photoUri'> & {
  latitude: number;
  longitude: number;
  paymentId: string;
  requestType: 'NORMAL' | 'SOS';
  technicianId?: string;
  availabilityStatus?: 'ONLINE' | 'OFFLINE';
  companyId?: string | null;
  scheduledFor?: string;
};
type BackendJob = {
  id: string;
  reference: string;
  service: string | null;
  description: string;
  location: { address: string; latitude: number; longitude: number };
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  scheduledFor?: string | null;
  status: 'OPEN' | 'ASSIGNED' | 'PAUSED' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  workStatus: 'PENDING' | 'HEADING_TO_LOCATION' | 'ARRIVED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED';
  workStatusReason?: string | null;
  cooperationStatus: 'PENDING' | 'CONFIRMED';
  dispatchStatus: 'PENDING' | 'OFFERED' | 'EXHAUSTED' | 'STOPPED';
  bookingPayment?: {
    amount: number;
    provider?: 'MTN' | 'AIRTEL' | 'CREDIT_CARD' | null;
  } | null;
  quote?: Quote | null;
  quoteStatus?: 'PENDING' | 'APPROVED' | 'DECLINED' | null;
  additionalWork?: Job['additionalWork'] | null;
  additionalWorkStatus?: 'PENDING' | 'APPROVED' | 'DECLINED' | null;
  additionalWorkApproved?: boolean;
  settlementMethod?: string | null;
  repairSettlementAmount?: number | null;
  completionConfirmationDueAt?: string | null;
  completedAt?: string | null;
  cancellationReason?: string | null;
  rating?: Rating | null;
  createdAt: string;
  updatedAt: string;
  currentTechnician?: {
    id: string;
    fullName: string;
    phoneNumber?: string | null;
    email?: string | null;
  } | null;
  customer?: { id: string; fullName: string; phoneNumber?: string | null; email?: string | null } | null;
  activeOffer?: { id: string } | null;
  media?: { downloadPath: string }[];
};
type BackendNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  data: unknown;
  readAt: string | null;
  createdAt: string;
};

type FundiContextValue = {
  jobs: Job[];
  isHydrated: boolean;
  getJob: (id: string) => Job | undefined;
  events: (JobEvent & { jobId: string; service: string })[];
  notifications: BackendNotification[];
  markNotificationRead: (notificationId: string) => Promise<void>;
  getBookingQuote: (
    serviceName: string,
    requestType: 'NORMAL' | 'SOS',
  ) => Promise<{ customerTotal: number; currency: string }>;
  addRequest: (request: NewRequest) => Promise<string>;
  acceptOffer: (id: string) => void;
  approveQuote: (id: string) => void;
  declineQuote: (id: string) => void;
  approveAdditionalWork: (id: string) => void;
  declineAdditionalWork: (id: string) => void;
  startSettlement: (id: string) => void;
  recordSettlement: (id: string, method: SettlementMethod) => void;
  submitRating: (id: string, rating: Rating) => void;
  cancelJob: (id: string) => void;
  takeJob: (id: string, technician: Technician) => void;
  markArrived: (id: string) => void;
  submitDiagnosis: (id: string, quote: Quote) => void;
  completeRepair: (id: string) => void;
  refreshJobs: () => Promise<void>;
};

const FundiContext = createContext<FundiContextValue | undefined>(undefined);

function mapStatus(job: BackendJob): JobStatus {
  if (job.status === 'CANCELLED' || job.status === 'FAILED') return 'CANCELLED';
  if (job.status === 'COMPLETED') return 'COMPLETED';
  if (job.workStatus === 'COMPLETED') {
    return job.settlementMethod ? 'PAYMENT_REPORTED' : 'PAYMENT_PENDING';
  }
  if (job.additionalWorkStatus === 'PENDING') return 'ADDITIONAL_APPROVAL_REQUIRED';
  if (job.quoteStatus === 'PENDING') return 'QUOTE_PENDING';
  if (job.workStatus === 'HEADING_TO_LOCATION') return 'EN_ROUTE';
  if (job.workStatus === 'ARRIVED') {
    return job.quoteStatus === 'DECLINED' ? 'DIAGNOSIS_COMPLETE' : 'ARRIVED';
  }
  if (job.workStatus === 'IN_PROGRESS' || job.workStatus === 'ON_HOLD') {
    return 'REPAIR_IN_PROGRESS';
  }
  if (job.workStatus === 'PENDING' && job.status !== 'OPEN') {
    return job.cooperationStatus === 'CONFIRMED' ? 'VISIT_PAID' : 'OFFERED';
  }
  return job.dispatchStatus === 'EXHAUSTED' ? 'REQUESTED' : 'MATCHING';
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Please try again.';
}

export function FundiProvider({ children }: { children: ReactNode }) {
  const { account, isHydrated: sessionReady, apiRequest } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [activityEvents, setActivityEvents] = useState<
    (JobEvent & { jobId: string; service: string })[]
  >([]);
  const [notifications, setNotifications] = useState<BackendNotification[]>([]);
  const [loadedAccount, setLoadedAccount] = useState<string | null>(null);

  const refreshJobs = useCallback(async () => {
    if (!account) {
      setJobs([]);
      setNotifications([]);
      setLoadedAccount(null);
      return;
    }
    const [jobResponse, notificationResponse] = await Promise.all([
      apiRequest<BackendJob[]>(
        account.role === 'TECHNICIAN'
          ? '/api/v1/jobs/technician/mine'
          : '/api/v1/jobs/mine',
        { method: 'GET' },
      ),
      apiRequest<{ items: BackendNotification[] }>('/api/v1/notifications?limit=50', {
        method: 'GET',
      }),
    ]);
    const mappedJobs = jobResponse.map(mapJob);
    setJobs(mappedJobs);
    setNotifications(notificationResponse.items);
    const jobsById = new Map(mappedJobs.map((job) => [job.id, job]));
    setActivityEvents(
      notificationResponse.items.flatMap((notification) => {
        if (
          typeof notification.data !== 'object' ||
          notification.data === null ||
          !('jobId' in notification.data) ||
          typeof notification.data.jobId !== 'string'
        ) {
          return [];
        }
        const job = jobsById.get(notification.data.jobId);
        if (!job) return [];
        return [
          {
            id: notification.id,
            status: job.status,
            title: notification.title,
            text: notification.body,
            at: notification.createdAt,
            jobId: job.id,
            service: job.service,
          },
        ];
      }),
    );
    setLoadedAccount(account.id);
  }, [account, apiRequest]);

  useEffect(() => {
    if (!sessionReady) return;
    if (!account) {
      setJobs([]);
      setLoadedAccount(null);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        await refreshJobs();
      } catch (error) {
        if (active) Alert.alert('Could not load your jobs', errorMessage(error));
      }
    };
    void load();
    const interval = setInterval(() => {
      void refreshJobs().catch((error: unknown) => {
        console.error('Could not refresh Fundi jobs.', error);
      });
    }, 15_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [account, refreshJobs, sessionReady]);

  const runAction = useCallback(
    async (jobId: string, path: string, options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {}) => {
      try {
        await apiRequest(path, options);
        await refreshJobs();
      } catch (error) {
        Alert.alert('Could not update this job', errorMessage(error));
      }
    },
    [apiRequest, refreshJobs],
  );

  const getBookingQuote = useCallback(
    async (serviceName: string, requestType: 'NORMAL' | 'SOS') => {
      const services = await apiRequest<{ id: string; name: string }[]>(
        `/api/v1/catalog/services/search?name=${encodeURIComponent(serviceName)}`,
        { method: 'GET' },
      );
      const service = services.find(
        (candidate) => candidate.name.trim().toLowerCase() === serviceName.trim().toLowerCase(),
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

  const respond = useCallback(
    (id: string, route: string, approved: boolean) =>
      runAction(id, `/api/v1/jobs/mine/${id}/${route}`, {
        body: { approved },
      }),
    [runAction],
  );

  const value = useMemo<FundiContextValue>(() => {
    const statusPath = (id: string, side: 'customer' | 'technician') =>
      `/api/v1/jobs/${side === 'customer' ? 'mine' : 'technician/mine'}/${id}/status`;

    return {
      jobs,
      isHydrated: sessionReady && (!account || loadedAccount === account.id),
      getJob: (id) => jobs.find((job) => job.id === id),
      events: activityEvents,
      notifications,
      markNotificationRead: async (notificationId) => {
        await apiRequest(`/api/v1/notifications/${notificationId}/read`, {
          method: 'PATCH',
        });
        setNotifications((current) =>
          current.map((notification) =>
            notification.id === notificationId
              ? { ...notification, readAt: new Date().toISOString() }
              : notification,
          ),
        );
      },
      getBookingQuote,
      refreshJobs,
      addRequest,
      acceptOffer: (id) => runAction(id, `/api/v1/jobs/mine/${id}/confirm-cooperation`),
      approveQuote: (id) => respond(id, 'repair-quote/respond', true),
      declineQuote: (id) => respond(id, 'repair-quote/respond', false),
      approveAdditionalWork: (id) => respond(id, 'additional-work/respond', true),
      declineAdditionalWork: (id) => respond(id, 'additional-work/respond', false),
      startSettlement: () => undefined,
      recordSettlement: async (id, method) => {
        const job = jobs.find((candidate) => candidate.id === id);
        if (!job) return;
        const settlementMethods: Record<SettlementMethod, string> = {
          Fundi: 'FUNDI',
          Cash: 'CASH',
          'Mobile Money': 'MOBILE_MONEY',
          Other: 'OTHER',
        };
        try {
          await apiRequest(`/api/v1/jobs/mine/${id}/settlement`, {
            body: {
              method: settlementMethods[method],
              amount: Math.max(
                0,
                Math.round(
                  (job.quote
                    ? job.quote.labour +
                      job.quote.parts.reduce(
                        (sum, part) => sum + part.quantity * part.unitPrice,
                        0,
                      )
                    : 0) +
                    (job.additionalWork && job.additionalWorkApproved
                      ? job.additionalWork.labour +
                        job.additionalWork.parts.reduce(
                          (sum, part) => sum + part.quantity * part.unitPrice,
                          0,
                        )
                      : 0) -
                    job.visitFee,
                ),
              ),
            },
          });
          const current = await apiRequest<BackendJob>(`/api/v1/jobs/mine/${id}`, { method: 'GET' });
          if (current.status !== 'COMPLETED') {
            await apiRequest(statusPath(id, 'customer'), {
              method: 'PATCH',
              body: { status: 'COMPLETED' },
            });
          }
          await refreshJobs();
        } catch (error) {
          Alert.alert('Could not record settlement', errorMessage(error));
        }
      },
      submitRating: async (id, rating) => {
        try {
          const ratingItemsResponse = await apiRequest<{
            items: { id: string; name: string }[];
          }>(
            `/api/v1/jobs/mine/${id}/rating-items`,
            { method: 'GET' },
          );
          const items = ratingItemsResponse?.items;
          if (!Array.isArray(items)) {
            throw new Error('The rating criteria response is invalid.');
          }
          const scores = [
            { names: ['quality'], score: rating.quality },
            { names: ['professional'], score: rating.professionalism },
            { names: ['arrival', 'punctual'], score: rating.arrival },
            { names: ['communication'], score: rating.communication },
            { names: ['value'], score: rating.value },
          ] as const;
          const responses = scores.map(({ names, score }) => {
            const item = items.find((candidate) =>
              names.some((name) =>
                candidate.name.toLowerCase().includes(name),
              ),
            );
            if (!item) {
              throw new Error(
                `The rating category "${names[0]}" is not configured.`,
              );
            }
            return { itemId: item.id, score };
          });
          await apiRequest(`/api/v1/jobs/mine/${id}/rating`, {
            body: { responses, comment: rating.comment },
          });
          await refreshJobs();
        } catch (error) {
          Alert.alert('Could not submit your rating', errorMessage(error));
        }
      },
      cancelJob: (id) =>
        runAction(id, `/api/v1/jobs/mine/${id}/cancel`, {
          body: { reason: 'Cancelled by customer.' },
        }),
      takeJob: (id) => {
        const job = jobs.find((candidate) => candidate.id === id);
        if (!job?.offerId) {
          Alert.alert('Offer unavailable', 'Refresh the technician offers and try again.');
          return;
        }
        void runAction(id, `/api/v1/jobs/technician/offers/${job.offerId}/accept`);
      },
      markArrived: (id) =>
        runAction(id, statusPath(id, 'technician'), {
          method: 'PATCH',
          body: { status: 'ARRIVED' },
        }),
      submitDiagnosis: (id, quote) =>
        runAction(id, `/api/v1/jobs/technician/mine/${id}/repair-quote`, {
          body: quote,
        }),
      completeRepair: (id) =>
        runAction(id, statusPath(id, 'technician'), {
          method: 'PATCH',
          body: { status: 'COMPLETED' },
        }),
    };
  }, [
    account,
    addRequest,
    activityEvents,
    getBookingQuote,
    jobs,
    apiRequest,
    loadedAccount,
    notifications,
    refreshJobs,
    respond,
    runAction,
    sessionReady,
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
