import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { workKey } from '@/constants/storage';
import {
  DEFAULT_SETTINGS,
  TRADES,
  technicianFromAccount,
  type WorkProfile,
  type WorkSettings,
  type WorkStatus,
} from '@/constants/work';
import { isClosed, type Job, type Technician } from '@/constants/jobs';
import { useAuth } from '@/context/AuthContext';
import { useFundi } from '@/context/FundiContext';
import { FundiApiError } from '@/services/fundi-api';
import {
  technicianUploadFile,
  type TechnicianUploadFile,
} from '@/services/technician-document-file';

/** Which side of the marketplace the app is showing. */
export type Mode = 'hiring' | 'working';

type Handled = Record<string, 'accepted' | 'declined'>;

type Stored = {
  mode: Mode;
  isAvailable: boolean;
  handled: Handled;
  status: WorkStatus;
  profile: WorkProfile | null;
  settings: WorkSettings;
};

type BackendOffer = {
  id: string;
  status: string;
  job: {
    id: string;
    reference: string;
    service: string;
    description: string;
    locationAddress: string;
    offeredAmount: number | null;
    priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
    createdAt: string;
    media: { downloadPath: string }[];
  };
};

type BackendTechnicianProfile = {
  id: string;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  availabilityStatus: 'ONLINE' | 'OFFLINE';
  createdAt: string;
  gender: string;
  businessType: string;
  nationalIdNumber: string | null;
  profilePictureUrl: string | null;
  paymentMethod: string | null;
  paymentNumber: string | null;
  user: { fullName: string; phoneNumber: string | null; email: string | null };
  location: {
    address: string;
    publicLocationLabel: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  serviceExperiences: {
    id: string;
    categoryId: string | null;
    category?: { id: string; name: string } | null;
    customName?: string | null;
    yearsOfExperience: number;
    status?: 'PENDING' | 'APPROVED' | 'REJECTED';
    reviewNote?: string | null;
  }[];
};

type BackendTechnicianService = {
  id: string;
  categoryId: string | null;
  category: { id: string; name: string } | null;
  customName: string | null;
  yearsOfExperience: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewNote: string | null;
};

type BackendTechnicianEligibility = {
  technicianRegistered: boolean;
  technicianVerificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
};

type TechnicianApplication = Omit<WorkProfile, 'trade' | 'submittedAt' | 'certificateCount'> & {
  services: { id: string; name: string }[];
  idPhotoFile: TechnicianUploadFile;
  certificateFiles: TechnicianUploadFile[];
  gender: 'FEMALE' | 'MALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY';
  nationalIdNumber: string;
  baseAddress: string;
  baseLatitude: number;
  baseLongitude: number;
  profilePictureFile: TechnicianUploadFile;
  paymentMethod: 'MOMO' | 'BANK_TRANSFER' | 'CASH' | 'OTHER';
  paymentNumber: string;
};

type BackendDocument = {
  id: string;
  type: 'NATIONAL_ID' | 'CERTIFICATE';
  status: 'SUBMITTED' | 'REVIEWING' | 'ACCEPTED' | 'DENIED';
  title: string;
  reviewNote: string | null;
  categoryId: string | null;
  serviceCategories: { id: string }[];
};

type AddServiceInput = {
  categoryId: string;
  yearsOfExperience: number;
  reuseDocumentId?: string;
  certificateUri?: string;
};

async function appendDocumentFile(form: FormData, file: TechnicianUploadFile) {
  const upload = technicianUploadFile(file, file.name);
  if (Platform.OS === 'web') {
    let blob = upload.file;
    if (!blob) {
      const response = await fetch(upload.uri);
      if (!response.ok) throw new Error('Could not read one of the selected documents.');
      blob = await response.blob();
    }
    if (blob.size === 0) throw new Error('The selected document is empty.');
    technicianUploadFile({ ...upload, size: blob.size }, upload.name);
    form.append('file', blob, upload.name);
    return;
  }
  const nativeFile = { uri: upload.uri, name: upload.name, type: upload.mimeType };
  form.append('file', nativeFile as unknown as Blob);
}

async function uploadApplicationDocument(
  apiRequest: ReturnType<typeof useAuth>['apiRequest'],
  file: TechnicianUploadFile,
  fields: {
    type: 'NATIONAL_ID' | 'CERTIFICATE';
    title: string;
    certificateType?: 'TVET_CERTIFICATE';
    categoryId?: string;
    documentId?: string;
  },
) {
  const form = new FormData();
  await appendDocumentFile(form, file);
  if (!fields.documentId) form.append('type', fields.type);
  form.append('title', fields.title);
  if (fields.certificateType) form.append('certificateType', fields.certificateType);
  if (fields.categoryId) form.append('categoryId', fields.categoryId);
  await apiRequest(
    `/api/v1/technicians/profile/documents${fields.documentId ? `/${fields.documentId}` : ''}`,
    {
    method: fields.documentId ? 'PATCH' : 'POST',
    body: form,
    },
  );
}

async function uploadTechnicianProfilePicture(
  apiRequest: ReturnType<typeof useAuth>['apiRequest'],
  file: TechnicianUploadFile,
): Promise<BackendTechnicianProfile> {
  const form = new FormData();
  const upload = technicianUploadFile(file, file.name);
  if (!upload.mimeType.startsWith('image/')) {
    throw new Error('A profile picture must be an image.');
  }
  await appendDocumentFile(form, upload);
  return apiRequest<BackendTechnicianProfile>('/api/v1/technicians/profile/picture', {
    method: 'PUT',
    body: form,
  });
}

const EMPTY: Stored = {
  mode: 'hiring',
  isAvailable: true,
  handled: {},
  status: 'none',
  profile: null,
  settings: DEFAULT_SETTINGS,
};

function parseStored(raw: string | null): Stored {
  if (!raw) return EMPTY;
  try {
    const parsed = JSON.parse(raw) as Partial<Stored>;
    return { ...EMPTY, ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } };
  } catch {
    return EMPTY;
  }
}

