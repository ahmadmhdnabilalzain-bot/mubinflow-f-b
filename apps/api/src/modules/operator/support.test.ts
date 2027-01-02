import * as contracts from '@mubinflow/contracts'
import {
  customersApi,
  identityApi,
  operatorStaffApi,
  peopleApi,
  purchasingApi,
  supportAccessApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { operatorOwner, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'
import { withSystem } from '../../platform/db.ts'

let t: TestApp
let seller: StaffClient
let support: StaffClient
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  support = await staffWith(t, seller, 'support')
  company = await t.company()
  await t.drainEvents()
})
afterAll(() => t.close())

const enter = async (staff = support) => {
  const session = await staff.call(customersApi.enterAccount, { params: { id: company.companyId } })
  return new Client(t.app, { token: session.token, branchId: company.branchId })
}
const allow = () =>
  company.owner.call(supportAccessApi.allowSupport, { body: { hours: 8, reason: 'Printer' } })

describe('support access', () => {
  it('is closed until the customer opens it, and only for support', async () => {
    await expect(enter()).rejects.toMatchObject({ code: 'no_support_access' })
    const sales = await staffWith(t, seller, 'sales')
    await allow()
    await expect(enter(sales)).rejects.toMatchObject({ status: 403 })
  })

  it('lets support look and never change, and shows the customer what was looked at', async () => {
    const grant = await allow()
    const inside = await enter()
    const me = await inside.call(identityApi.me)
    expect(me.user.name).toMatch(/^MubinFlow support: support/)
    expect(me.company.id).toBe(company.companyId)
    await expect(inside.call(purchasingApi.suppliers)).resolves.toEqual([])
    // With the customer's permission support sees how the server and its hardware are doing.
    await expect(inside.call(contracts.upkeepApi.health)).resolves.toHaveProperty('checks')
    await expect(inside.call(contracts.upkeepApi.supportBundle)).resolves.toHaveProperty('madeAt')
    // Nor the private link of a guest's booking, which would still open after support has left.
    await expect(
      inside.call(contracts.reservationsApi.guestLink, { params: { id: crypto.randomUUID() } }),
    ).rejects.toMatchObject({ status: 403 })

    // Nothing that changes anything answers, whatever the module.
    const writes = Object.values(contracts as Record<string, unknown>)
      .filter((group): group is Record<string, unknown> => typeof group === 'object' && group !== null)
      .flatMap((group) => Object.values(group))
      .filter(
        (e): e is contracts.Endpoint => typeof e === 'object' && e !== null && 'method' in e && 'access' in e,
      )
      .filter((e) => e.method !== 'GET' && !['public', 'operator', 'guest', 'device'].includes(e.access))
      .filter((e) => e.path !== '/identity/logout')
      // The one thing support may send: a question that does nothing until the venue says yes. Tested below.
      .filter((e) => e !== contracts.upkeepApi.askHelp)
    expect(writes.length).toBeGreaterThan(100)
    const allowed: string[] = []
    for (const endpoint of writes) {
      const params = Object.fromEntries(
        [...endpoint.path.matchAll(/:(\w+)/g)].map(([, name = '']) => [name, crypto.randomUUID()]),
      )
      const result = await inside.call(endpoint, { params, body: {} as never }).then(
        () => 'done',
        (error: { code?: string }) => error.code,
      )
      if (result !== 'support_read_only') allowed.push(`${endpoint.method} ${endpoint.path}: ${result}`)
    }
    expect(allowed).toEqual([])

    // Nor an upload.
    const upload = await t.app.http.inject({
      method: 'POST',
      url: '/api/files',
      headers: { authorization: `Bearer ${inside.token}` },
    })
    expect(upload.statusCode).toBe(403)

    const seen = await company.owner.call(supportAccessApi.supportAccess)
    expect(seen.views.map((v) => v.path).sort()).toEqual([
      '/purchasing/suppliers',
      '/upkeep/health',
      '/upkeep/support-bundle',
    ])
    expect(seen.views[0]?.staffName).toMatch(/support/)
    expect(seen.grants.find((g) => g.id === grant.id)).toMatchObject({ active: true, reason: 'Printer' })
  })

  it('presses restart and test print only after the venue says yes, each time, and both sides write it down', async () => {
    await allow()
    const inside = await enter()
    const screen = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Pass', kind: 'kitchen' },
    })
    const device = new Client(t.app)
    await device.call(identityApi.pairDevice, { body: { code: screen.pairingCode } })
    const printer = await company.owner.call(contracts.devicesApi.addPeripheral, {
      body: { kind: 'printer', name: 'Grill', connection: 'test' },
    })
    const { asSupport, targets } = await inside.call(contracts.upkeepApi.helpTargets)
    expect(asSupport).toBe(true)
    expect(targets).toEqual([
      { kind: 'restart_screen', id: screen.device.id, name: 'Pass' },
      { kind: 'test_print', id: printer.id, name: 'Grill' },
    ])
    const ask = () =>
      inside.call(contracts.upkeepApi.askHelp, { body: { kind: 'test_print', targetId: printer.id } })
    const pending = () => company.owner.call(contracts.upkeepApi.pendingHelp)
    const pages = async () =>
      (await company.owner.call(contracts.devicesApi.jobs, { query: { show: 'recent' } })).length

    await ask()
    expect(await pages()).toBe(0)
    const [asked] = await pending()
    expect(asked).toMatchObject({
      kind: 'test_print',
      targetName: 'Grill',
      askedBy: expect.stringContaining('support'),
    })
    const answer = (client: Client, allow: boolean) =>
      client.call(contracts.upkeepApi.answerHelp, { params: { id: asked?.id ?? '' }, body: { allow } })
    // Support cannot say yes to itself.
    await expect(answer(inside, true)).rejects.toMatchObject({ code: 'support_read_only' })
    await answer(company.owner, true)
    expect(await pages()).toBe(1)
    await expect(answer(company.owner, true)).rejects.toMatchObject({ code: 'help_gone' })

    // A no presses nothing, and a question left unanswered runs out.
    await ask()
    const [second] = await pending()
    await company.owner.call(contracts.upkeepApi.answerHelp, {
      params: { id: second?.id ?? '' },
      body: { allow: false },
    })
    await ask()
    t.clock.advance({ minutes: 6 })
    expect(await pending()).toEqual([])
    expect(await pages()).toBe(1)
    // Nobody but support asks, and only for what is on the list.
    await expect(
      company.owner.call(contracts.upkeepApi.askHelp, { body: { kind: 'test_print', targetId: printer.id } }),
    ).rejects.toMatchObject({ code: 'support_only' })
    await expect(
      inside.call(contracts.upkeepApi.askHelp, { body: { kind: 'test_print', targetId: screen.device.id } }),
    ).rejects.toMatchObject({ code: 'not_found' })

    const venue = await company.owner.call(identityApi.listAudit, { query: {} })
    const actions = venue.items.map((a) => a.action)
    for (const action of ['upkeep.help_asked', 'upkeep.help_allowed', 'upkeep.help_refused']) {
      expect(actions).toContain(action)
    }
    const theirs = await withSystem(t.app.services.db, (tx) =>
      tx
        .selectFrom('operator.log')
        .select('action')
        .where('aboutCompanyId', '=', company.companyId)
        .execute(),
    )
    expect(theirs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['help_asked', 'help_allowed', 'help_refused']),
    )
  })

  it('never shows health notes, pay, identity documents or an export', async () => {
    await allow()
    const inside = await enter()
    const me = await inside.call(identityApi.me)
    for (const permission of ['guests.health', 'guests.export', 'people.view_pay', 'people.manage_staff']) {
      expect(me.permissions).not.toContain(permission)
    }
    await expect(inside.call(peopleApi.listPayrolls)).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('gives support no way to the console, and no console session a way into the account', async () => {
    await allow()
    const inside = await enter()
    await expect(inside.call(operatorStaffApi.operatorMe)).rejects.toMatchObject({ status: 401 })
    await expect(support.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
  })

  it('ends at once when the customer says so, and by itself when the time is up', async () => {
    const first = await allow()
    const grants = await company.owner.call(supportAccessApi.supportAccess)
    for (const g of grants.grants.filter((x) => x.active && x.id !== first.id)) {
      await company.owner.call(supportAccessApi.endSupport, { params: { id: g.id } })
    }
    const inside = await enter()
    await inside.call(identityApi.me)
    await company.owner.call(supportAccessApi.endSupport, { params: { id: first.id } })
    await expect(inside.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    await expect(enter()).rejects.toMatchObject({ code: 'no_support_access' })

    await company.owner.call(supportAccessApi.allowSupport, { body: { hours: 1 } })
    const again = await enter()
    t.clock.advance({ minutes: 61 })
    await expect(again.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
  })

  it('is the customer’s to give: not a cashier’s, and not for another company', async () => {
    const cashier = await t.person(company, 'cashier')
    await expect(cashier.call(supportAccessApi.allowSupport, { body: { hours: 1 } })).rejects.toMatchObject({
      code: 'forbidden',
    })
    const other = await t.company()
    const grant = await allow()
    await expect(
      other.owner.call(supportAccessApi.endSupport, { params: { id: grant.id } }),
    ).rejects.toMatchObject({ status: 404 })
    const inside = await enter()
    const elsewhere = new Client(t.app, { token: inside.token, branchId: other.branchId })
    await expect(elsewhere.call(purchasingApi.suppliers)).resolves.toEqual([])
    expect((await elsewhere.call(identityApi.me)).company.id).toBe(company.companyId)
  })
})
