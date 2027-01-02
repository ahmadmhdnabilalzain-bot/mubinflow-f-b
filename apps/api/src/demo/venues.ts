import {
  BookingRules,
  bakeryApi,
  catalogApi,
  floorApi,
  guestsApi,
  hotelApi,
  identityApi,
  orderingApi,
  paymentsApi,
  reservationsApi,
  type VenueType,
} from '@mubinflow/contracts'
import { addDays, localDate, newId } from '@mubinflow/core'
import { type App, buildApp } from '../app.ts'
import { markAsDemo } from '../modules/identity/index.ts'
import type { Config } from '../platform/config.ts'
import { Client } from '../platform/local-client.ts'
import { holdTonight } from './nightlife.ts'
import { withoutWaiting } from './quick.ts'
import { bookTables, diceFor, openForTrade, type Supply, type Trade, tradeDay } from './trade.ts'
import { at, DEMO_LOGIN, type DemoVenue, StoryClock } from './venue.ts'

/**
 * Small demo businesses of other kinds than the restaurant of index.ts, to show each venue what the product does for
 * it. Each is its own company with its own sign-in, so any of them can live beside the others.
 */
export const DEMO_KINDS = [
  'restaurant',
  'cafeteria',
  'cafe',
  'fine_dining',
  'bar',
  'nightclub',
  'hotel',
  'bakery',
  'cloud_kitchen',
] as const
export type DemoKind = (typeof DEMO_KINDS)[number]
export type SmallKind = Exclude<DemoKind, 'restaurant'>

export const demoLogin = (kind: SmallKind) => ({
  email: `${kind}@example.com`,
  password: DEMO_LOGIN.password,
})

interface Item {
  section: string
  sectionAr: string
  name: string
  nameAr: string
  aed: number
  type: 'food' | 'drink' | 'service'
  byWeight?: boolean
}

interface Spec {
  company: string
  branch: string
  branchAr: string
  venueTypes: VenueType[]
  alcohol?: boolean
  items: Item[]
  /** Ordinary sales a day. */
  perDay: number
  supplies: readonly Supply[]
  /** Takes table bookings. */
  tables?: boolean
}

const supply = (
  name: string,
  nameAr: string,
  unit: Supply['unit'],
  pack: string,
  qty: number,
  aed: number,
) => ({
  name,
  nameAr,
  unit,
  pack: [pack, qty, aed] as [string, number, number],
})
const COFFEE_BEANS = supply('Coffee beans', 'حبوب القهوة', 'g', 'Bag of 1 kg', 1_000, 85)
const MILK = supply('Milk', 'حليب', 'ml', 'Case of 12 l', 12_000, 66)
const CHICKEN = supply('Chicken', 'دجاج', 'g', 'Box of 10 kg', 10_000, 180)
const RICE = supply('Rice', 'أرز', 'g', 'Sack of 20 kg', 20_000, 110)
const FLOUR = supply('Flour', 'طحين', 'g', 'Sack of 25 kg', 25_000, 75)
const FRUIT = supply('Fresh fruit', 'فواكه طازجة', 'g', 'Crate of 8 kg', 8_000, 60)
const BREAD = supply('Bread', 'خبز', 'pc', 'Tray of 60', 60, 45)

const item = (
  section: string,
  sectionAr: string,
  name: string,
  nameAr: string,
  aed: number,
  type: Item['type'] = 'food',
  byWeight = false,
): Item => ({ section, sectionAr, name, nameAr, aed, type, byWeight })

