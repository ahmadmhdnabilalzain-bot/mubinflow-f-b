import { SYSTEM_NAME } from '@mubinflow/contracts'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'

export type Lang = 'en' | 'ar'
type Messages = Record<string, Record<string, string>>
type Params = Record<string, string | number>

const loaders: Record<Lang, () => Promise<{ default: Messages }>> = {
  en: () => import('./en.ts'),
  ar: () => import('./ar.ts'),
}
const STORAGE_KEY = 'mf.lang'

interface I18n {
  lang: Lang
  setLang: (lang: Lang) => void
  translate: (namespace: string, key: string, params?: Params) => string
  /** Like translate, for texts that may not exist. */
  lookup: (namespace: string, key: string) => string | undefined
}
const Context = createContext<I18n | null>(null)

/** Fills {name} placeholders. With a count, picks key_one, key_few and so on by the language's own plural rules. */
export function format(
  messages: Messages,
  lang: Lang,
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

function firstLanguage(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'en' || saved === 'ar') return saved
  return navigator.language.startsWith('ar') ? 'ar' : 'en'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(firstLanguage)
  const [loaded, setLoaded] = useState<{ lang: Lang; messages: Messages } | null>(null)

  useEffect(() => {
    let current = true
    loaders[lang]().then((m) => {
      if (!current) return
      document.documentElement.lang = lang
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
      setLoaded({ lang, messages: m.default })
    })
    return () => {
      current = false
    }
  }, [lang])

  const setLang = useCallback((next: Lang) => {
    localStorage.setItem(STORAGE_KEY, next)
    setLangState(next)
  }, [])

  const value = useMemo<I18n | null>(
    () =>
      loaded && {
        lang: loaded.lang,
        setLang,
        translate: (ns, key, params) => format(loaded.messages, loaded.lang, ns, key, params),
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
