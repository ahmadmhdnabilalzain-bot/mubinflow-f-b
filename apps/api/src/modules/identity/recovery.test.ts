import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { totpCode } from '../../platform/crypto.ts'
import { type PasswordResetMessage, recoverFromServer, setPasswordResetSender } from './index.ts'

let t: TestApp
let company: TestCompany
let sent: PasswordResetMessage[]
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  // Past the limit of the last test, and a fresh inbox.
  t.clock.advance({ minutes: 20 })
  company = await t.company()
  sent = []
  setPasswordResetSender(t.app.services, {
    send: async (message) => {
      sent.push(message)
    },
  })
})

const OLD = 'correct horse battery'
const NEW = 'a brand new password'
const emailOf = async (who: Client) => (await who.call(identityApi.me)).user.email as string
const login = (email: string, password: string, code?: string) =>
  t.anonymous().call(identityApi.login, { body: { email, password, ...(code ? { code } : {}) } })
const ask = (email: string) => t.anonymous().call(identityApi.requestPasswordReset, { body: { email } })
const tokenIn = (message: PasswordResetMessage | undefined) =>
  new URL(message?.link ?? '').searchParams.get('token') ?? ''
const reset = (token: string, password = NEW) =>
  t.anonymous().call(identityApi.resetPassword, { body: { token, password } })
const sessionFor = async (email: string, password: string) => {
  const done = await login(email, password)
  if (done.next !== 'done') throw new Error('not signed in')
  return new Client(t.app, { token: done.token, branchId: company.branchId })
}
const twoStep = async (who: Client) => {
  const { secret } = await who.call(identityApi.startTwoStep)
  const result = await who.call(identityApi.confirmTwoStep, {
    body: { secret, code: totpCode(secret, t.clock.now()) },
  })
  return { secret, codes: result.recoveryCodes }
}

describe('a forgotten password', () => {
  it('answers the same whether or not the address has an account', async () => {
    const known = await ask(await emailOf(company.owner))
    const unknown = await ask('nobody@example.com')
    expect(unknown).toEqual(known)
    expect(sent).toHaveLength(1)
  })

  it('is set anew by the link, once, and every other session ends', async () => {
    const email = await emailOf(company.owner)
    const elsewhere = await sessionFor(email, OLD)
    await ask(email)
    await reset(tokenIn(sent[0]))
    await expect(reset(tokenIn(sent[0]), 'another password here')).rejects.toMatchObject({
      code: 'link_expired',
    })
    await expect(login(email, OLD)).rejects.toMatchObject({ code: 'wrong_login' })
    await expect(login(email, NEW)).resolves.toMatchObject({ next: 'done' })
    for (const session of [company.owner, elsewhere]) {
      await expect(session.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    }
  })

  it('has a link that runs out, and only the latest one works', async () => {
    const email = await emailOf(company.owner)
    await ask(email)
    await ask(email)
    await expect(reset(tokenIn(sent[0]))).rejects.toMatchObject({ code: 'link_expired' })
    t.clock.advance({ minutes: 31 })
    await expect(reset(tokenIn(sent[1]))).rejects.toMatchObject({ code: 'link_expired' })
  })

  it('dies when the password is changed another way', async () => {
    const email = await emailOf(company.owner)
    const { codes } = await twoStep(company.owner)
    await ask(email)
    await t.anonymous().call(identityApi.recover, {
      body: { email, recoveryCode: codes[0] as string, password: NEW },
    })
    await expect(reset(tokenIn(sent[0]), 'yet another password')).rejects.toMatchObject({
      code: 'link_expired',
    })
  })

  it('does not get past the second step', async () => {
    const email = await emailOf(company.owner)
    await twoStep(company.owner)
    await ask(email)
    await reset(tokenIn(sent[0]))
    await expect(login(email, NEW)).resolves.toEqual({ next: 'code' })
  })

  it('can only be asked for so often, known address or not', async () => {
    for (const email of [await emailOf(company.owner), 'stranger@example.com']) {
      t.clock.advance({ minutes: 20 })
      for (let i = 0; i < 8; i++) await ask(email)
      await expect(ask(email)).rejects.toMatchObject({ code: 'too_many_attempts' })
    }
  })

  it('says so when no email can be sent, the same for every address', async () => {
    const config = t.app.services.config
    const env = config.env
    setPasswordResetSender(t.app.services, null)
    config.env = 'production'
    try {
      expect(await ask(await emailOf(company.owner))).toEqual({ ok: true, channel: 'none' })
      expect(await ask('nobody@example.com')).toEqual({ ok: true, channel: 'none' })
    } finally {
      config.env = env
    }
  })

  it('is written to the audit trail', async () => {
    const email = await emailOf(company.owner)
    await ask(email)
    await reset(tokenIn(sent[0]))
    const actions = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.audit').select('action').execute(),
    )
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(['identity.password_reset_asked', 'identity.password_reset']),
    )
  })
})