const SPECS: Record<SmallKind, Spec> = {
  cafeteria: {
    company: 'Al Waha Cafeteria',
    branch: 'Karama',
    branchAr: 'الكرامة',
    venueTypes: ['restaurant'],
    perDay: 12,
    supplies: [CHICKEN, BREAD, MILK],
    items: [
      item('Sandwiches', 'السندويشات', 'Chicken shawarma', 'شاورما دجاج', 9),
      item('Sandwiches', 'السندويشات', 'Falafel roll', 'لفافة فلافل', 6),
      item('Plates', 'الأطباق', 'Chicken biryani', 'برياني دجاج', 18),
      item('Drinks', 'المشروبات', 'Karak tea', 'كرك', 2, 'drink'),
      item('Drinks', 'المشروبات', 'Mango juice', 'عصير مانجو', 10, 'drink'),
    ],
  },
  fine_dining: {
    company: 'Dar Al Noor',
    branch: 'DIFC',
    branchAr: 'مركز دبي المالي',
    venueTypes: ['restaurant'],
    perDay: 6,
    supplies: [CHICKEN, FRUIT, RICE],
    tables: true,
    items: [
      item('Starters', 'المقبلات', 'Burrata and dates', 'بوراتا بالتمر', 78),
      item('Mains', 'الأطباق الرئيسية', 'Braised lamb shoulder', 'كتف خروف مطهو ببطء', 240),
      item('Mains', 'الأطباق الرئيسية', 'Saffron rice with seafood', 'أرز بالزعفران والمأكولات البحرية', 185),
      item('Desserts', 'الحلويات', 'Saffron milk cake', 'كيكة الحليب بالزعفران', 58),
      item('Drinks', 'المشروبات', 'Rose lemonade', 'ليموناضة الورد', 42, 'drink'),
    ],
  },
  bar: {
    company: 'The Lantern',
    branch: 'Marina Quay',
    branchAr: 'مرسى المارينا',
    venueTypes: ['bar'],
    alcohol: true,
    perDay: 8,
    supplies: [FRUIT, CHICKEN],
    tables: true,
    items: [
      item('Mocktails', 'مشروبات بدون كحول', 'Passion fruit cooler', 'مشروب الباشن فروت', 44, 'drink'),
      item('Mocktails', 'مشروبات بدون كحول', 'Virgin mojito', 'موهيتو بدون كحول', 42, 'drink'),
      item('Bites', 'المقبلات', 'Chicken wings', 'أجنحة دجاج', 55),
      item('Bites', 'المقبلات', 'Truffle fries', 'بطاطس بالكمأة', 38),
    ],
  },
  cloud_kitchen: {
    company: 'Box Kitchen',
    branch: 'Al Quoz',
    branchAr: 'القوز',
    venueTypes: ['cloud_kitchen'],
    perDay: 11,
    supplies: [CHICKEN, RICE],
    items: [
      item('Bowls', 'الأطباق', 'Grilled chicken bowl', 'طبق الدجاج المشوي', 38),
      item('Bowls', 'الأطباق', 'Vegetable rice bowl', 'طبق الأرز بالخضار', 32),
      item('Sides', 'الإضافات', 'Hummus', 'حمص', 18),
      item('Drinks', 'المشروبات', 'Laban', 'لبن', 8, 'drink'),
    ],
  },
  cafe: {
    perDay: 9,
    supplies: [COFFEE_BEANS, MILK, FLOUR],
    company: 'Qahwa Corner',
    branch: 'Jumeirah',
    branchAr: 'جميرا',
    venueTypes: ['cafe'],
    items: [
      item('Coffee', 'القهوة', 'Flat white', 'فلات وايت', 22, 'drink'),
      item('Coffee', 'القهوة', 'Spanish latte', 'لاتيه إسباني', 26, 'drink'),
      item('Coffee', 'القهوة', 'Karak tea', 'كرك', 10, 'drink'),
      item('Bakery', 'المخبوزات', 'Butter croissant', 'كرواسون بالزبدة', 16),
      item('Bakery', 'المخبوزات', 'Date cake', 'كيكة التمر', 24),
    ],
  },
  hotel: {
    perDay: 7,
    supplies: [CHICKEN, FRUIT, BREAD],
    company: 'Marsa Beach Hotel',
    branch: 'Pool and beach',
    branchAr: 'المسبح والشاطئ',
    venueTypes: ['hotel_outlet', 'beach_club'],
    items: [
      item('Breakfast', 'الفطور', 'Breakfast plate', 'طبق الفطور', 85),
      item('Beach', 'الشاطئ', 'Club sandwich', 'كلوب ساندويتش', 68),
      item('Beach', 'الشاطئ', 'Fresh orange juice', 'عصير برتقال طازج', 32, 'drink'),
      item('Passes', 'التذاكر', 'Day pass', 'تذكرة يوم', 150, 'service'),
      item('Passes', 'التذاكر', 'Sunbed', 'سرير شمسي', 120, 'service'),
      item('Passes', 'التذاكر', 'Cabana', 'كابانا', 450, 'service'),
    ],
  },
  bakery: {
    perDay: 8,
    supplies: [FLOUR, MILK],
    company: 'Furn Al Dana',
    branch: 'Al Barsha',
    branchAr: 'البرشاء',
    venueTypes: ['bakery'],
    items: [
      item('Counter', 'المنضدة', 'Mixed baklava', 'بقلاوة مشكلة', 140, 'food', true),
      item('Counter', 'المنضدة', 'Maamoul', 'معمول', 110, 'food', true),
      item('Bread', 'الخبز', 'Sourdough loaf', 'خبز العجين المخمر', 28),
      item('Cakes', 'الكيك', 'Celebration cake', 'كيكة المناسبات', 220),
      item('Cakes', 'الكيك', 'Cupcake box', 'علبة كب كيك', 75),
    ],
  },
  nightclub: {
    perDay: 6,
    supplies: [FRUIT, CHICKEN],
    tables: false,
    company: 'Layali Club',
    branch: 'Downtown',
    branchAr: 'وسط المدينة',
    venueTypes: ['nightclub', 'lounge'],
    alcohol: true,
    items: [
      item('Drinks', 'المشروبات', 'Virgin mojito', 'موهيتو بدون كحول', 45, 'drink'),
      item('Drinks', 'المشروبات', 'Sparkling water', 'مياه غازية', 30, 'drink'),
      item('Bites', 'المقبلات', 'Mezze board', 'طبق المقبلات', 120),
    ],
  },
}