type WorkContextValue = {
  mode: Mode;
  setMode: (mode: Mode) => void;
  isAvailable: boolean;
  setAvailable: (available: boolean) => void;
  /** Whether this account may take work, and the papers it claimed. */
  status: WorkStatus;
  profile: WorkProfile | null;
  technicianProfile: BackendTechnicianProfile | null;
  apply: (application: TechnicianApplication) => Promise<void>;
  updateTechnicianProfile: (input: {
    gender: string;
    baseAddress: string;
    baseLatitude: number | null;
    baseLongitude: number | null;
    publicLocationLabel: string;
    paymentMethod: 'MOMO' | 'BANK_TRANSFER' | 'CASH' | 'OTHER';
    paymentNumber: string;
  }) => Promise<void>;
  uploadProfilePicture: (file: TechnicianUploadFile) => Promise<void>;
  uploadNationalIdDocument: (file: TechnicianUploadFile) => Promise<void>;
  replaceDeniedDocument: (documentId: string, file: TechnicianUploadFile) => Promise<void>;
  services: BackendTechnicianService[];
  documents: BackendDocument[];
  addService: (service: AddServiceInput) => Promise<void>;
  settings: WorkSettings;
  updateSettings: (patch: Partial<WorkSettings>) => void;
  /** Jobs looking for a technician that this worker has not answered yet. */
  offers: Job[];
  /** Jobs they took and are still working. */
  mine: Job[];
  /** Jobs they took that have closed. */
  done: Job[];
  accept: (id: string) => void;
  decline: (id: string) => void;
  /** This worker as the customer's screens render them. */
  me: Technician;
};

const WorkContext = createContext<WorkContextValue | null>(null);