describe('a lost second factor', () => {
  it('is replaced by a recovery code, which works once', async () => {
    const email = await emailOf(company.owner)
    const { codes } = await twoStep(company.owner)
    expect(codes).toHaveLength(10)
    const other = company.owner
    await expect(login(email, OLD, codes[0])).resolves.toMatchObject({ next: 'done' })
    await expect(other.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    await expect(login(email, OLD, codes[0])).rejects.toMatchObject({ code: 'wrong_login' })
    await expect(login(email, OLD, codes[1]?.toLowerCase())).resolves.toMatchObject({ next: 'done' })
  })

  it('and a forgotten password together take two recovery codes, with no email at all', async () => {
    const email = await emailOf(company.owner)
    const { codes } = await twoStep(company.owner)
    const recover = (recoveryCode: string, who = email) =>
      t.anonymous().call(identityApi.recover, { body: { email: who, recoveryCode, password: NEW } })
    await expect(recover('AAAAA-AAAAA')).rejects.toMatchObject({ code: 'wrong_recovery' })
    await expect(recover(codes[0] as string, 'nobody@example.com')).rejects.toMatchObject({
      code: 'wrong_recovery',
    })
    await recover(codes[0] as string)
    await expect(login(email, NEW)).resolves.toEqual({ next: 'code' })
    await expect(login(email, NEW, codes[1])).resolves.toMatchObject({ next: 'done' })
  })

  it('can have its codes made anew, with the password', async () => {
    const { codes } = await twoStep(company.owner)
    await expect(
      company.owner.call(identityApi.newRecoveryCodes, { body: { password: 'wrong password' } }),
    ).rejects.toMatchObject({ code: 'wrong_password' })
    const fresh = await company.owner.call(identityApi.newRecoveryCodes, { body: { password: OLD } })
    expect(fresh.codes).toHaveLength(10)
    const email = await emailOf(company.owner)
    await expect(login(email, OLD, codes[0])).rejects.toMatchObject({ code: 'wrong_login' })
    expect(await company.owner.call(identityApi.recoveryStatus)).toEqual({ left: 10 })
  })

  it('is taken off a person by a manager, but not off an owner', async () => {
    const waiter = await t.person(company, 'waiter')
    const manager = await t.person(company, 'manager')
    await twoStep(waiter)
    await manager.call(identityApi.resetTwoStep, { params: { id: waiter.userId } })
    await expect(waiter.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    const users = await company.owner.call(identityApi.listUsers)
    expect(users.find((u) => u.id === waiter.userId)).toMatchObject({ hasTwoStep: false })
    // Nor off somebody who can do more than the manager can.
    const accountant = await t.person(company, 'accountant')
    await expect(
      manager.call(identityApi.resetTwoStep, { params: { id: accountant.userId } }),
    ).rejects.toMatchObject({ code: 'role_too_strong' })
    const ownerId = (await company.owner.call(identityApi.me)).user.id
    await expect(manager.call(identityApi.resetTwoStep, { params: { id: ownerId } })).rejects.toMatchObject({
      code: 'owner_only',
    })
  })
})

describe('an owner locked out of the server in the venue', () => {
  it('gets a temporary password from whoever has the server itself', async () => {
    const email = await emailOf(company.owner)
    await twoStep(company.owner)
    const [account] = await recoverFromServer(t.app.services, email)
    await expect(login(email, account?.password as string)).resolves.toMatchObject({ next: 'done' })
    await expect(company.owner.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    await expect(recoverFromServer(t.app.services, 'nobody@example.com')).resolves.toEqual([])
  })
})
