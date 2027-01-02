import { SYSTEM_NAME } from '@mubinflow/contracts'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  type ExtraLanguage,
  isExtra,
  LOCALES,
  loadStaffTexts,
  type StaffLanguage,
} from './staff-languages.ts'

export type Lang = 'en' | 'ar'
type Messages = Record<string, Record<string, string>>
type Params = Record<string, string | number>

const loaders: Record<Lang, () => Promise<{ default: Messages }>> = {
  en: () => import('./en.ts'),
  ar: () => import('./ar.ts'),
}
const STORAGE_KEY = 'mf.lang'

interface I18n {
  /** The direction and names the screen follows. A staff language reads as Arabic when written right to left. */
  lang: Lang
  setLang: (lang: Lang) => void
  /** For numbers and dates. */
  locale: string
  /** What the person on this screen reads: also one of the languages only staff screens know. */
  reading: StaffLanguage
  /** Only for staff screens: see useStaffLanguage. */
  setExtra: (language: ExtraLanguage | null) => void
  translate: (namespace: string, key: string, params?: Params) => string
  /** Like translate, for texts that may not exist. */
  lookup: (namespace: string, key: string) => string | undefined
}
const Context = createContext<I18n | null>(null)

/** Fills {name} placeholders. With a count, picks key_one, key_few and so on by the language's own plural rules. */
export function format(
  messages: Messages,
  lang: string,
  namespace: string,
  key: string,
  params?: Params,
): string {
  const table = messages[namespace]
  let text = table?.[key]
  if (typeof params?.count === 'number') {
    const form = new Intl.PluralRules(lang).select(params.count)
    text = table?.[`${key}_${form}`] ?? table?.[`${key}_other`] ?? text
  }
  if (text === undefined) {
    // biome-ignore lint/suspicious/noConsole: a missing text must be visible while developing and fails the e2e run
    console.error(`Missing text: ${namespace}:${key} (${lang})`)
    return key
  }
  return text.replace(/\{(\w+)\}/g, (all, name: string) => String(params?.[name] ?? all))
}

/** An address may name its language, so that each language of a public page can be found and passed on. */
function addressedLanguage(): Lang | null {
  const asked = new URLSearchParams(window.location.search).get('lang')
  return asked === 'en' || asked === 'ar' ? asked : null
}

function firstLanguage(): Lang {
  const asked = addressedLanguage()
  if (asked) return asked
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'en' || saved === 'ar') return saved
  return navigator.language.startsWith('ar') ? 'ar' : 'en'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(firstLanguage)
  const [extra, setExtra] = useState<ExtraLanguage | null>(null)
  const [loaded, setLoaded] = useState<{ lang: Lang; reading: StaffLanguage; messages: Messages } | null>(
    null,
  )

  useEffect(() => {
    let current = true
    // A staff language lays its texts over the English ones, so that nothing is ever missing.
    const wanted = extra
      ? Promise.all([loaders.en(), loadStaffTexts(extra)]).then(([base, own]) => ({
          lang: (extra === 'ur' ? 'ar' : 'en') as Lang,
          reading: extra as StaffLanguage,
          messages: Object.fromEntries(
            Object.entries(base.default).map(([ns, texts]) => [ns, { ...texts, ...own[ns] }]),
          ) as Messages,
        }))
      : loaders[lang]().then((m) => ({ lang, reading: lang as StaffLanguage, messages: m.default }))
    wanted.then((next) => {
      if (!current) return
      document.documentElement.lang = next.reading
      document.documentElement.dir = next.lang === 'ar' ? 'rtl' : 'ltr'
      setLoaded(next)
    })
    return () => {
      current = false
    }
  }, [lang, extra])

  const setLang = useCallback((next: Lang) => {
    localStorage.setItem(STORAGE_KEY, next)
    // Reloading must not bring back the language the address named.
    if (addressedLanguage()) {
      const url = new URL(window.location.href)
      url.searchParams.set('lang', next)
      window.history.replaceState(window.history.state, '', url)
    }
    setLangState(next)
    setExtra(null)
  }, [])

  const value = useMemo<I18n | null>(
    () =>
      loaded && {
        lang: loaded.lang,
        setLang,
        setExtra,
        reading: loaded.reading,
        locale: isExtra(loaded.reading)
          ? LOCALES[loaded.reading]
          : loaded.lang === 'ar'
            ? 'ar-AE-u-nu-latn'
            : 'en-AE',
        translate: (ns, key, params) => format(loaded.messages, loaded.reading, ns, key, params),
        lookup: (ns, key) => loaded.messages[ns]?.[key],
      },
    [loaded, setLang],
  )
  return value && <Context.Provider value={value}>{children}</Context.Provider>
}

export function useI18n(): I18n {
  const value = useContext(Context)
  if (!value) throw new Error('I18nProvider is missing')
  return value
}

/** const t = useT('identity'); t('people.title'). Use t('common:save') for another namespace. */
export function useT(namespace: string) {
  const { translate } = useI18n()
  return useCallback(
    (key: string, params?: Params) => {
      const [ns, rest] = key.includes(':') ? (key.split(':', 2) as [string, string]) : [namespace, key]
      return translate(ns, rest, params)
    },
    [translate, namespace],
  )
}

/** Shows the name in the person's language, falling back to the other one. */
/** The name of whoever did something, also when it was the system. */
export function useActorName() {
  const t = useT('common')
  return useCallback((name: string) => (name === SYSTEM_NAME ? t('by_system') : name), [t])
}

export function useLocalName() {
  const { lang } = useI18n()
  return useCallback(
    (item: { name: string; nameAr?: string | null | undefined }) =>
      lang === 'ar' && item.nameAr ? item.nameAr : item.name,
    [lang],
  )
}

/**
 * The same name in the other language, for paper and kitchen screens that carry both. Null when there is none
 * or it is the same word.
 */
export function useOtherName() {
  const { lang } = useI18n()
  return useCallback(
    (item: { name: string; nameAr?: string | null | undefined }) => {
      if (!item.nameAr || item.nameAr === item.name) return null
      return lang === 'ar' ? item.name : item.nameAr
    },
    [lang],
  )
}

const staffKey = (person: string | null) => person && `mf.staffLang.${person}`

/**
 * For the screens staff work on. Their choice among nine languages, remembered on this device for them, holds while
 * such a screen is open and no longer. Call it once, in what frames those screens.
 */
export function useHoldStaffLanguage(person: string | null) {
  const { setExtra } = useI18n()
  const key = staffKey(person)
  useEffect(() => {
    const stored = key ? localStorage.getItem(key) : null
    setExtra(stored && isExtra(stored) ? stored : null)
    return () => setExtra(null)
  }, [key, setExtra])
}

/** What the person reads now, and how they choose another. */
export function useStaffLanguage(person: string | null) {
  const { reading, setLang, setExtra } = useI18n()
  const key = staffKey(person)
  const choose = useCallback(
    (next: StaffLanguage) => {
      if (key) localStorage.setItem(key, next)
      if (isExtra(next)) setExtra(next)
      else {
        setLang(next)
        setExtra(null)
      }
    },
    [key, setExtra, setLang],
  )
  return { reading, choose }
}
