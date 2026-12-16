/**
 * Every persistent storage key the app owns, in one place.
 *
 * Job history is scoped to the account identity. Phone-based accounts use
 * their number; Google accounts without a phone use their account ID.
 */

/** The current Fundi profile; bearer tokens live in SecureStore separately. */
export const SESSION_KEY = '@fundi/session';

/** SecureStore key for the Fundi API access and refresh tokens. */
export const API_TOKENS_KEY = 'fundi.api-tokens';

/** The server-verified OTP flow waiting to be completed, if any. */
export const PENDING_KEY = '@fundi/pending-verification';

export const JOBS_KEY_PREFIX = '@fundi/jobs/';

/** Theme preference storage key ('light' | 'dark' | 'system'). */
export const THEME_KEY = '@fundi/theme';

/** Dispute records submitted by clients and technicians. */
export const DISPUTES_KEY = '@fundi/disputes';

/** Where one account's jobs live. */
export function jobsKey(accountKey: string): string {
  return `${JOBS_KEY_PREFIX}${accountKey}`;
}

/** Unscoped job list written by installs from before accounts existed. */
export const LEGACY_JOBS_KEY = '@fundi/jobs';

/** Which side of the marketplace an account is viewing, and its work state. */
export function workKey(accountKey: string): string {
  return `@fundi/work/${accountKey}`;
}

/**
 * What the customer changed about themselves on this device — picture, name,
 * area, saved places and preferences — until the backend's `PATCH /me` and
 * upload endpoints exist. Keyed by phone or, for phone-less accounts, account ID.
 */
export function profileKey(accountKey: string): string {
  return `@fundi/profile/${accountKey}`;
}

/** An unsent technician application. Keyed by account ID, as the form itself can change the phone. */
export function applicationDraftKey(accountId: string): string {
  return `@fundi/application-draft/${accountId}`;
}

/** A technician's own job list on this device. */
export function techJobsKey(phone: string): string {
  return `@fundi/technician-jobs/${phone}`;
}

/** Every account-scoped key; moved together when an account adopts a phone number. */
export function phoneScopedKeys(accountKey: string): string[] {
  return [jobsKey(accountKey), workKey(accountKey), profileKey(accountKey), techJobsKey(accountKey)];
}