export async function seedVenue(
  config: Config,
  kind: SmallKind,
  say: (text: string) => void,
  options: { days?: number; now?: Date } = {},
): Promise<void> {
  const clock = new StoryClock()
  const app = await buildApp(
    {
      ...config,
      databaseUrl: withoutWaiting(config.databaseUrl),
      logLevel: config.logLevel === 'silent' ? 'silent' : 'error',
    },
    // Weeks of trade run the same few statements many thousands of times.
    { clock, prepareStatements: true },
  )
  try {
    await app.http.ready()
    const login = demoLogin(kind)
    const there = await new Client(app).call(identityApi.login, { body: login }).then(
      () => true,
      () => false,
    )
    if (there) {
      say('This demo company is already there')
      return
    }
    await make(app, clock, SPECS[kind], kind, say, options)
    say(`Ready. Sign in as ${login.email} with the password "${login.password}"`)
  } finally {
    await app.close()
  }
}

async function make(
  app: App,
  clock: StoryClock,
  spec: Spec,
  kind: SmallKind,
  say: (text: string) => void,
  options: { days?: number; now?: Date },
): Promise<void> {
  const now = options.now ?? new Date()
  const today = localDate(now)
  const days = options.days ?? 90
  clock.moveTo(at(addDays(today, -days), '08:00'))
  const { token } = await new Client(app).call(identityApi.signUp, {
    body: {
      companyName: spec.company,
      ownerName: 'Huda',
      ...demoLogin(kind),
      branch: {
        name: spec.branch,
        nameAr: spec.branchAr,
        emirate: 'DXB',
        venueTypes: spec.venueTypes,
        alcoholLicensed: spec.alcohol ?? false,
        shishaLicensed: spec.alcohol ?? false,
      },
    },
  })
  const me = await new Client(app, { token }).call(identityApi.me)
  await markAsDemo(app.services.db, [me.company.id])
  const [branch, brand] = [me.branches[0], me.brands[0]]
  if (!branch || !brand) throw new Error('The demo company has no branch')
  const owner = new Client(app, { token, branchId: branch.id, companyId: me.company.id })
  await owner.call(identityApi.updateCompany, {
    body: {
      name: spec.company,
      legalName: `${spec.company} LLC`,
      trn: '100000000000003',
      language: 'en',
    },
  })
  const ids = await writeShortMenu(owner, brand.id, spec.items)
  say(`${spec.company}: the menu is on`)

  const deliver = async () => {
    while ((await app.worker.deliverNext()) !== 'idle');
  }
  const settle = async () => {
    await app.worker.runDueSchedules()
    await deliver()
  }
  const trade: Trade = {
    perDay: spec.perDay,
    supplies: spec.supplies,
    sellable: spec.items.filter((i) => !i.byWeight && i.type !== 'service').map((i) => i.name),
  }
  const opened = await openForTrade(owner, trade, branch.id)
  const dice = diceFor(kind)
  for (let back = days; back >= 1; back--) {
    clock.moveTo(at(addDays(today, -back), '12:00'))
    // A session ends after some days of story time, so the owner signs in afresh each day.
    const again = await new Client(app).call(identityApi.login, { body: demoLogin(kind) })
    if (again.next !== 'done') throw new Error('Sign-in did not finish')
    owner.token = again.token
    await tradeDay(owner, trade, opened, ids, addDays(today, -back), dice)
    // The day's news reaches every module each day; the timed jobs are run once a week, which is far quicker.
    await (back % 7 === 0 ? settle() : deliver())
    if (back % 30 === 0) say(`${spec.company}: ${days - back} of ${days} days`)
  }

  clock.moveTo(now)
  const signedIn = await new Client(app).call(identityApi.login, { body: demoLogin(kind) })
  if (signedIn.next !== 'done') throw new Error('Sign-in did not finish')
  owner.token = signedIn.token
  await owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 30_000 } })
  if (spec.tables) {
    await bookTables(owner, today)
    // The guest's booking page is part of the tour.
    await owner.call(reservationsApi.saveRules, { body: BookingRules.parse({ online: true }) })
  }
  await extras[kind]?.(owner, ids, { today, now, clock, settle })
  await settle()
}

