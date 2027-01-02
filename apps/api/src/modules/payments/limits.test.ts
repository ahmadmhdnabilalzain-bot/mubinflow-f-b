import { identityApi, type Permission, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

/** How much somebody may give back or take out of the drawer before a manager has to agree (7.5.1). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let senior: Client

async function withRole(name: string, email: string, pin: string, permissions: Permission[]) {
  const roleId = newId()
  await company.owner.call(identityApi.saveRole, { params: { id: roleId }, body: { name, permissions } })
  await company.owner.call(identityApi.createUser, {
    body: {
      name,
      email,
      pin,
      password: 'correct horse battery',
      roles: [{ branchId: null, builtinRole: null, roleId }],
    },
  })
  const login = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  return new Client(t.app, { token: login.token, branchId: company.branchId, companyId: company.companyId })
}

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  senior = await withRole('Senior cashier', 'senior@example.com', '1111', [
    'payments.take',
    'payments.refund',
    'payments.drawer',
    'ordering.take_orders',
  ])
  await t.person(company, 'manager', { name: 'Omar', pin: '4321' })
  const settings = (await company.owner.call(paymentsApi.till)).settings
  await company.owner.call(paymentsApi.saveTillSettings, {
    body: { ...settings, refundLimitFils: 5_000, payOutLimitFils: 2_000 },
  })
  await senior.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 100_000 } })
})
afterAll(() => t.close())

const approval = async (permission: Permission) =>
  (await senior.call(identityApi.approve, { body: { pin: '4321', permission, branchId: company.branchId } }))
    .approvalToken

async function paidSale(lattes: number) {
  const order = await counterOrder(senior, [{ menuItemId: menu.items.latte, qty: lattes * 1_000 }])
  const check = await senior.call(paymentsApi.check, { params: { id: order.checkId } })
  const { invoiceId } = await senior.call(paymentsApi.pay, {
    params: { id: order.checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: check.cashDueFils },
  })
  return { invoiceId: invoiceId ?? '', lineId: order.order.lines[0]?.id ?? '' }
}
const refund = (sale: { invoiceId: string; lineId: string }, lattes: number, token?: string) =>
  senior.call(paymentsApi.refund, {
    params: { id: sale.invoiceId },
    body: { refundId: newId(), reason: 'Cold', lines: [{ lineId: sale.lineId, qty: lattes * 1_000 }] },
    ...(token ? { approval: token } : {}),
  })

describe('refunds', () => {
  it('go through up to the limit, and above it a manager approves', async () => {
    const sale = await paidSale(5)
    await expect(refund(sale, 3)).rejects.toMatchObject({ status: 403 })
    await refund(sale, 2)
    // The same bill again: splitting a refund does not get it past the limit.
    await expect(refund(sale, 1)).rejects.toMatchObject({ status: 403 })
    await refund(sale, 3, await approval('payments.refund_large'))
  })
})

describe('pay-outs', () => {
  const payOut = (amountFils: number, token?: string) =>
    senior.call(paymentsApi.drawer, {
      body: { kind: 'pay_out', amountFils, reason: 'Ice from the shop' },
      ...(token ? { approval: token } : {}),
    })

  it('go through up to the limit, and above it a manager approves', async () => {
    await payOut(2_000)
    await expect(payOut(2_001)).rejects.toMatchObject({ status: 403 })
    await payOut(2_001, await approval('payments.drawer_large'))
  })

  it('has no limit for money going into the drawer', async () => {
    await senior.call(paymentsApi.drawer, { body: { kind: 'pay_in', amountFils: 50_000, reason: 'Change' } })
  })
})
