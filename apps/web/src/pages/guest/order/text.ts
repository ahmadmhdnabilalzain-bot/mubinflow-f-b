import { createContext, useContext } from 'react'
import type en from '../../../shared/i18n/locales/guest/en.json'

export type Lang = 'en' | 'ar'
type Text = keyof typeof en
/** "cart.open" stands for cart.open_one, cart.open_few and so on. */
type Key = Text | (Text extends infer K ? (K extends `${infer Base}_other` ? Base : never) : never)
/** Each language is a file of its own: a phone loads the one it reads. */
const files: Record<Lang, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('../../../shared/i18n/locales/guest/en.json'),
  ar: () => import('../../../shared/i18n/locales/guest/ar.json'),
}
const texts: Partial<Record<Lang, Record<string, string>>> = {}

export const hasTexts = (lang: Lang) => lang in texts

/** Resolves once the texts are here. A line that drops is asked again, as there is nothing to show without them. */
export async function loadTexts(lang: Lang): Promise<void> {
  while (!texts[lang]) {
    try {
      texts[lang] = (await files[lang]()).default
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  }
}

export function firstLanguage(): Lang {
  const saved = localStorage.getItem('mf.lang')
  if (saved === 'en' || saved === 'ar') return saved
  return navigator.language.startsWith('ar') ? 'ar' : 'en'
}

/** `over` replaces texts, which the further menu languages do for allergens and warnings. */
export function tools(lang: Lang, over: Record<string, string> = {}) {
  const table: Record<string, string> = { ...texts[lang], ...over }
  const locale = lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE'
  const amount = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'Asia/Dubai' })
  const dateTime = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dubai',
  })
  const fill = (text: string, params?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (all, name: string) => String(params?.[name] ?? all))
  const t = (key: Key, params?: Record<string, string | number>): string => {
    let text = table[key] ?? key
    if (typeof params?.count === 'number') {
      const form = new Intl.PluralRules(lang).select(params.count)
      text = table[`${key}_${form}`] ?? table[`${key}_other`] ?? text
    }
    return fill(text, params)
  }
  const money = (fils: number) => t('money', { amount: amount.format(fils / 100) })
  return {
    lang,
    t,
    money,
    time: (iso: string) => time.format(new Date(iso)),
    dateTime: (iso: string) => dateTime.format(new Date(iso)),
    /** The Arabic name where the page is Arabic and there is one. */
    name: (x: { name: string; nameAr: string | null }) => (lang === 'ar' && x.nameAr) || x.name,
    /** Any key that may not exist, such as an error code from the server. */
    maybe: (key: string, params?: Record<string, string | number>) => {
      const text = table[key]
      return text === undefined ? null : fill(text, params)
    },
  }
}

export type Tools = ReturnType<typeof tools>
export const TextContext = createContext<Tools>(tools('en'))
export const useText = () => useContext(TextContext)

/** What to tell a guest when something was refused. */
export function problemText(x: Tools, error: unknown): string {
  const { code = 'unexpected', details = {} } = error as {
    code?: string
    details?: Record<string, unknown>
  }
  const params: Record<string, string> = {}
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === 'string') params[key] = key === 'at' ? x.time(value) : value
    if (typeof value === 'number') params[key] = /fils/i.test(key) ? x.money(value) : String(value)
  }
  return x.maybe(`error.${code}`, params) ?? x.t('error.unexpected')
}