async function writeShortMenu(owner: Client, brandId: string, items: Item[]): Promise<Map<string, string>> {
  const menu = await owner.call(catalogApi.createMenu, {
    body: { brandId, name: 'Menu', nameAr: 'القائمة', channels: [], branchIds: null, schedule: null },
  })
  const result = await owner.call(catalogApi.importItems, {
    body: {
      brandId,
      menuId: menu.id,
      apply: true,
      rows: items.map((i) => ({
        section: i.section,
        sectionAr: i.sectionAr,
        name: i.name,
        nameAr: i.nameAr,
        price: String(i.aed),
        type: i.type,
        ...(i.byWeight ? { soldBy: 'weight' } : {}),
        prepArea: i.type === 'service' ? 'none' : i.type === 'drink' ? 'coffee' : 'kitchen',
        allergens: i.type === 'food' ? 'gluten, milk' : '',
        allergensConfirmed: 'yes',
        calories: i.type === 'service' ? '0' : '300',
      })),
    },
  })
  const wrong = result.rows.flatMap((row) => row.problems.map((p) => `${row.name}: ${p.field} ${p.code}`))
  if (!result.applied || wrong.length) throw new Error(`The demo menu was not accepted: ${wrong.join('; ')}`)
  await owner.call(catalogApi.publishMenu, { params: { id: menu.id } })
  return new Map((await owner.call(catalogApi.listItems)).map((i) => [i.name, i.id]))
}

/** A counter order with a name on it that is still open or just paid. */
async function named(owner: Client, name: string, menuItemId: string, qty = 1_000): Promise<void> {
  const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  await owner.call(orderingApi.updateOrder, { params: { id: order.id }, body: { customerName: name } })
  await owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId, qty }], send: true },
  })
}

type Extras = (
  owner: Client,
  ids: Map<string, string>,
  when: { today: string; now: Date; clock: StoryClock; settle: () => Promise<void> },
) => Promise<void>

