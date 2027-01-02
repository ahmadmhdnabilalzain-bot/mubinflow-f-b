import {
  complianceApi,
  type DocumentKind,
  floorApi,
  identityApi,
  type Job,
  ledgerApi,
  peopleApi,
} from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import type { Client } from '../platform/local-client.ts'
import type { DemoVenue } from './venue.ts'

type Role = 'manager' | 'cashier' | 'waiter' | 'kitchen' | 'host'

/** Pay per month in dirhams: basic, housing, transport. */
const TEAM: {
  name: string
  nameAr: string
  job: Job
  role?: Role
  pin?: string
  pay: [number, number, number]
  from: string
  to: string
  restDay: number
}[] = [
  {
    name: 'Omar Haddad',
    nameAr: 'عمر حداد',
    job: 'manager',
    role: 'manager',
    pin: '1111',
    pay: [7_500, 3_000, 1_000],
    from: '12:00',
    to: '21:00',
    restDay: 2,
  },
  {
    name: 'Maria Santos',
    nameAr: 'ماريا سانتوس',
    job: 'cashier',
    role: 'cashier',
    pin: '2222',
    pay: [2_800, 900, 300],
    from: '14:00',
    to: '23:00',
    restDay: 1,
  },
  {
    name: 'Rahul Nair',
    nameAr: 'راهول ناير',
    job: 'waiter',
    role: 'waiter',
    pin: '3333',
    pay: [2_200, 700, 300],
    from: '15:00',
    to: '00:00',
    restDay: 3,
  },
  {
    name: 'Grace Wanjiru',
    nameAr: 'غريس وانجيرو',
    job: 'waiter',
    role: 'waiter',
    pin: '4444',
    pay: [2_200, 700, 300],
    from: '11:00',
    to: '20:00',
    restDay: 4,
  },
  {
    name: 'Youssef Amin',
    nameAr: 'يوسف أمين',
    job: 'waiter',
    role: 'waiter',
    pin: '5555',
    pay: [2_400, 700, 300],
    from: '16:00',
    to: '01:00',
    restDay: 2,
  },
  {
    name: 'Lina Khoury',
    nameAr: 'لينا خوري',
    job: 'host',
    role: 'host',
    pin: '6666',
    pay: [3_000, 900, 300],
    from: '17:00',
    to: '23:30',
    restDay: 1,
  },
  {
    name: 'Samir Fares',
    nameAr: 'سمير فارس',
    job: 'chef',
    role: 'kitchen',
    pin: '7777',
    pay: [6_500, 2_500, 800],
    from: '13:00',
    to: '22:00',
    restDay: 0,
  },
  {
    name: 'Arjun Thapa',
    nameAr: 'أرجون ثابا',
    job: 'cook',
    pay: [2_600, 800, 300],
    from: '10:00',
    to: '19:00',
    restDay: 3,
  },
  {
    name: 'Hassan Ali',
    nameAr: 'حسن علي',
    job: 'cook',
    pay: [2_600, 800, 300],
    from: '15:00',
    to: '00:00',
    restDay: 1,
  },
  {
    name: 'Nimal Perera',
    nameAr: 'نيمال بيريرا',
    job: 'barista',
    pay: [2_500, 800, 300],
    from: '08:00',
    to: '17:00',
    restDay: 5,
  },
  {
    name: 'Karim Mansour',
    nameAr: 'كريم منصور',
    job: 'shisha',
    pay: [2_400, 800, 300],
    from: '17:00',
    to: '02:00',
    restDay: 2,
  },
  {
    name: 'Sunita Rai',
    nameAr: 'سونيتا راي',
    job: 'cleaner',
    pay: [1_800, 600, 300],
    from: '09:00',
    to: '18:00',
    restDay: 6,
  },
]

/** Somebody who signs in on the shared screens with a PIN. */
export interface DemoPerson {
  userId: string
  name: string
  role: Role
  pin: string
}

/** Somebody who clocks in and out at their planned times. */
export interface DemoClocker extends DemoPerson {
  from: string
  to: string
  restDay: number
}

export interface DemoTeam {
  people: DemoPerson[]
  staffIds: string[]
  clockers: DemoClocker[]
}

