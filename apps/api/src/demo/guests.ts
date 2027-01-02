import {
  type Allergen,
  complaintsApi,
  familyApi,
  guestsApi,
  identityApi,
  paymentsApi,
  promisesApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import type { DemoDish } from './menu.ts'
import type { DemoVenue } from './venue.ts'

/** Somebody who comes again and again. */
interface Regular {
  name: string
  language?: 'en' | 'ar'
  /** Days between two visits. */
  every: number
  /** What they nearly always have. */
  usual: string[]
  party: number
  allergies?: Allergen[]
  avoids?: string[]
  tags?: string[]
  note?: string
  vip?: boolean
  birthday?: { month: number; day: number }
  marketing?: boolean
  /** Days since they stopped coming, for the ones the owner should hear about. */
  awaySince?: number
}

const REGULARS: Regular[] = [
  {
    name: 'Mohammed Al Suwaidi',
    language: 'ar',
    every: 4,
    usual: ['Mixed Grill', 'Karak Tea', 'Kunafa'],
    party: 4,
    vip: true,
    note: 'Likes table 1, by the wall',
    marketing: true,
  },
  {
    name: 'Sara Haddad',
    every: 6,
    usual: ['Flat White', 'Avocado Toast'],
    party: 1,
    allergies: ['peanuts'],
    marketing: true,
    birthday: { month: 2, day: 14 },
  },
  {
    name: 'James Carter',
    every: 7,
    usual: ['Ribeye Steak 300 g', 'Lemon and Mint'],
    party: 2,
    tags: ['business'],
    marketing: true,
  },
  {
    name: 'Aisha Rahman',
    every: 5,
    usual: ['Chicken Biryani', 'Fresh Orange Juice'],
    party: 3,
    avoids: ['mushroom'],
    marketing: true,
  },
  {
    name: 'فاطمة الزعابي',
    language: 'ar',
    every: 8,
    usual: ['Grilled Sea Bass', 'Fattoush', 'Umm Ali'],
    party: 5,
    allergies: ['tree_nuts'],
    vip: true,
    birthday: { month: 1, day: 20 },
  },
  { name: 'Daniel Novak', every: 9, usual: ['Palm Burger', 'Spanish Latte'], party: 2, avoids: ['onion'] },
  {
    name: 'Priya Menon',
    every: 6,
    usual: ['Mushroom Risotto', 'Lemon and Mint'],
    party: 2,
    allergies: ['eggs'],
    tags: ['vegetarian'],
    marketing: true,
  },
  {
    name: 'Khalid Saeed',
    language: 'ar',
    every: 3,
    usual: ['Double Apple Shisha', 'Karak Tea'],
    party: 3,
    marketing: true,
  },
  {
    name: 'Emma Wilson',
    every: 10,
    usual: ['Prawn Linguine', 'Cheesecake'],
    party: 2,
    allergies: ['milk'],
    note: 'Oat milk in her coffee',
  },
  { name: 'Rami Sleiman', every: 7, usual: ['Shish Taouk', 'Hummus'], party: 4 },
  {
    name: 'Noura Al Ketbi',
    language: 'ar',
    every: 12,
    usual: ['Kunafa', 'Arabic Coffee'],
    party: 6,
    marketing: true,
  },
  { name: 'Thomas Becker', every: 14, usual: ['Mixed Grill', 'Hummus'], party: 2 },
  { name: 'Olga Petrova', every: 9, usual: ['Shakshuka', 'Flat White'], party: 1 },
  {
    name: 'Ahmed Farouk',
    language: 'ar',
    every: 11,
    usual: ['Chicken Biryani', 'Chicken Wings'],
    party: 4,
    allergies: ['sesame'],
  },
  {
    name: 'Hannah Lee',
    every: 6,
    usual: ['Margherita Pizza', 'Lemon and Mint'],
    party: 2,
    marketing: true,
    awaySince: 27,
  },
  {
    name: 'Yusuf Demir',
    every: 5,
    usual: ['Shish Taouk', 'Karak Tea'],
    party: 2,
    awaySince: 24,
    marketing: true,
  },
  { name: 'Carla Mendes', every: 8, usual: ['Grilled Sea Bass', 'Fattoush'], party: 2, awaySince: 33 },
]

const OCCASIONAL = [
  'Bilal Qureshi',
  'Chloe Martin',
  'Dina Saleh',
  'Ethan Brooks',
  'Farah Aziz',
  'George Papas',
  'Hind Al Marri',
  'Ivan Kovac',
  'Jana Novotna',
  'Kavya Iyer',
  'Leo Rossi',
  'Mona Kamel',
  'Nadia Hamdan',
  'Oscar Lind',
  'Paula Gomez',
  'Qasim Javed',
  'Rita Azar',
  'Sofia Conti',
  'Tariq Nasser',
  'Uma Shah',
  'Victor Silva',
  'Wei Chen',
  'Yasmin Odeh',
  'Zoe Clark',
  'ماجد المنصوري',
  'ليلى حسن',
]

export interface DemoGuest {
  id: string
  name: string
  phone: string
  /** Null for somebody who comes now and then. */
  habit: { every: number; usual: string[]; party: number; awaySince: number } | null
}

/** Numbers of this kind are not given to anybody, so a demo never messages a stranger. */
const phone = (n: number) => `050000${String(n).padStart(4, '0')}`

export async function welcomeGuests({ owner }: DemoVenue): Promise<DemoGuest[]> {
  const guests: DemoGuest[] = []
  for (const person of REGULARS) {
    const number = phone(guests.length + 1)
    const { id } = await owner.call(guestsApi.create, {
      body: {
        name: person.name,
        phones: [number],
        language: person.language ?? 'en',
        birthday: person.birthday ?? null,
        note: person.note ?? null,
        tags: person.tags ?? [],
        avoids: person.avoids ?? [],
      },
    })
    if (person.allergies) {
      await owner.call(guestsApi.setAllergies, {
        params: { id },
        body: { allergies: person.allergies.map((allergen) => ({ allergen, note: null })), consent: true },
      })
    }
    if (person.marketing) {
      await owner.call(guestsApi.setMarketing, { params: { id }, body: { channels: ['whatsapp', 'sms'] } })
    }
    if (person.vip) {
      await owner.call(guestsApi.setStatus, { params: { id }, body: { vip: true, blockedReason: null } })
    }
    guests.push({
      id,
      name: person.name,
      phone: number,
      habit: {
        every: person.every,
        usual: person.usual,
        party: person.party,
        awaySince: person.awaySince ?? 0,
      },
    })
  }
  for (const name of OCCASIONAL) {
    const number = phone(guests.length + 1)
    const { id } = await owner.call(guestsApi.create, {
      body: { name, phones: [number], language: /[\u0600-\u06ff]/.test(name) ? 'ar' : 'en' },
    })
    guests.push({ id, name, phone: number, habit: null })
  }
  return guests
}

export async function startLoyalty({ owner }: DemoVenue, dishes: DemoDish[]): Promise<void> {
  await owner.call(guestsApi.saveLoyaltySettings, {
    body: {
      pointsPerAed: 1,
      pointValueFils: 5,
      expiryMonths: 12,
      birthdayPoints: 200,
      tiers: [],
    },
  })
  const only = (...names: string[]) => dishes.filter((d) => names.includes(d.name)).map((d) => d.id)
  await owner.call(guestsApi.saveReward, {
    params: { id: newId() },
    body: {
      name: 'A dessert on us',
      nameAr: 'حلوى على حسابنا',
      paysWith: 'points',
      cost: 400,
      gives: 'item',
      menuItemIds: only('Kunafa', 'Umm Ali', 'Cheesecake'),
      valueFils: 1_200,
    },
  })
  await owner.call(guestsApi.saveReward, {
    params: { id: newId() },
    body: {
      name: 'The 10th coffee free',
      nameAr: 'القهوة العاشرة مجاناً',
      paysWith: 'stamps',
      cost: 9,
      gives: 'item',
      menuItemIds: only('Flat White', 'Spanish Latte', 'Arabic Coffee'),
      valueFils: 500,
    },
  })
}

/** What guests said, and two cards handed out, over the last days. */
export async function hearGuests({ owner, branchId }: DemoVenue, guests: DemoGuest[]): Promise<void> {
  const said: [string, number, string][] = [
    ['Emma Wilson', 2, 'The pasta came cold and we waited long for the bill.'],
    ['Khalid Saeed', 5, 'خدمة ممتازة كالعادة'],
    ['Daniel Novak', 4, 'Great burger. The terrace was a bit loud.'],
  ]
  for (const [name, rating, comment] of said) {
    const guestId = guests.find((g) => g.name === name)?.id ?? null
    await owner.call(guestsApi.addFeedback, { body: { guestId, rating, comment } })
  }
  // The complaint has somebody in charge; a regular is owed a dessert, and brings their children.
  const me = await owner.call(identityApi.me)
  const [complaint] = (await owner.call(guestsApi.feedback, { branchId, query: {} })).items
  if (complaint) {
    await owner.call(complaintsApi.take, { params: { id: complaint.id }, body: { userId: me.user.id } })
  }
  const khalid = guests.find((g) => g.name === 'Khalid Saeed')?.id
  if (khalid) {
    await owner.call(promisesApi.make, {
      branchId,
      body: { guestId: khalid, what: 'The next dessert is on us' },
    })
    await owner.call(familyApi.save, {
      params: { id: khalid, childId: crypto.randomUUID() },
      body: {
        name: 'سلطان',
        birthYear: 2020,
        birthMonth: 1,
        birthDay: 9,
        allergies: ['peanuts'],
        consent: true,
      },
    })
  }
  // Sold at the till, so the money is in the books.
  await owner.call(paymentsApi.sellValue, {
    branchId,
    body: {
      paymentId: crypto.randomUUID(),
      kind: 'gift_card',
      amountFils: 25_000,
      method: 'card',
      label: 'Birthday gift',
    },
  })
  await owner.call(guestsApi.issueValue, {
    body: {
      kind: 'store_credit',
      amount: 6_000,
      guestId: guests.find((g) => g.name === 'Emma Wilson')?.id ?? null,
      reason: 'Cold pasta on Thursday',
    },
  })
}
