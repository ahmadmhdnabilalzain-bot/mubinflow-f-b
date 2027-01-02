/**
 * The venue written out in schema.org words, for search engines. Everything comes from what the venue's page itself
 * shows.
 */
import type { GuestMenu, MealPeriod, PublicPage, SpecialDays } from '@mubinflow/contracts'
import { pageAddress, type SearchLang } from './address.ts'

export interface SearchVenue {
  /** The address of the site, without a slash at the end. */
  origin: string
  slug: string
  page: PublicPage
  /** The menu of the online shop, which has no alcohol or shisha on it. Null when the page offers no orders. */
  menu: GuestMenu | null
  /** When tables are served. Empty when the page takes no bookings. */
  periods: MealPeriod[]
  specialDays: SpecialDays[]
  /** Dates the venue takes nobody. */
  closedDates: string[]
  location: { lat: number; lng: number } | null
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DIETS: Record<string, string> = { halal: 'HalalDiet', vegetarian: 'VegetarianDiet', vegan: 'VeganDiet' }

const pick = (lang: SearchLang, en: string, ar: string | null | undefined): string =>
  lang === 'ar' && ar ? ar : en

/** "Saffron House, Marina": the branch is named only when it says more than the venue's name. */
export function venueName(page: PublicPage, lang: SearchLang): string {
  const name = pick(lang, page.name, page.nameAr)
  const branch = pick(lang, page.branchName, page.branchNameAr)
  return branch && branch !== name ? `${name}${lang === 'ar' ? '، ' : ', '}${branch}` : name
}

export function venueSummary(page: PublicPage, lang: SearchLang): string {
  const own = lang === 'ar' ? page.aboutAr || page.headlineAr : page.aboutEn || page.headlineEn
  if (own) return own
  const other = lang === 'ar' ? page.aboutEn || page.headlineEn : page.aboutAr || page.headlineAr
  return other || pick(lang, page.address ?? '', page.addressAr)
}

const picture = (origin: string, id: string | null, width: number): string | undefined =>
  id ? `${origin}/api/files/${id}?w=${width}` : undefined

const hours = (p: MealPeriod) => ({
  '@type': 'OpeningHoursSpecification',
  dayOfWeek: (p.days.length > 0 ? p.days : DAYS.map((_, i) => i)).map((d) => DAYS[d]),
  opens: p.from,
  closes: p.to,
})

function menuData(menu: GuestMenu, lang: SearchLang, address: string) {
  const items = new Map(menu.items.map((i) => [i.id, i]))
  return {
    '@type': 'Menu',
    inLanguage: lang,
    url: address,
    hasMenuSection: menu.sections.map((section) => ({
      '@type': 'MenuSection',
      name: pick(lang, section.name, section.nameAr),
      hasMenuItem: section.itemIds.flatMap((id) => {
        const item = items.get(id)
        if (!item) return []
        const diets = item.diets.flatMap((d) => (DIETS[d] ? [`https://schema.org/${DIETS[d]}`] : []))
        const description = pick(lang, item.description ?? '', item.descriptionAr)
        return [
          {
            '@type': 'MenuItem',
            name: pick(lang, item.name, item.nameAr),
            ...(description ? { description } : {}),
            ...(diets.length > 0 ? { suitableForDiet: diets } : {}),
            // A weighed thing has no price for one.
            ...(item.askStaff === 'by_weight'
              ? {}
              : {
                  offers: {
                    '@type': 'Offer',
                    price: (item.priceFils / 100).toFixed(2),
                    priceCurrency: 'AED',
                  },
                }),
          },
        ]
      }),
    })),
  }
}

export function restaurantData(venue: SearchVenue, lang: SearchLang): Record<string, unknown> {
  const { origin, slug, page, menu, location } = venue
  const address = pageAddress(origin, slug, lang)
  const street = pick(lang, page.address ?? '', page.addressAr)
  const image = picture(origin, page.coverFileId, 1200)
  const logo = picture(origin, page.brand.logoFileId, 600)
  const orderWays = [page.delivery ? 'delivery' : null, page.pickup ? 'pickup' : null].filter(Boolean)
  const actions = [
    ...(page.dineIn ? [{ '@type': 'ReserveAction', target: `${origin}/book/${page.branchId}` }] : []),
    ...orderWays.map((way) => ({
      '@type': 'OrderAction',
      target: `${origin}/order/${page.branchId}?way=${way}`,
      deliveryMethod: `http://purl.org/goodrelations/v1#${way === 'delivery' ? 'DeliveryModeOwnFleet' : 'DeliveryModePickUp'}`,
    })),
  ]
  const specialDays = [
    ...venue.specialDays.flatMap((days) =>
      days.periods.map((p) => ({ ...hours(p), validFrom: days.from, validThrough: days.to })),
    ),
    // The same time twice is how schema.org says closed.
    ...venue.closedDates.map((date) => ({
      '@type': 'OpeningHoursSpecification',
      opens: '00:00',
      closes: '00:00',
      validFrom: date,
      validThrough: date,
    })),
  ]
  return {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': `${pageAddress(origin, slug, 'en')}#venue`,
    name: venueName(page, lang),
    url: address,
    inLanguage: lang,
    ...(venueSummary(page, lang) ? { description: venueSummary(page, lang) } : {}),
    ...(image ? { image } : {}),
    ...(logo ? { logo } : {}),
    ...(page.phone ? { telephone: page.phone } : {}),
    ...(street ? { address: { '@type': 'PostalAddress', streetAddress: street, addressCountry: 'AE' } } : {}),
    ...(location
      ? { geo: { '@type': 'GeoCoordinates', latitude: location.lat, longitude: location.lng } }
      : {}),
    ...(venue.periods.length > 0 ? { openingHoursSpecification: venue.periods.map(hours) } : {}),
    ...(specialDays.length > 0 ? { specialOpeningHoursSpecification: specialDays } : {}),
    ...(page.dineIn ? { acceptsReservations: `${origin}/book/${page.branchId}` } : {}),
    ...(actions.length > 0 ? { potentialAction: actions } : {}),
    ...(menu && menu.sections.length > 0 ? { hasMenu: menuData(menu, lang, address) } : {}),
  }
}

/** Inside a script tag only "<" can end the tag early; the two line separators upset old readers. */
export const inScript = (data: unknown): string =>
  JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
