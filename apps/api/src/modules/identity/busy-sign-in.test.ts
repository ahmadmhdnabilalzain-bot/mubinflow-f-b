import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

// Signing in with a PIN took a second database connection while holding one. With as many at once as there are
// connections, at a change of shift or somebody trying PINs, all waited for each other for good.
it('answers more PINs at the same moment than it has database connections, right and wrong', async () => {
  const company = await t.company()
  const cashier = await t.person(company, 'cashier', { pin: '2468', branchId: company.branchId })
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Till', kind: 'till' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  const till = new Client(t.app, { deviceToken })
  const attempt = (pin: string, userId = cashier.userId) =>
    till.call(identityApi.pinLogin, { body: { userId, pin } }).then(
      () => 'in',
      (error: { code: string }) => error.code,
    )
  // Thirty people, because one person's tries count as guesses until they turn out right.
  const shift: string[] = []
  for (let i = 0; i < 30; i++) {
    const one = await t.person(company, 'cashier', { pin: '2468', branchId: company.branchId })
    shift.push(one.userId)
  }
  const right = await Promise.all(shift.map((userId) => attempt('2468', userId)))
  expect(new Set(right)).toEqual(new Set(['in']))
  const wrong = await Promise.all(Array.from({ length: 30 }, () => attempt('1111')))
  expect(wrong.filter((w) => w === 'wrong_pin').length).toBeGreaterThan(0)
  // The failures were kept although the requests failed, so guessing is now refused.
  expect(await attempt('2468')).toBe('too_many_attempts')
})
