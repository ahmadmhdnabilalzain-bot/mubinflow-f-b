import devicesAr from '../../../../../web/src/shared/i18n/locales/devices/ar.json' with { type: 'json' }
import devicesEn from '../../../../../web/src/shared/i18n/locales/devices/en.json' with { type: 'json' }
import orderingAr from '../../../../../web/src/shared/i18n/locales/ordering/ar.json' with { type: 'json' }
import orderingEn from '../../../../../web/src/shared/i18n/locales/ordering/en.json' with { type: 'json' }
import taxAr from '../../../../../web/src/shared/i18n/locales/tax/ar.json' with { type: 'json' }
import taxEn from '../../../../../web/src/shared/i18n/locales/tax/en.json' with { type: 'json' }

/**
 * Paper carries both languages, whatever language the screens are in. The words are the screens' own text files, so that
 * a receipt from the printer and one from the browser say the same.
 */
const EN: Record<string, string> = { ...taxEn, ...orderingEn, ...devicesEn }
const AR: Record<string, string> = { ...taxAr, ...orderingAr, ...devicesAr }

export type Words = (key: string) => { en: string; ar: string }

export const words: Words = (key) => ({ en: EN[key] ?? key, ar: AR[key] ?? EN[key] ?? key })