export async function hireTeam(venue: DemoVenue, today: string): Promise<DemoTeam> {
  const { owner, branchId } = venue
  const people: DemoPerson[] = []
  const staffIds: string[] = []
  const clockers: DemoClocker[] = []
  for (const [i, person] of TEAM.entries()) {
    const id = newId()
    const startDate = addDays(today, -400 - i * 37)
    // Those who do not serve or cook at a till still clock at the staff door.
    const role = person.role ?? 'kitchen'
    const pin = person.pin ?? String(8000 + i)
    const user = await owner.call(identityApi.createUser, {
      body: {
        name: person.name,
        nameAr: person.nameAr,
        pin,
        roles: [{ branchId, builtinRole: role, roleId: null }],
      },
    })
    const userId = user.id
    // Only these take orders in the story.
    if (person.role) people.push({ userId, name: person.name, role, pin })
    clockers.push({
      userId,
      name: person.name,
      role,
      pin,
      from: person.from,
      to: person.to,
      restDay: person.restDay,
    })
    await owner.call(peopleApi.saveStaff, {
      params: { id },
      body: {
        name: person.name,
        nameAr: person.nameAr,
        userId,
        job: person.job,
        homeBranchId: branchId,
        branchIds: [branchId],
        startDate,
        restDay: person.restDay,
        shiftWorker: true,
        nationality: 'other',
      },
    })
    const [basic, housing, transport] = person.pay
    await owner.call(peopleApi.addPay, {
      params: { id },
      body: {
        fromDate: startDate,
        basicFils: basic * 100,
        housingFils: housing * 100,
        transportFils: transport * 100,
      },
    })
    // Two papers run out soon and one has, so the reminders have something to say.
    const papers: [DocumentKind, number][] = [
      ['visa', i === 4 ? 21 : 200 + i * 31],
      ['health_card', i === 7 ? -3 : i === 10 ? 12 : 90 + i * 17],
    ]
    for (const [kind, days] of papers) {
      await owner.call(peopleApi.saveDocument, {
        params: { id: newId() },
        body: { staffId: id, kind, expiresOn: addDays(today, days) },
      })
    }
    staffIds.push(id)
  }
  await owner.call(peopleApi.saveChecklist, {
    params: { id: newId() },
    body: {
      name: 'Front of house',
      nameAr: 'الصالة',
      moment: 'opening',
      items: [
        { id: newId(), title: 'Fridge temperatures written down', titleAr: 'تسجيل حرارة الثلاجات' },
        { id: newId(), title: 'Tables and menus wiped', titleAr: 'تنظيف الطاولات والقوائم' },
        { id: newId(), title: 'Card machine has paper', titleAr: 'جهاز البطاقات فيه ورق' },
      ],
    },
  })
  // The manager and the chef are certified, most of the team did the basic course.
  const course = (kind: 'person_in_charge' | 'basic_food_safety', who: string[], months: number) =>
    owner.call(peopleApi.recordTraining, {
      body: {
        course: kind,
        provider: 'Emirates Food Safety Academy',
        completedOn: addDays(today, -200),
        expiresOn: addDays(today, months * 30 - 200),
        staffIds: who,
      },
    })
  await course('person_in_charge', [staffIds[0], staffIds[6]] as string[], 60)
  await course('basic_food_safety', staffIds.slice(1, 10), 36)
  return { people, staffIds, clockers }
}

/** How far back the story keeps attendance: enough for the reports, without weighing the demo down. */
export const ATTENDANCE_DAYS = 14

/** The three weeks before this one, this week and the next, as the manager has planned them. */
export async function planRota(venue: DemoVenue, team: DemoTeam, today: string): Promise<void> {
  const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
  const monday = addDays(today, -((weekday(today) + 6) % 7))
  const first = addDays(monday, -14)
  for (const [i, person] of TEAM.entries()) {
    for (let d = 0; d < 28; d++) {
      const day = addDays(first, d)
      if (weekday(day) === person.restDay) continue
      // One shift next week still looks for somebody.
      const open = d === 25 && person.job === 'waiter' && person.pin === '3333'
      await venue.owner.call(peopleApi.saveShift, {
        params: { id: newId() },
        body: {
          staffId: open ? null : (team.staffIds[i] ?? null),
          day,
          from: person.from,
          to: person.to,
          job: person.job,
        },
      })
    }
  }
  for (const back of [-14, -7, 0]) {
    await venue.owner.call(peopleApi.publishWeek, { body: { week: addDays(monday, back) } })
  }
  await venue.owner.call(peopleApi.addLeave, {
    body: {
      staffId: team.staffIds[9] ?? '',
      kind: 'annual',
      from: addDays(today, 30),
      to: addDays(today, 43),
    },
  })
}

