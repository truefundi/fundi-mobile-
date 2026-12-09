/**
 * Translation helpers.
 *
 * Each area of the app keeps its texts in one file under i18n/ (i18n/chat.ts,
 * i18n/job.ts, ...) with all three languages side by side:
 *
 *   export const chat = defineMessages({
 *     en: { send: 'Send', unread: (count: number) => `${count} unread` },
 *     fr: { send: 'Envoyer', unread: (count: number) => `${count} non lus` },
 *     rw: { send: 'Ohereza', unread: (count: number) => `${count} bitarasomwa` },
 *   });
 *
 * English is the reference: French and Kinyarwanda must have exactly the same
 * keys, and the same parameters for texts with values in them, or the app does
 * not typecheck. Screens read them as t.chat.send or t.chat.unread(3).
 */

/** The shape every other language must follow: same keys, strings for strings, same parameters for functions. */
export type MessageShape<T> = {
  [K in keyof T]: T[K] extends string
    ? string
    : T[K] extends (...args: infer A) => string
      ? (...args: A) => string
      : MessageShape<T[K]>;
};

export type Localized<E> = { en: E; fr: MessageShape<E>; rw: MessageShape<E> };

export function defineMessages<const E extends Record<string, unknown>>(messages: Localized<E>): Localized<MessageShape<E>> {
  return messages as Localized<MessageShape<E>>;
}
