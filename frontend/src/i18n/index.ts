import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import en from '@/locales/en/common.json'

// -----------------------------------------------------------------------------
// i18next configuration (Phase 1 — infrastructure only).
//
// Default and fallback language is English. Only English resources exist right
// now; Phase 2 adds the other languages by dropping a `common.json` with the
// SAME keys under src/locales/<code>/ and registering it in `resources` below.
// Nothing else needs to change.
//
// Language is detected (localStorage → browser) and persisted to localStorage,
// so a user's choice survives reloads. Because only English is available, the
// UI always renders English until Phase 2 ships the translations.
// -----------------------------------------------------------------------------

/** Languages the app is being prepared for. Only `en` has resources in Phase 1;
 *  the rest are declared so the switcher and config are ready for Phase 2. */
export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', nativeName: 'English' },
  // Phase 2 — add resources under src/locales/<code>/common.json, then uncomment:
  // { code: 'pl', label: 'Polish', nativeName: 'Polski' },
  // { code: 'de', label: 'German', nativeName: 'Deutsch' },
  // { code: 'fr', label: 'French', nativeName: 'Français' },
  // { code: 'es', label: 'Spanish', nativeName: 'Español' },
  // { code: 'ru', label: 'Russian', nativeName: 'Русский' },
] as const

export const DEFAULT_LNG = 'en'
export const FALLBACK_LNG = 'en'
/** localStorage key the detector reads/writes the chosen language to. */
export const LANGUAGE_STORAGE_KEY = 'clinicalmatch.lang'

// One namespace ('common') holds every UI string in Phase 1.
const resources = {
  en: { common: en },
  // Phase 2: pl: { common: pl }, de: { common: de }, ...
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: FALLBACK_LNG,
    // All six languages the app is being prepared for. Codes without resources
    // safely fall back to English until Phase 2 adds them.
    supportedLngs: ['en', 'pl', 'de', 'fr', 'es', 'ru'],
    load: 'languageOnly',
    defaultNS: 'common',
    ns: ['common'],
    interpolation: {
      // React already escapes output — double-escaping would corrupt strings.
      escapeValue: false,
    },
    detection: {
      // Prefer an explicit stored choice; then the browser language.
      order: ['localStorage', 'navigator', 'htmlTag'],
      caches: ['localStorage'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
    },
    returnNull: false,
  })

export default i18n
