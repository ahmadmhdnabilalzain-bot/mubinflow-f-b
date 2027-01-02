import {
  guestAccountApi as api,
  floorApi,
  guestsApi,
  publicPageApi,
  reservationsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
let company: TestCompany
let other: TestCompany
const PHONE = '0501234567'
const slug = 'first-venue'
const second = 'second-venue'

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  other = await t.company()
  for (const [who, name] of [
    [company, slug],
    [other, second],
  ] as const) {
    await who.owner.call(publicPageApi.save, {
      params: { branchId: who.branchId },
      body: { slug: name, published: true, content: {} },
    })
    await who.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 8, seats: 4 }] } })
    const rules = await who.owner.call(reservationsApi.getRules)
    await who.owner.call(reservationsApi.saveRules, { body: { ...rules, online: true } })
  }
})
afterAll(() => t.close())

const guest = () => t.anonymous()
const ask = (phone = PHONE, on = slug) =>
  guest().call(api.sendCode, { params: { slug: on }, body: { phone, language: 'en' } })
const enter = (attempt: string, code: string, on = slug) =>
  guest().call(api.signIn, { params: { slug: on }, body: { attempt, code, name: 'Mona' } })
async function signedIn(phone = PHONE) {
  const { attempt, testCode } = await ask(phone)
  const { session } = await enter(attempt, testCode ?? '')
  if (!session) throw new Error('Did not sign in')
  return session
}
const read = (session: string, on = slug) =>
  guest().call(api.read, { params: { slug: on }, body: { session } })
const book = async (phone: string) => {
  const open = await guest().call(reservationsApi.venue, { params: { branchId: company.branchId } })
  const times = await guest().call(reservationsApi.onlineTimes, {
    params: { branchId: company.branchId },
    query: { date: open.lastDate, partySize: 2 },
  })
  return guest().call(reservationsApi.onlineBook, {
    params: { branchId: company.branchId },
    body: {
      date: open.lastDate,
      time: times[0]?.time ?? '',
      partySize: 2,
      name: 'Mona',
      phone,
      language: 'en',
      requestKey: newId(),
    },
  })
}

