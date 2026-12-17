import { apiRequest } from '@/lib/api';
import type { MarketplaceTechnician } from '@/constants/technicians';

export interface BackendTechnicianCategory {
  categoryId?: string | null;
  category?: {
    id: string;
    name: string;
    slug: string;
  } | null;
  customName?: string | null;
  yearsOfExperience: number;
}

export interface BackendPublicTechnician {
  id: string;
  user: {
    id: string;
    fullName: string;
    role?: string;
    phoneNumber?: string | null;
  };
  gender?: string | null;
  yearsOfExperience: number;
  serviceExperiences: BackendTechnicianCategory[];
  verificationStatus: string;
  availabilityStatus: 'ONLINE' | 'OFFLINE';
  location?: {
    address?: string | null;
    publicLocationLabel?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  profilePictureUrl?: string | null;
  /** Ratings and finished jobs, counted by the API. */
  stats?: { averageRating: number | null; ratingCount: number; jobsCompleted: number };
  createdAt: string;
}

export interface PaginatedPublicTechnicians {
  data: BackendPublicTechnician[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export function mapBackendTechnicianToMarketplace(tech: BackendPublicTechnician): MarketplaceTechnician {
  const serviceList = tech.serviceExperiences.map(
    (exp) => exp.category?.name || exp.customName || 'General Maintenance',
  );
  const primaryService = serviceList[0] || 'General Maintenance';

  return {
    id: tech.id,
    name: tech.user.fullName,
    service: primaryService,
    services: serviceList.length > 0 ? serviceList : [primaryService],
    rating: tech.stats?.averageRating ?? null,
    reviewsCount: tech.stats?.ratingCount ?? 0,
    jobsCompleted: tech.stats?.jobsCompleted ?? 0,
    etaMinutes: 15,
    yearsExperience: tech.yearsOfExperience || 1,
    ...(tech.location?.latitude != null &&
      tech.location.longitude != null && {
        location: {
          latitude: tech.location.latitude,
          longitude: tech.location.longitude,
        },
      }),
    publicLocationLabel:
      tech.location?.publicLocationLabel ?? tech.location?.address ?? undefined,
    isAvailable: tech.availabilityStatus === 'ONLINE',
    phoneNumber: tech.user.phoneNumber || '',
    avatarUrl: tech.profilePictureUrl || undefined,
  };
}

export async function fetchPublicTechnicians(query?: {
  categoryId?: string;
  search?: string;
  limit?: number;
  page?: number;
}): Promise<MarketplaceTechnician[]> {
  const params = new URLSearchParams();
  if (query?.categoryId) params.append('categoryId', query.categoryId);
  if (query?.search) params.append('search', query.search);
  if (query?.limit) params.append('limit', String(query.limit));
  if (query?.page) params.append('page', String(query.page));

  const url = `/api/v1/public/technicians${params.toString() ? `?${params.toString()}` : ''}`;
  try {
    const res = await apiRequest<PaginatedPublicTechnicians | BackendPublicTechnician[]>(url);
    const list = Array.isArray(res) ? res : res.data ?? [];
    return list.map(mapBackendTechnicianToMarketplace);
  } catch {
    return [];
  }
}

/** The most technicians the API returns in one page. */
const MAX_PAGE_LIMIT = 100;

/** Every public technician: the API pages the list (20 by default), so one call misses the rest. */
export async function fetchAllPublicTechnicians(): Promise<MarketplaceTechnician[]> {
  const getPage = (page: number) =>
    apiRequest<PaginatedPublicTechnicians>(`/api/v1/public/technicians?limit=${MAX_PAGE_LIMIT}&page=${page}`);
  const first = await getPage(1);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.pagination.totalPages - 1) }, (_, index) => getPage(index + 2)),
  );
  // Someone going online between two calls can shift a row onto the next page.
  const byId = new Map([first, ...rest].flatMap((page) => page.data).map((tech) => [tech.id, tech]));
  return [...byId.values()].map(mapBackendTechnicianToMarketplace);
}

export async function fetchPublicTechnicianById(id: string): Promise<MarketplaceTechnician | null> {
  // 1. Try public endpoint first
  try {
    const res = await apiRequest<BackendPublicTechnician>(`/api/v1/public/technicians/${id}`);
    if (res && res.id) {
      return mapBackendTechnicianToMarketplace(res);
    }
  } catch {}

  // 2. Try authenticated approved endpoint (allows approved tech even if offline)
  try {
    const resAuth = await apiRequest<BackendPublicTechnician>(`/api/v1/technicians/approved/${id}`, {
      authenticated: true,
    });
    if (resAuth && resAuth.id) {
      return mapBackendTechnicianToMarketplace(resAuth);
    }
  } catch {}

  // 3. Fallback: Search in available list
  try {
    const list = await fetchPublicTechnicians();
    const found = list.find((t) => t.id === id);
    if (found) return found;
  } catch {}

  return null;
}

export async function fetchAvailableTechnicians(query?: {
  categoryId?: string;
  search?: string;
}): Promise<MarketplaceTechnician[]> {
  const params = new URLSearchParams();
  if (query?.categoryId) params.append('categoryId', query.categoryId);
  if (query?.search) params.append('search', query.search);

  const url = `/api/v1/technicians${params.toString() ? `?${params.toString()}` : ''}`;
  try {
    const res = await apiRequest<PaginatedPublicTechnicians | BackendPublicTechnician[]>(url, {
      authenticated: true,
    });
    const list = Array.isArray(res) ? res : res.data ?? [];
    return list.map(mapBackendTechnicianToMarketplace);
  } catch {
    return [];
  }
}

/** One customer review from GET /api/v1/public/technicians/:id/reviews. */
export interface TechnicianReview {
  id: string;
  /** First name and initial, e.g. "Alice U." */
  reviewerName: string;
  score: number | null;
  comment: string | null;
  service: string | null;
  submittedAt: string;
}

export interface TechnicianReviews {
  summary: { ratingCount: number; averageScore: number | null };
  data: TechnicianReview[];
}

/** A technician's newest customer reviews (real ratings only). */
export async function fetchTechnicianReviews(id: string, limit = 5): Promise<TechnicianReviews> {
  return apiRequest<TechnicianReviews>(`/api/v1/public/technicians/${id}/reviews?limit=${limit}`);
}
