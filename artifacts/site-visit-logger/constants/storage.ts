/**
 * Every persistent storage key the app owns, in one place.
 *
 * Job history is scoped to the account's phone number so that signing out and
 * signing back in restores the same records, while a different number on the
 * same device starts clean.
 */

/** The current Fundi profile; bearer tokens live in SecureStore separately. */
export const SESSION_KEY = '@fundi/session';

/** SecureStore key for the Fundi API access and refresh tokens. */
export const API_TOKENS_KEY = 'fundi.api-tokens';

/** The server-verified OTP flow waiting to be completed, if any. */
export const PENDING_KEY = '@fundi/pending-verification';

export const JOBS_KEY_PREFIX = '@fundi/jobs/';

/** Where one account's jobs live. */
export function jobsKey(phone: string): string {
  return `${JOBS_KEY_PREFIX}${phone}`;
}

/** Unscoped job list written by installs from before accounts existed. */
export const LEGACY_JOBS_KEY = '@fundi/jobs';

/** Which side of the marketplace an account is viewing, and its work state. */
export function workKey(phone: string): string {
  return `@fundi/work/${phone}`;
}