describe('a guest’s own account', () => {
  it('opens with the code, and shows the bookings of that number only', async () => {
    const mine = await book(PHONE)
    await book('0507654321')
    await t.drainEvents()
    const account = await read(await signedIn())
    expect(account).toMatchObject({ name: 'Mona', phone: '+971501234567' })
    expect(account.bookings.map((b) => b.manageToken)).toEqual([mine.token])
  })

  it('stays shut for a wrong code, and for the right one after five wrong ones', async () => {
    t.clock.advance({ hours: 2 })
    const { attempt, testCode = '' } = await ask()
    const wrong = testCode === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) expect(await enter(attempt, wrong)).toEqual({ session: null })
    expect(await enter(attempt, testCode)).toEqual({ session: null })
  })

  it('takes a code once, and not after ten minutes', async () => {
    t.clock.advance({ hours: 2 })
    const first = await ask()
    expect((await enter(first.attempt, first.testCode ?? '')).session).not.toBeNull()
    expect(await enter(first.attempt, first.testCode ?? '')).toEqual({ session: null })
    const late = await ask()
    t.clock.advance({ minutes: 11 })
    expect(await enter(late.attempt, late.testCode ?? '')).toEqual({ session: null })
  })

  it('sends three codes an hour to one number', async () => {
    t.clock.advance({ hours: 2 })
    for (let i = 0; i < 3; i++) await ask()
    await expect(ask()).rejects.toMatchObject({ code: 'code_too_often' })
  })

  it('belongs to one company, and a code of one opens nothing at another', async () => {
    t.clock.advance({ hours: 2 })
    const session = await signedIn()
    await expect(read(session, second)).rejects.toMatchObject({ code: 'guest_signed_out' })
    const { attempt, testCode } = await ask()
    expect(await enter(attempt, testCode ?? '', second)).toEqual({ session: null })
    await expect(read(`${session}x`)).rejects.toMatchObject({ code: 'guest_signed_out' })
  })

  it('changes the name the venue sees, and signs out here or everywhere', async () => {
    t.clock.advance({ hours: 2 })
    const [here, there] = [await signedIn(), await signedIn()]
    await guest().call(api.save, {
      params: { slug },
      body: { session: here, name: 'Mona K', language: 'ar' },
    })
    expect(await read(there)).toMatchObject({ name: 'Mona K', language: 'ar' })
    await guest().call(api.signOut, { params: { slug }, body: { session: here, everywhere: false } })
    await expect(read(here)).rejects.toMatchObject({ code: 'guest_signed_out' })
    await read(there)
    const third = await signedIn()
    await guest().call(api.signOut, { params: { slug }, body: { session: third, everywhere: true } })
    await expect(read(there)).rejects.toMatchObject({ code: 'guest_signed_out' })
  })

  it('hands the guest their data, and forgets them when nothing is left open', async () => {
    t.clock.advance({ hours: 2 })
    const session = await signedIn('0509998877')
    const booked = await book('0509998877')
    await t.drainEvents()
    const data = await guest().call(api.download, { params: { slug }, body: { session } })
    expect(data).toMatchObject({ profile: { name: 'Mona' }, bookings: [{ partySize: 2 }] })
    expect(JSON.stringify(data)).not.toContain(booked.token)
    const erase = () => guest().call(api.erase, { params: { slug }, body: { session } })
    await expect(erase()).rejects.toMatchObject({ code: 'booking_coming' })
    await guest().call(reservationsApi.myCancel, { params: { token: booked.token } })
    await t.drainEvents()
    await erase()
    await t.drainEvents()
    await expect(read(session)).rejects.toMatchObject({ code: 'guest_signed_out' })
    const left = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('reservations.reservation')
        .select(['name', 'phone', 'guestId'])
        .where('id', '=', booked.token.split('.')[0] ?? '')
        .executeTakeFirstOrThrow(),
    )
    expect(left).toEqual({ name: '—', phone: null, guestId: null })
  })

  it('keeps allergies only with the guest’s yes, and shows them to the venue', async () => {
    t.clock.advance({ hours: 2 })
    const session = await signedIn('0503332211')
    const say = (allergies: ('peanuts' | 'milk')[], consent: boolean) =>
      guest().call(api.allergies, { params: { slug }, body: { session, allergies, consent } })
    await expect(say(['peanuts'], false)).rejects.toMatchObject({ code: 'allergy_consent_needed' })
    expect((await read(session)).allergies).toEqual([])
    await say(['peanuts', 'milk'], true)
    expect((await read(session)).allergies.sort()).toEqual(['milk', 'peanuts'])
    const found = await company.owner.call(guestsApi.lookup, { query: { q: '0503332211' } })
    expect(found[0]?.allergies.map((a) => a.allergen).sort()).toEqual(['milk', 'peanuts'])
    await say([], false)
    expect((await read(session)).allergies).toEqual([])
  })

  it('fills in the booking page and shop of its own company only', async () => {
    t.clock.advance({ hours: 2 })
    const session = await signedIn('0503332255')
    await guest().call(api.allergies, {
      params: { slug },
      body: { session, allergies: ['milk'], consent: true },
    })
    const at = (branchId: string, token = session) =>
      guest().call(api.prefill, { params: { branchId }, body: { session: token } })
    expect(await at(company.branchId)).toEqual({
      name: 'Mona',
      phone: '+971503332255',
      allergies: ['milk'],
      needs: [],
    })
    await expect(at(other.branchId)).rejects.toMatchObject({ status: 404 })
    await expect(at(company.branchId, `${session}x`)).rejects.toMatchObject({ code: 'guest_signed_out' })
    await expect(at(company.branchId, 'nonsense')).rejects.toMatchObject({ code: 'guest_signed_out' })
  })
})