const extras: Partial<Record<SmallKind, Extras>> & Record<'cafe' | 'hotel' | 'bakery' | 'nightclub', Extras> =
  {
    async cafe(owner, ids) {
      const coffee = ids.get('Spanish latte') as string
      await owner.call(guestsApi.saveLoyaltySettings, {
        body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 12, birthdayPoints: 0, tiers: [] },
      })
      await owner.call(guestsApi.saveReward, {
        params: { id: newId() },
        body: {
          name: 'Tenth coffee free',
          paysWith: 'stamps',
          cost: 9,
          gives: 'item',
          menuItemIds: [coffee],
          valueFils: 2_600,
        },
      })
      for (const [name, qty] of [
        ['Noor', 1_000],
        ['Sam', 2_000],
        ['Hessa', 1_000],
      ] as const) {
        await named(owner, name, coffee, qty)
      }
    },

    async hotel(owner, ids, { today }) {
      await owner.call(hotelApi.saveSettings, { body: { provider: 'test' } })
      await owner.call(hotelApi.savePackage, {
        params: { id: newId() },
        body: { code: 'BB', name: 'Bed and breakfast', nameAr: 'مع الفطور', perPersonFils: 8_500 },
      })
      const spots: string[] = []
      for (let n = 0; n < 12; n++) {
        const id = newId()
        const cabana = n >= 8
        spots.push(id)
        await owner.call(hotelApi.saveSpot, {
          params: { id },
          body: {
            name: cabana ? `C${n - 7}` : `S${n + 1}`,
            kind: cabana ? 'cabana' : 'sunbed',
            col: (n % 4) + 1,
            row: Math.floor(n / 4) + 1,
            menuItemId: ids.get(cabana ? 'Cabana' : 'Sunbed') as string,
          },
        })
      }
      for (const [i, name] of ['R. Costa', 'M. Schmidt', 'L. Chen', 'A. Haddad'].entries()) {
        const booking = await owner.call(hotelApi.book, {
          params: { id: newId() },
          body: { spotId: spots[i * 3] as string, day: today, name, persons: 2 },
        })
        if (i < 2) {
          const check = await owner.call(paymentsApi.check, { params: { id: booking.checkId as string } })
          await owner.call(paymentsApi.pay, {
            params: { id: booking.checkId as string },
            body: { paymentId: newId(), method: 'cash', amountFils: check.cashDueFils },
          })
        }
      }
      for (const room of ['104', '107']) {
        const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
        const full = await owner.call(orderingApi.addLines, {
          params: { id: order.id },
          body: { lines: [{ menuItemId: ids.get('Club sandwich') as string, qty: 2_000 }], send: true },
        })
        const check = full.checks[0]?.id as string
        const stay = await owner.call(hotelApi.room, { params: { room } })
        await owner.call(hotelApi.chargeRoom, {
          params: { id: check },
          body: {
            paymentId: newId(),
            room,
            guestName: stay.stay?.guestName ?? 'Guest',
            amountFils: full.checks[0]?.totals.totalFils as number,
          },
        })
      }
    },

    async bakery(owner, ids, { today }) {
      await owner.call(bakeryApi.saveScale, { body: { kind: 'test' } })
      for (const [i, name] of ['Mariam', 'Khalid', 'Fatima'].entries()) {
        await owner.call(bakeryApi.takeOrder, {
          params: { id: newId() },
          body: {
            dueDay: addDays(today, 1 + (i % 2)),
            dueTime: `${14 + i}:00`,
            name,
            phone: `050000000${i}`,
            lines: [
              { menuItemId: ids.get(i === 1 ? 'Cupcake box' : 'Celebration cake') as string, qty: 1_000 },
            ],
            designNote: ['Happy birthday in gold writing', 'Blue and white', 'Congratulations, Dr. Fatima'][
              i
            ],
            deposit: { paymentId: newId(), method: 'cash', amountFils: 5_000 },
          },
        })
      }
      await owner.call(bakeryApi.saveMarkdown, {
        body: { on: true, from: '20:00', percent: 30, itemIds: [ids.get('Sourdough loaf') as string] },
      })
    },

    async nightclub(owner, _ids, { now, clock, settle }) {
      await owner.call(floorApi.quickSetup, {
        body: { areas: [{ name: 'VIP', nameAr: 'كبار الشخصيات', count: 6, seats: 8 }] },
      })
      // The restaurant's evening at the door works for any venue with tables: it needs only these of a DemoVenue.
      await holdTonight({ owner, clock, deliver: settle } as unknown as DemoVenue, now)
    },
  }
