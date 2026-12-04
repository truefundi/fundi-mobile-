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