export async function setUpFloor({ owner }: DemoVenue): Promise<void> {
  await owner.call(floorApi.quickSetup, {
    body: {
      areas: [
        { name: 'Main hall', nameAr: 'الصالة', count: 10, seats: 4 },
        { name: 'Terrace', nameAr: 'التراس', count: 6, seats: 4 },
        { name: 'Window', nameAr: 'عند النافذة', count: 6, seats: 2 },
      ],
    },
  })
  const tables = await owner.call(floorApi.listTables)
  for (const [name, part] of [
    ['Hall', tables.slice(0, 10)],
    ['Terrace and window', tables.slice(10)],
  ] as const) {
    await owner.call(floorApi.saveSection, {
      params: { id: newId() },
      body: { name, tableIds: part.map((t) => t.id) },
    })
  }
}

/**
 * The team's own days: last night handed over, a newcomer on the first shift, and what their papers and licences cost.
 */
export async function teamLife(
  venue: DemoVenue,
  team: DemoTeam,
  today: string,
  signedIn: (person: DemoPerson) => Promise<Client>,
): Promise<void> {
  const { owner, branchId } = venue
  const [manager, cashier, waiter] = team.people as [DemoPerson, DemoPerson, DemoPerson]
  const earlier = newId()
  await (await signedIn(waiter)).call(peopleApi.writeHandover, {
    body: {
      id: earlier,
      broke: 'The ice machine by the bar stops after an hour. The technician comes on Sunday.',
      ranOut: 'Oat milk and the lamb chops.',
      unhappy: 'Table 12 waited a long time for mains. The dessert was on us.',
    },
  })
  await (await signedIn(cashier)).call(peopleApi.signHandover, { params: { id: earlier } })
  await (await signedIn(cashier)).call(peopleApi.writeHandover, {
    body: {
      id: newId(),
      broke: 'Card machine 2 has a loose cable.',
      other: 'Float counted twice, it is right.',
    },
  })

  const pin = '5151'
  const user = await owner.call(identityApi.createUser, {
    body: {
      name: 'Nima Rai',
      nameAr: 'نيما راي',
      pin,
      roles: [{ branchId, builtinRole: 'waiter', roleId: null }],
    },
  })
  const staffId = newId()
  await owner.call(peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name: 'Nima Rai',
      nameAr: 'نيما راي',
      userId: user.id,
      job: 'waiter',
      homeBranchId: branchId,
      branchIds: [branchId],
      startDate: addDays(today, -1),
      nationality: 'other',
    },
  })
  await owner.call(peopleApi.addPay, {
    params: { id: staffId },
    body: { fromDate: addDays(today, -1), basicFils: 200_000, housingFils: 60_000 },
  })
  const firstDay = newId()
  await (await signedIn(manager)).call(peopleApi.startFirstDay, { body: { id: firstDay, staffId } })
  const newcomer = await signedIn({ userId: user.id, name: 'Nima Rai', role: 'waiter', pin })
  for (const task of ['safety', 'hygiene'] as const) {
    await newcomer.call(peopleApi.tickFirstDay, { params: { id: firstDay }, body: { task } })
  }

  await owner.call(peopleApi.saveStaffCostPrices, {
    body: {
      visa: 550_000,
      labour_card: 150_000,
      emirates_id: 37_000,
      health_card: 16_000,
      health_insurance: 90_000,
      food_training: null,
      ticket: 180_000,
    },
  })
  const renewals = await owner.call(ledgerApi.renewals)
  for (const row of renewals.filter((r) => r.source === 'licence').slice(0, 3)) {
    await owner.call(complianceApi.saveRenewalCost, {
      params: { id: row.itemId as string },
      body: { costFils: 250_000 },
    })
  }
}

/** A message from the manager, read by some of the team. */
export async function announce(
  venue: DemoVenue,
  team: DemoTeam,
  reader: (person: DemoPerson, announcementId: string) => Promise<void>,
): Promise<void> {
  const id = newId()
  await venue.owner.call(peopleApi.publishAnnouncement, {
    params: { id },
    body: {
      texts: [
        {
          lang: 'en',
          title: 'New winter menu from Sunday',
          body: 'Tasting at 14:00 on Saturday. Please come if you are on the floor.',
        },
        {
          lang: 'ar',
          title: 'قائمة الشتاء الجديدة من يوم الأحد',
          body: 'تذوّق الأطباق يوم السبت الساعة 14:00. نرجو حضور فريق الصالة.',
        },
      ],
    },
  })
  for (const person of team.people.slice(0, 3)) await reader(person, id)
}