/** Work state is per account, so a different number on the device starts clean. */
export function WorkProvider({ children }: { children: ReactNode }) {
  const { account, apiRequest, switchRole } = useAuth();
  const { jobs, takeJob, refreshJobs } = useFundi();
  const [state, setState] = useState<Stored>(EMPTY);
  const [technicianProfile, setTechnicianProfile] = useState<BackendTechnicianProfile | null>(null);
  const [apiOffers, setApiOffers] = useState<Job[]>([]);
  const [services, setServices] = useState<BackendTechnicianService[]>([]);
  const [documents, setDocuments] = useState<BackendDocument[]>([]);
  const [hasApplication, setHasApplication] = useState(false);
  const isTechnician = account?.role === 'TECHNICIAN';
  const storageKey = account ? workKey(account.phone ?? account.id) : null;

  useEffect(() => {
    if (!storageKey) {
      setState(EMPTY);
      return;
    }
    let mounted = true;
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        if (mounted) {
          setState({
            ...parseStored(raw),
            status: 'none',
            profile: null,
            isAvailable: false,
          });
        }
      })
      .catch(() => {
        if (mounted) setState(EMPTY);
      });
    return () => {
      mounted = false;
    };
  }, [storageKey]);

  const refreshTechnicianData = useCallback(async () => {
    if (!account) {
      setApiOffers([]);
      setServices([]);
      setDocuments([]);
      setTechnicianProfile(null);
      return false;
    }
    if (!isTechnician) {
      const eligibility = await apiRequest<BackendTechnicianEligibility>(
        '/api/v1/users/me/technician-eligibility',
        { method: 'GET' },
      );
      setHasApplication(eligibility.technicianRegistered);
      if (!eligibility.technicianRegistered) {
        setApiOffers([]);
        setServices([]);
        setDocuments([]);
        setTechnicianProfile(null);
        setState((current) => ({ ...current, status: 'none' }));
        return false;
      }
    }
    setHasApplication(true);

    const profile = await apiRequest<BackendTechnicianProfile>(
      '/api/v1/technicians/profile',
      { method: 'GET' },
    );
    setTechnicianProfile(profile);
    const [offers, documents, services] = await Promise.all([
      isTechnician
        ? apiRequest<BackendOffer[]>('/api/v1/jobs/technician/offers', {
            method: 'GET',
          })
        : Promise.resolve([] as BackendOffer[]),
      apiRequest<BackendDocument[]>('/api/v1/technicians/profile/documents', {
        method: 'GET',
      }),
      apiRequest<BackendTechnicianService[]>('/api/v1/technicians/profile/services', {
        method: 'GET',
      }),
    ]);
    setServices(services);
    setDocuments(documents);
    setState((current) => {
      const serviceNames = profile.serviceExperiences
        .map((experience) => experience.category?.name ?? experience.customName)
        .filter((trade): trade is string => Boolean(trade))
      const trades = serviceNames.filter((trade): trade is (typeof TRADES)[number] =>
        TRADES.some((knownTrade) => knownTrade === trade),
      );
      const selectedTrade = TRADES.find((knownTrade) => serviceNames.includes(knownTrade));
      const firstExperience = profile.serviceExperiences[0];
      return {
        ...current,
        status:
          profile.verificationStatus === 'APPROVED'
            ? 'verified'
            : profile.verificationStatus === 'PENDING'
              ? 'pending'
              : 'none',
        isAvailable: profile.availabilityStatus === 'ONLINE',
        settings: { ...current.settings, trades },
        profile:
          current.profile ??
          (firstExperience
            ? {
                trade: selectedTrade ?? 'General Maintenance',
                yearsExperience: firstExperience.yearsOfExperience,
                certificateCount: documents.filter(
                  (document) =>
                    document.type === 'CERTIFICATE' && document.status !== 'DENIED',
                ).length,
                submittedAt: profile.createdAt,
              }
            : null),
      };
    });
    setApiOffers(
      offers
        .filter((offer) => offer.status === 'OFFERED')
        .map((offer) => {
          const priorityToUrgency: Record<BackendOffer['job']['priority'], Job['urgency']> = {
            LOW: 'Schedule',
            NORMAL: 'Schedule',
            HIGH: 'Today',
            URGENT: 'Emergency',
          };
          return {
            id: offer.job.id,
            reference: offer.job.reference,
            service: offer.job.service,
            problem: offer.job.description,
            urgency: priorityToUrgency[offer.job.priority],
            locationLabel: offer.job.locationAddress,
            photoUri: offer.job.media[0]?.downloadPath,
            status: 'OFFERED',
            statusSince: offer.job.createdAt,
            createdAt: offer.job.createdAt,
            visitFee: 0,
            offerId: offer.id,
            events: [],
          };
        }),
    );
    return true;
  }, [account, apiRequest, isTechnician]);

  useEffect(() => {
    if (!account) {
      setApiOffers([]);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const hasProfile = await refreshTechnicianData();
        if (active && hasProfile) await refreshJobs();
      } catch (error) {
        if (active) {
          Alert.alert(
            'Could not load technician work',
            error instanceof Error ? error.message : 'Please try again.',
          );
        }
      }
    };
    void load();
    const interval =
      isTechnician || hasApplication
        ? setInterval(() => {
            void refreshTechnicianData().catch((error: unknown) => {
              console.error('Could not refresh technician offers.', error);
            });
          }, 15_000)
        : undefined;
    return () => {
      active = false;
      if (interval) clearInterval(interval);
    };
  }, [account, hasApplication, isTechnician, refreshJobs, refreshTechnicianData]);

  const update = useCallback(
    (next: (current: Stored) => Stored) => {
      setState((current) => {
        const value = next(current);
        if (storageKey) AsyncStorage.setItem(storageKey, JSON.stringify(value)).catch(() => undefined);
        return value;
      });
    },
    [storageKey],
  );

  const value = useMemo<WorkContextValue>(() => {
    // Jobs on this device are the real feed: anything still looking for someone
    // and not already turned down is an offer this worker can answer.
    const taken = jobs.filter((job) => job.takenByTechnician);
    const offers = isTechnician
      ? apiOffers
      : jobs.filter(
          (job) =>
            !job.takenByTechnician &&
            (job.status === 'MATCHING' || job.status === 'OFFERED') &&
            !state.handled[job.id],
        );
    const mine = taken.filter((job) => !isClosed(job.status));
    const done = taken.filter((job) => isClosed(job.status));
    const me = technicianFromAccount(
      account?.name ?? '',
      account?.phone ?? '',
      state.profile,
      state.settings.radiusKm,
      done.length,
    );

    return {
      mode: isTechnician ? 'working' : state.mode,
      setMode: (mode) => {
        if (mode === 'working' && !isTechnician) {
          void apiRequest<BackendTechnicianEligibility>(
            '/api/v1/users/me/technician-eligibility',
            { method: 'GET' },
          )
            .then(async (eligibility) => {
              setHasApplication(eligibility.technicianRegistered);
              const status =
                eligibility.technicianVerificationStatus === 'APPROVED'
                  ? 'verified'
                  : eligibility.technicianVerificationStatus === 'PENDING'
                    ? 'pending'
                    : 'none';
              if (status === 'verified') {
                await switchRole('TECHNICIAN');
              }
              update((current) => ({
                ...current,
                mode: 'working',
                status,
                ...(status === 'none' ? { profile: null } : {}),
              }));
            })
            .catch((error: unknown) =>
              Alert.alert(
                'Could not check technician application',
                error instanceof Error ? error.message : 'Please try again.',
              ),
            );
          return;
        }
        if (mode === 'hiring' && isTechnician) {
          void switchRole('CUSTOMER')
            .then(() => update((current) => ({ ...current, mode: 'hiring' })))
            .catch((error: unknown) =>
              Alert.alert(
                'Could not switch to customer mode',
                error instanceof Error ? error.message : 'Please try again.',
              ),
            );
          return;
        }
        update((current) => ({ ...current, mode }));
      },
      isAvailable: state.isAvailable,
      setAvailable: (isAvailable) => {
        if (!isTechnician) {
          update((current) => ({ ...current, isAvailable }));
          return;
        }
        void apiRequest('/api/v1/technicians/availability', {
          method: 'PATCH',
          body: { availabilityStatus: isAvailable ? 'ONLINE' : 'OFFLINE' },
        })
          .then(() => refreshTechnicianData())
          .catch((error: unknown) =>
            Alert.alert(
              'Could not update availability',
              error instanceof Error ? error.message : 'Please try again.',
            ),
          );
      },
      status: state.status,
      profile: state.profile,
      technicianProfile,
      apply: async (application) => {
        if (!account) throw new Error('Sign in before applying to become a technician.');
        if (!application.profilePictureFile) {
          throw new Error('Add a profile picture before submitting your application.');
        }
        if (application.services.length === 0 || application.services.length > 10) {
          throw new Error('Choose between 1 and 10 services for your application.');
        }
        const serviceCategoryIds = application.services.map((service) => service.id);
        const profile: WorkProfile = {
          trade: application.services[0]?.name ?? 'Technician',
          yearsExperience: application.yearsExperience,
          certificateCount: application.certificateFiles.length,
          submittedAt: new Date().toISOString(),
        };
        const profilePayload = {
          gender: application.gender,
          nationalIdNumber: application.nationalIdNumber,
          baseAddress: application.baseAddress.trim(),
          baseLatitude: application.baseLatitude,
          baseLongitude: application.baseLongitude,
          publicLocationLabel: application.baseAddress.trim(),
          paymentMethod: application.paymentMethod,
          paymentNumber: application.paymentNumber,
          availabilityStatus: 'OFFLINE',
          serviceExperiences: application.services.map((service) => ({
              categoryId: service.id,
              yearsOfExperience: application.yearsExperience,
            })),
        };
        let currentProfile: BackendTechnicianProfile | null = null;
        try {
          currentProfile = await apiRequest<BackendTechnicianProfile>(
            '/api/v1/technicians/profile',
            { method: 'GET' },
          );
        } catch (error) {
          if (!(error instanceof FundiApiError) || error.status !== 404) throw error;
        }
        if (currentProfile?.verificationStatus === 'REJECTED' || !currentProfile) {
          await apiRequest('/api/v1/technicians/apply', {
            body: profilePayload,
          });
        } else {
          await apiRequest('/api/v1/technicians/profile', {
            method: 'PUT',
            body: profilePayload,
          });
        }
        setTechnicianProfile(
          await uploadTechnicianProfilePicture(apiRequest, application.profilePictureFile),
        );

        const documents = await apiRequest<BackendDocument[]>(
          '/api/v1/technicians/profile/documents',
          { method: 'GET' },
        );
        const nationalIdDocument = documents.find((document) => document.type === 'NATIONAL_ID');
        if (!nationalIdDocument || nationalIdDocument.status === 'DENIED') {
          await uploadApplicationDocument(apiRequest, application.idPhotoFile, {
            type: 'NATIONAL_ID',
            title: 'National ID',
            ...(nationalIdDocument ? { documentId: nationalIdDocument.id } : {}),
          });
        }
        const coversService = (document: BackendDocument, categoryId: string) =>
          document.categoryId === categoryId ||
          document.serviceCategories.some((category) => category.id === categoryId);
        const usableCertificates = documents.filter(
          (document) => document.type === 'CERTIFICATE' && document.status !== 'DENIED',
        );
        let certificateDocument = usableCertificates.find((document) =>
          serviceCategoryIds.some((categoryId) => coversService(document, categoryId)),
        );
        if (!certificateDocument) {
          if (!application.certificateFiles.length) {
            throw new Error('Add a certificate for your selected services.');
          }
          const certificateFile = application.certificateFiles[0];
          if (!certificateFile) throw new Error('Add a certificate for your selected services.');
          const deniedCertificate = documents.find(
            (document) => document.type === 'CERTIFICATE' && document.status === 'DENIED',
          );
          const firstServiceId = serviceCategoryIds[0];
          if (!firstServiceId) throw new Error('Choose at least one service.');
          await uploadApplicationDocument(apiRequest, certificateFile, {
            type: 'CERTIFICATE',
            title: 'Trade certificate',
            certificateType: 'TVET_CERTIFICATE',
            categoryId: firstServiceId,
            ...(deniedCertificate ? { documentId: deniedCertificate.id } : {}),
          });
          const refreshedDocuments = await apiRequest<BackendDocument[]>(
            '/api/v1/technicians/profile/documents',
            { method: 'GET' },
          );
          certificateDocument = refreshedDocuments.find(
            (document) =>
              document.type === 'CERTIFICATE' &&
              document.status !== 'DENIED' &&
              coversService(document, firstServiceId),
          );
          if (!certificateDocument) {
            throw new Error('The certificate was uploaded but could not be linked to your application.');
          }
        }
        for (const categoryId of serviceCategoryIds) {
          if (!coversService(certificateDocument, categoryId)) {
            await apiRequest(
              `/api/v1/technicians/profile/documents/${certificateDocument.id}/services`,
              { body: { categoryId } },
            );
          }
        }
        setHasApplication(true);
        update((current) => ({
          ...current,
          status: 'pending',
          profile,
          settings: {
            ...current.settings,
            trades: application.services.flatMap(({ name }) =>
              TRADES.filter((trade) => trade === name),
            ),
          },
        }));
      },
      updateTechnicianProfile: async (input) => {
        const updated = await apiRequest<BackendTechnicianProfile>(
          '/api/v1/technicians/profile',
          {
            method: 'PUT',
            body: {
              gender: input.gender,
              baseAddress: input.baseAddress.trim(),
              baseLatitude: input.baseLatitude,
              baseLongitude: input.baseLongitude,
              publicLocationLabel: input.publicLocationLabel.trim(),
              paymentMethod: input.paymentMethod,
              paymentNumber: input.paymentNumber,
            },
          },
        );
        setTechnicianProfile(updated);
      },
      uploadProfilePicture: async (file) => {
        setTechnicianProfile(await uploadTechnicianProfilePicture(apiRequest, file));
      },
      uploadNationalIdDocument: async (file) => {
        const currentDocuments = await apiRequest<BackendDocument[]>(
          '/api/v1/technicians/profile/documents',
          { method: 'GET' },
        );
        if (currentDocuments.some((document) => document.type === 'NATIONAL_ID')) {
          throw new Error('A National ID document is already on file. Use its replacement action if it was rejected.');
        }
        await uploadApplicationDocument(apiRequest, file, {
          type: 'NATIONAL_ID',
          title: 'National ID',
        });
        await refreshTechnicianData();
      },
      replaceDeniedDocument: async (documentId, file) => {
        const document = documents.find((item) => item.id === documentId);
        if (!document || document.status !== 'DENIED') {
          throw new Error('Only a rejected document can be replaced.');
        }
        const form = new FormData();
        await appendDocumentFile(form, file);
        form.append('title', document.title);
        await apiRequest(`/api/v1/technicians/profile/documents/${documentId}`, {
          method: 'PATCH',
          body: form,
        });
        await refreshTechnicianData();
      },
      services,
      documents,
      addService: async (service) => {
        if (!account || !isTechnician) {
          throw new Error('Sign in as an approved technician to add a service.');
        }
        if (service.reuseDocumentId) {
          await apiRequest(
            `/api/v1/technicians/profile/documents/${service.reuseDocumentId}/services`,
            { body: { categoryId: service.categoryId } },
          );
        } else if (service.certificateUri) {
          await uploadApplicationDocument(apiRequest, {
            uri: service.certificateUri,
            name: 'trade-certificate.jpg',
            mimeType: 'image/jpeg',
          }, {
            type: 'CERTIFICATE',
            title: 'Trade certificate',
            certificateType: 'TVET_CERTIFICATE',
            categoryId: service.categoryId,
          });
        } else {
          throw new Error('Choose an existing certificate or upload one for this service.');
        }
        await apiRequest('/api/v1/technicians/profile/services', {
          body: {
            categoryId: service.categoryId,
            yearsOfExperience: service.yearsOfExperience,
          },
        });
        await refreshTechnicianData();
      },
      settings: state.settings,
      updateSettings: (patch) => update((current) => ({ ...current, settings: { ...current.settings, ...patch } })),
      offers,
      mine,
      done,
      accept: (id) => {
        if (!isTechnician) {
          takeJob(id, me);
          return;
        }
        const offer = apiOffers.find((candidate) => candidate.id === id);
        if (!offer?.offerId) {
          Alert.alert('Offer unavailable', 'Refresh the technician offers and try again.');
          return;
        }
        void apiRequest(`/api/v1/jobs/technician/offers/${offer.offerId}/accept`, { method: 'POST' })
          .then(async () => {
            await Promise.all([refreshJobs(), refreshTechnicianData()]);
          })
          .catch((error: unknown) =>
            Alert.alert(
              'Could not accept this job',
              error instanceof Error ? error.message : 'Please try again.',
            ),
          );
      },
      // Declining only hides it from this worker; the job keeps looking.
      decline: (id) => {
        if (!isTechnician) {
          update((current) => ({ ...current, handled: { ...current.handled, [id]: 'declined' } }));
          return;
        }
        const offer = apiOffers.find((candidate) => candidate.id === id);
        if (!offer?.offerId) return;
        void apiRequest(`/api/v1/jobs/technician/offers/${offer.offerId}/reject`, {
          method: 'POST',
          body: { reason: 'Not available.' },
        })
          .then(() => refreshTechnicianData())
          .catch((error: unknown) =>
            Alert.alert(
              'Could not decline this job',
              error instanceof Error ? error.message : 'Please try again.',
            ),
          );
      },
      me,
    };
  }, [
    account,
    apiOffers,
    apiRequest,
    services,
    documents,
    isTechnician,
    jobs,
    refreshJobs,
    refreshTechnicianData,
    state,
    technicianProfile,
    switchRole,
    takeJob,
    update,
  ]);

  return <WorkContext.Provider value={value}>{children}</WorkContext.Provider>;
}

export function useWork() {
  const context = useContext(WorkContext);
  if (!context) throw new Error('useWork must be used inside WorkProvider');
  return context;
}
