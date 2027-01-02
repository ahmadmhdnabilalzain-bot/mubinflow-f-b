/** The two languages a page is read in, each with an address of its own. */
export type SearchLang = 'en' | 'ar'

/** The one address of a page in one language. English is the plain one. */
export const pageAddress = (origin: string, slug: string, lang: SearchLang): string =>
  `${origin}/v/${slug}${lang === 'ar' ? '?lang=ar' : ''}`
