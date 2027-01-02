import type { GuestItem, GuestMenu, PublicPage } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { pageAddress } from './address.ts'
import { sitemap } from './sitemap.ts'
import { inScript, restaurantData, type SearchVenue } from './structured-data.ts'

const page: PublicPage = {
  branchId: 'b1',
  name: 'Saffron House',
  nameAr: 'بيت الزعفران',
  branchName: 'Marina',
  branchNameAr: 'المارينا',
  address: 'Marina Walk',
  addressAr: 'ممشى المارينا',
  brand: { logoFileId: null, color: null },
  coverFileId: 'cover',
  headlineEn: 'Book or order',
  headlineAr: '',
  aboutEn: '',
  aboutAr: '',
  dineIn: true,
  delivery: false,
  pickup: true,
  extras: [],
  pictureFileIds: [],
  order: [],
  hours: [],
  whatsapp: null,
  phone: null,
}

const item = (over: Partial<GuestItem>) =>
  ({
    id: 'i1',
    name: 'Machboos',
    nameAr: 'مجبوس',
    description: null,
    descriptionAr: null,
    priceFils: 4200,
    diets: ['halal'],
    askStaff: null,
    ...over,
  }) as GuestItem

const menu: GuestMenu = {
  sections: [{ id: 's1', name: 'Mains', nameAr: 'الأطباق', itemIds: ['i1', 'i2'] }],
  items: [item({}), item({ id: 'i2', name: 'Fish', nameAr: null, diets: [], askStaff: 'by_weight' })],
}

const venue: SearchVenue = {
  origin: 'https://example.test',
  slug: 'saffron',
  page,
  menu,
  periods: [{ name: 'Lunch', nameAr: '', days: [0, 5], from: '12:00', to: '15:00', stayMinutes: null }],
  specialDays: [],
  closedDates: ['2027-03-10'],
  location: null,
}

describe('the venue as search engines read it', () => {
  it('says the menu with its prices, the hours and where to book and order', () => {
    const data = restaurantData(venue, 'en')
    expect(data).toMatchObject({
      '@type': 'Restaurant',
      name: 'Saffron House, Marina',
      url: 'https://example.test/v/saffron',
      acceptsReservations: 'https://example.test/book/b1',
      openingHoursSpecification: [{ dayOfWeek: ['Sunday', 'Friday'], opens: '12:00', closes: '15:00' }],
      specialOpeningHoursSpecification: [{ opens: '00:00', closes: '00:00', validFrom: '2027-03-10' }],
    })
    expect(JSON.stringify(data)).toContain('"price":"42.00"')
    expect(data.potentialAction).toMatchObject([
      { '@type': 'ReserveAction' },
      { '@type': 'OrderAction', target: 'https://example.test/order/b1?way=pickup' },
    ])
    // A weighed thing is named without a price, and a phone the page hides is not told.
    expect(JSON.stringify(data)).toContain('{"@type":"MenuItem","name":"Fish"}')
    expect(data).not.toHaveProperty('telephone')
  })

  it('is written in Arabic at the Arabic address, and at one address for both', () => {
    const data = restaurantData(venue, 'ar')
    expect(data).toMatchObject({
      '@id': 'https://example.test/v/saffron#venue',
      name: 'بيت الزعفران، المارينا',
      url: 'https://example.test/v/saffron?lang=ar',
      address: { streetAddress: 'ممشى المارينا' },
    })
    expect(JSON.stringify(data)).toContain('مجبوس')
  })

  it('leaves out what the page does not offer', () => {
    const data = restaurantData(
      { ...venue, page: { ...page, dineIn: false, pickup: false }, menu: null, periods: [], closedDates: [] },
      'en',
    )
    for (const key of ['acceptsReservations', 'potentialAction', 'hasMenu', 'openingHoursSpecification']) {
      expect(data).not.toHaveProperty(key)
    }
  })

  it('cannot end its own script tag', () => {
    expect(inScript({ name: '</script><b>' })).not.toContain('<')
  })

  it('lists each page once in each language', () => {
    const xml = sitemap('https://example.test', ['saffron'])
    expect(xml.match(/<loc>[^<]+/g)).toEqual([
      `<loc>${pageAddress('https://example.test', 'saffron', 'en')}`,
      `<loc>${pageAddress('https://example.test', 'saffron', 'ar')}`,
    ])
  })
})
