import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { withSystem } from '../../../platform/db.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { guestBase } from '../../ordering/index.ts'
import { pageAddress, type SearchLang } from '../domain/address.ts'
import { withHead } from '../domain/head.ts'
import { pageView } from './pages.ts'
import { venueStructuredData } from './search.ts'

const READER = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Public page' }

/** The app's HTML with the venue's own head, in one language. Null where no published page has the name. */
export async function previewPage(
  services: Services,
  slug: string,
  lang: SearchLang,
  template: string,
): Promise<string | null> {
  const found = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('publicpage.page')
      .select(['companyId', 'branchId'])
      .where('slug', '=', slug)
      .where('published', '=', true)
      .executeTakeFirst(),
  )
  if (!found) return null
  const { page, site } = await runAs(services, { ...found, actor: READER }, async (ctx) => ({
    page: await pageView(ctx),
    // The venue's own web address once proved: that is the one search engines should keep.
    site: await guestBase(ctx),
  }))
  const pick = (en: string | null, ar: string | null) => (lang === 'ar' ? ar || en : en || ar) ?? ''
  const name = pick(page.name, page.nameAr)
  const description =
    pick(page.aboutEn, page.aboutAr) ||
    pick(page.headlineEn, page.headlineAr) ||
    pick(page.address, page.addressAr) ||
    name
  const picture = page.coverFileId ?? page.brand.logoFileId
  return withHead(template, {
    lang,
    title: [name, pick(page.branchName, page.branchNameAr)].join(' · '),
    description: description.slice(0, 200),
    url: pageAddress(site, slug, lang),
    alternates: { en: pageAddress(site, slug, 'en'), ar: pageAddress(site, slug, 'ar') },
    imageUrl: picture ? `${site}/api/files/${picture}?w=1280` : null,
    structuredData: await venueStructuredData(services, slug, lang),
  })
}
