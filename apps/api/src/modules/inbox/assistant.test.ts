import { inboxApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { twilioSignature } from './infrastructure/voice/services/twilio.ts'

/** The assistant on the telephone, called as the telephone service calls it. */

let t: TestApp
let company: TestCompany
let path = ''
let sid = 0
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await seedTables(t, company)
  await company.owner.call(inboxApi.saveAssistant, {
    body: { provider: 'twilio', handoverPhone: '050 111 2222', fields: { authToken: 'secret-token' } },
  })
  const settings = await company.owner.call(inboxApi.assistant)
  path = new URL(settings.address as string).pathname
  sid += 1
})

async function turn(
  said: { speech?: string; digit?: string },
  token = 'secret-token',
  from = '+971501234567',
) {
  const params = new URLSearchParams({ CallSid: `CA${sid}`, From: from })
  if (said.speech) params.set('SpeechResult', said.speech)
  if (said.digit) params.set('Digits', said.digit)
  const address = `${t.app.services.guestUrl()}${path}`
  const response = await t.app.http.inject({
    method: 'POST',
    url: path,
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': twilioSignature(token, address, params),
    },
    payload: params.toString(),
  })
  return { status: response.statusCode, body: response.body }
}
const bookings = () => company.owner.call(reservationsApi.day, { query: { date: '2027-01-01' } })

describe('the assistant on the telephone', () => {
  it('believes only the venue’s telephone service and never shows the key', async () => {
    expect((await turn({}, 'wrong')).status).toBe(401)
    const settings = await company.owner.call(inboxApi.assistant)
    expect(JSON.stringify(settings)).not.toContain('secret-token')
    expect(settings).toMatchObject({
      provider: 'twilio',
      handoverPhone: '+971501112222',
      saved: ['authToken'],
    })
  })

  it('says a call is recorded where recordings are kept, and not otherwise', async () => {
    expect((await turn({})).body).not.toContain('This call is recorded')
    await company.owner.call(inboxApi.saveSettings, {
      body: { ...(await company.owner.call(inboxApi.settings)), keepRecordings: true },
    })
    sid += 1
    const hello = await turn({})
    expect(hello.body).toContain('This call is recorded')
    expect(hello.body).toContain('هذه المكالمة مسجلة')
  })

  it('says it is a machine, then takes a booking by day, people, time and yes', async () => {
    const hello = await turn({})
    expect(hello.body).toContain('automated assistant, not a person')
    expect(hello.body).toContain('مساعد آلي')
    await turn({ digit: '2' })
    await turn({ speech: 'I want to book a table' })
    await turn({ speech: 'today' })
    const times = await turn({ speech: 'two people' })
    expect(times.body).toContain('For example')
    const confirm = await turn({ speech: '8 p.m.' })
    expect(confirm.body).toContain('20:00')
    const done = await turn({ speech: 'yes' })
    expect(done.body).toContain('Your table is booked')
    expect(done.body).toContain('<Hangup/>')
    const day = await bookings()
    expect(day.reservations).toEqual([
      expect.objectContaining({ partySize: 2, source: 'phone', phone: '+971501234567' }),
    ])
  })

  it('passes to a person when asked, on an allergy, and when it does not understand twice', async () => {
    const passed = /<Dial>\+971501112222<\/Dial>/
    await turn({})
    expect((await turn({ digit: '0' })).body).toMatch(passed)

    sid += 1
    await turn({})
    await turn({ digit: '2' })
    const allergy = await turn({ speech: 'does the hummus have sesame?' })
    expect(allergy.body).toContain('cannot answer questions about allergies')
    expect(allergy.body).toMatch(passed)

    sid += 1
    await turn({})
    await turn({ digit: '2' })
    expect((await turn({ speech: 'what time do you close' })).body).toContain('did not quite understand')
    expect((await turn({ speech: 'and parking?' })).body).toMatch(passed)

    sid += 1
    await turn({})
    await turn({ digit: '1' })
    await turn({ speech: 'حجز' })
    await turn({ speech: 'اليوم' })
    await turn({ speech: 'عندي حساسية من المكسرات' }).then((r) => expect(r.body).toMatch(passed))
    expect((await bookings()).reservations).toEqual([])
    const threads = await company.owner.call(inboxApi.threads, { query: {} })
    expect(threads.items.length).toBeGreaterThan(0)
  })
})
