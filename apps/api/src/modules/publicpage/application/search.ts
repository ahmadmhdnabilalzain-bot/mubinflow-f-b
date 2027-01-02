/** What search engines are told about the published pages. */
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import {
  branchesWithOwnAddress,
  branchOfHost,
  guestBase,
  menuFor,
  shopLocation,
} from '../../ordering/index.ts'
import { bookingHours } from '../../reservations/index.ts'
import type { SearchLang } from '../domain/address.ts'
import { sitemap } from '../domain/sitemap.ts'
import { inScript, restaurantData, type SearchVenue } from '../domain/structured-data.ts'
import { pageView } from './pages.ts'

const READER = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Search engine' }

async function venueData(ctx: Ctx): Promise<Omit<SearchVenue, 'slug'>> {
  // The venue's own web address once proved, as in the page's canonical link.
  const origin = await guestBase(ctx)
  const page = await pageView(ctx)
  const orders = page.delivery || page.pickup
  const hours = page.dineIn ? await bookingHours(ctx) : { periods: [], specialDays: [], closedDates: [] }
  return {
    origin,
    page,
    ...hours,
    // The menu is published where the page offers orders from home, and nowhere else.
    menu: orders ? await menuFor(ctx, 'shop') : null,
    location: orders ? await shopLocation(ctx) : null,
  }
}

/**
 * The contents of the page's ld+json script, safe to put between the tags. Null where no published page has the name.
 */
export async function venueStructuredData(
  services: Services,
  slug: string,
  lang: SearchLang,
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
  return runAs(services, { ...found, actor: READER }, async (ctx) =>
    inScript(restaurantData({ ...(await venueData(ctx)), slug }, lang)),
  )
}

/**
 * The sitemap of the host that asks. A venue's own web address lists its own page; ours lists the published pages of
 * the venues without one, so that no page is listed under two addresses.
 */
export async function searchSitemap(services: Services, host: string): Promise<string> {
  const ownBranch = await branchOfHost(services, host)
  const elsewhere = ownBranch ? [] : await branchesWithOwnAddress(services)
  const rows = await withSystem(services.db, (tx) => {
    let query = tx.selectFrom('publicpage.page').select('slug').where('published', '=', true)
    if (ownBranch) query = query.where('branchId', '=', ownBranch)
    if (elsewhere.length > 0) query = query.where('branchId', 'not in', elsewhere)
    // The limit of one sitemap file, with two addresses a page.
    return query.orderBy('slug').limit(25_000).execute()
  })
  return sitemap(
    await siteOf(services, host),
    rows.map((r) => r.slug),
  )
}

/** The start of the addresses on the host that asks. */
export async function siteOf(services: Services, host: string): Promise<string> {
  return (await branchOfHost(services, host)) ? `https://${host.toLowerCase()}` : services.guestUrl()
}
