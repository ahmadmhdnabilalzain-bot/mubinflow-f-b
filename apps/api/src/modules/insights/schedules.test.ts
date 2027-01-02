import { inflateRawSync } from 'node:zlib'
import { identityApi, insightsApi, noticesApi, paymentsApi, purchasingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { testMail } from '../../platform/mail/sender.ts'
import { deliverNotices } from '../../platform/notices/send.ts'
import { lastWholePeriod } from './domain/schedule.ts'

/** The files of a zip, read the way any zip reader does: from the directory at the end. */
function unzip(data: Buffer): Record<string, string> {
  const end = data.length - 22
  expect(data.readUInt32LE(end)).toBe(0x06054b50)
  let at = data.readUInt32LE(end + 16)
  const files: Record<string, string> = {}
  for (let i = 0; i < data.readUInt16LE(end + 10); i++) {
    const size = data.readUInt32LE(at + 20)
    const nameLength = data.readUInt16LE(at + 28)
    const local = data.readUInt32LE(at + 42)
    const name = data.subarray(at + 46, at + 46 + nameLength).toString()
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
    files[name] = inflateRawSync(data.subarray(start, start + size)).toString()
    at += 46 + nameLength
  }
  return files
}

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  await company.owner.call(purchasingApi.saveSending, {
    body: { provider: 'test', fromAddress: 'reports@example.com' },
  })
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
  const order = await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 2_000 }])
  const due = (await company.owner.call(paymentsApi.check, { params: { id: order.checkId } })).cashDueFils
  await company.owner.call(paymentsApi.pay, {
    params: { id: order.checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: due },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

const morning = async () => {
  await t.app.worker.runDueSchedules()
  await t.drainEvents()
  await deliverNotices(t.app.services)
}

describe('which days a schedule covers', () => {
  it('is always the last whole one', () => {
    // Friday 1 January 2027.
    expect(lastWholePeriod('day', '2027-01-01')).toEqual({ from: '2026-12-31', to: '2026-12-31' })
    expect(lastWholePeriod('week', '2027-01-01')).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(lastWholePeriod('week', '2027-01-04')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(lastWholePeriod('month', '2027-01-01')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })
})

describe('a scheduled report', () => {
  it('is mailed as Excel with a link that needs signing in, once', async () => {
    const me = await company.owner.call(identityApi.me)
    await company.owner.call(insightsApi.saveSchedule, {
      params: { id: newId() },
      body: { report: 'days', branchId: null, compare: 'none', every: 'day', userIds: [me.user.id] },
    })
    testMail.length = 0
    // The next morning.
    t.clock.set('2027-01-02T04:00:00Z')
    await morning()
    await morning()
    // The day's summary goes out the same morning, by itself.
    const reports = testMail.filter((m) => m.attachments)
    expect(reports).toHaveLength(1)
    const [mail] = reports
    expect(mail?.subject).toContain('A scheduled report is ready')
    expect(mail?.text).toContain('By day, 2027-01-01 to 2027-01-01.')
    expect(mail?.text).toContain('/reports/days?from=2027-01-01&to=2027-01-01')
    const [attachment] = mail?.attachments ?? []
    expect(attachment?.filename).toBe('days-2027-01-01-2027-01-01.xlsx')
    const files = unzip(Buffer.from(attachment?.contentBase64 ?? '', 'base64'))
    expect(files['xl/workbook.xml']).toContain('name="By day"')
    expect(files['xl/worksheets/sheet1.xml']).toContain('>Total<')
    expect(files['xl/worksheets/sheet1.xml']).toContain('<v>85.71</v>')
    // The file itself opens only for somebody signed in with the right.
    const notice = (await company.owner.call(identityApi.listNotifications, { query: {} })).items.find(
      (n) => n.kind === 'insights.report_ready',
    )
    const url = `/api/files/${notice?.params.fileId}`
    expect((await t.app.http.inject({ url })).statusCode).toBe(404)
  })

  it('goes only to people who could open it on the screen', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(
      company.owner.call(insightsApi.saveSchedule, {
        params: { id: newId() },
        body: { report: 'days', branchId: null, compare: 'none', every: 'day', userIds: [waiter.userId] },
      }),
    ).rejects.toMatchObject({ code: 'recipient_not_allowed' })
    await expect(waiter.call(insightsApi.schedules)).rejects.toMatchObject({ status: 403 })
  })

  it('leaves out what the receiver may not see', async () => {
    const role = await company.owner.call(identityApi.saveRole, {
      params: { id: newId() },
      body: { name: 'Floor lead', permissions: ['insights.view'] },
    })
    const lead = await company.owner.call(identityApi.createUser, {
      body: {
        name: 'Lead',
        email: 'lead@example.com',
        password: 'correct horse battery',
        roles: [{ branchId: null, builtinRole: null, roleId: role.id }],
      },
    })
    await company.owner.call(insightsApi.saveSchedule, {
      params: { id: newId() },
      body: { report: 'profit_dishes', branchId: null, compare: 'none', every: 'day', userIds: [lead.id] },
    })
    testMail.length = 0
    t.clock.set('2027-01-03T04:00:00Z')
    await morning()
    expect(testMail.filter((m) => m.attachments).map((m) => m.to)).not.toContain('lead@example.com')
    expect((await company.owner.call(noticesApi.mine)).mailConnected).toBe(true)
  })

  it('stops when removed', async () => {
    const { schedules } = await company.owner.call(insightsApi.schedules)
    for (const s of schedules) await company.owner.call(insightsApi.removeSchedule, { params: { id: s.id } })
    testMail.length = 0
    t.clock.set('2027-01-04T04:00:00Z')
    await morning()
    expect(testMail.filter((m) => m.attachments)).toEqual([])
  })
})
