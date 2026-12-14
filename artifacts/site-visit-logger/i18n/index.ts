import type { AppLanguage } from '@/context/LanguageContext';
import type { Localized } from '@/i18n/define';
import { booking } from '@/i18n/booking';
import { chat } from '@/i18n/chat';
import { common } from '@/i18n/common';
import { home } from '@/i18n/home';
import { job } from '@/i18n/job';
import { work } from '@/i18n/work';

/**
 * Every translated area of the app. To add one, create i18n/<area>.ts with
 * defineMessages and list it here; it is then available as t.<area>.
 */
const AREAS = { booking, chat, common, home, job, work } satisfies Record<string, Localized<object>>;

type Areas = typeof AREAS;
export type AreaMessages = { [K in keyof Areas]: Areas[K]['en'] };

export function messagesFor(language: AppLanguage): AreaMessages {
  const result = {} as Record<string, unknown>;
  for (const [name, area] of Object.entries(AREAS) as Array<[string, Localized<object>]>) {
    result[name] = area[language];
  }
  return result as AreaMessages;
}

// ── Outside React ───────────────────────────────────────────────────────────
// Code that is not a component (API helpers, contexts building error messages)
// reads the current language here. LanguageProvider keeps it up to date.
let currentLanguage: AppLanguage = 'en';

export function setCurrentLanguage(language: AppLanguage) {
  currentLanguage = language;
}

export function getCurrentLanguage(): AppLanguage {
  return currentLanguage;
}

/** The current language's texts, for code outside components. Call it when the text is needed, not at module load. */
export function tr(): AreaMessages {
  return messagesFor(currentLanguage);
}

/** BCP 47 tag for dates and numbers in the current language. */
export function localeTag(language: AppLanguage = currentLanguage): string {
  return language === 'fr' ? 'fr-RW' : language === 'rw' ? 'rw-RW' : 'en-RW';
}
