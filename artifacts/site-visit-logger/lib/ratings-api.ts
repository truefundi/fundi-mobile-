import { apiRequest } from '@/lib/api';

/** One thing the customer scores, configured by admins (e.g. "Punctuality"). */
export type RatingItem = { id: string; name: string; description?: string | null };

export type JobRating = {
  id: string;
  jobId: string;
  comment: string | null;
  averageScore: number | null;
  submittedAt: string;
  updatedAt: string;
  responses: { itemId: string; item: string; score: number }[];
};

export type JobRatingState = {
  items: RatingItem[];
  /** The customer's rating for this job, once given. */
  rating: JobRating | null;
};

export type TechnicianRatingSummary = {
  ratingCount: number;
  responseCount: number;
  averageScore: number | null;
};

export type RatingInput = { responses: { itemId: string; score: number }[]; comment?: string | null };

const base = (jobId: string) => `/api/v1/jobs/mine/${jobId}`;

/** What to rate on a completed job and the customer's rating so far. */
export async function fetchJobRating(jobId: string): Promise<JobRatingState> {
  const data = await apiRequest<{ items: RatingItem[]; rating: JobRating | null }>(`${base(jobId)}/rating-items`, {
    authenticated: true,
  });
  return { items: data.items, rating: data.rating };
}

export function submitJobRating(jobId: string, input: RatingInput): Promise<JobRating> {
  return apiRequest<JobRating>(`${base(jobId)}/rating`, { method: 'POST', authenticated: true, body: input });
}

export async function fetchMyTechnicianRatingSummary(): Promise<TechnicianRatingSummary> {
  const result = await apiRequest<{ summary: TechnicianRatingSummary }>(
    '/api/v1/technicians/profile/ratings',
    { authenticated: true },
  );
  return result.summary;
}

/** One rating a technician received. The API leaves the client's identity out. */
export type MyTechnicianRating = {
  id: string;
  jobId: string | null;
  submittedAt: string;
  comment: string | null;
  averageScore: number | null;
  job: { id: string; completedAt: string | null; serviceCategory: { id: string; name: string } | null } | null;
  responses: { itemId: string; item: string; score: number }[];
};

export type MyTechnicianRatings = {
  summary: {
    ratingCount: number;
    averageScore: number | null;
    /** The average per thing scored, e.g. "Punctuality". */
    items: { name: string; averageScore: number | null; responseCount: number }[];
  };
  data: MyTechnicianRating[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

/** The signed-in technician's own ratings and comments, newest first. */
export function fetchMyTechnicianRatings(page = 1, limit = 20): Promise<MyTechnicianRatings> {
  return apiRequest<MyTechnicianRatings>(`/api/v1/technicians/profile/ratings?page=${page}&limit=${limit}`, {
    authenticated: true,
  });
}
