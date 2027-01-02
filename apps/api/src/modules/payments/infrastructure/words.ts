import ar from '../../../../../web/src/shared/i18n/locales/payments/ar.json' with { type: 'json' }
import en from '../../../../../web/src/shared/i18n/locales/payments/en.json' with { type: 'json' }

/** Paper carries both languages. The words are the ones the till's own screens show. */
export type Key = keyof typeof en | `method.${string}` | `drawer.${string}` | `cards.kind.${string}`

const EN: Record<string, string> = en
const AR: Record<string, string> = ar

export const words = (key: Key) => ({ en: EN[key] ?? key, ar: AR[key] ?? EN[key] ?? key })
