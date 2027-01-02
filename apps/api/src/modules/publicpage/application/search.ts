/** What search engines are told about the published pages. */
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { menuFor, shopLocation } from '../../ordering/index.ts'
import { bookingHours } from '../../reservations/index.ts'
import type { SearchLang } from '../domain/address.ts'
import { sitemap } from '../domain/sitemap.ts'
import { inScript, restaurantData, type SearchVenue } from '../domain/structured-data.ts'
import { pageView } from './pages.ts'

const READER = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Search engine' }

async function venueData(ctx: Ctx, origin: string): Promise<Omit<SearchVenue, 'slug'>> {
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
    inScript(restaurantData({ ...(await venueData(ctx, services.guestUrl())), slug }, lang)),
  )
}

/** Every published page, in both languages. */
export async function searchSitemap(services: Services): Promise<string> {
  const rows = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('publicpage.page')
      .select('slug')
      .where('published', '=', true)
      .orderBy('slug')
      // The limit of one sitemap file, with two addresses a page.
      .limit(25_000)
      .execute(),
  )
  return sitemap(
    services.guestUrl(),
    rows.map((r) => r.slug),
  )
}
