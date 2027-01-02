import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveMailAccount } from '../../platform/mail/account.ts'
import { testMail } from '../../platform/mail/sender.ts'
import { setPasswordResetSender } from './index.ts'

// Apart from the other recovery tests: how often a link may be asked for is counted per address of the caller.

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  company = await t.company()
})

const NEW = 'a brand new password'
const emailOf = async (who: Client) => (await who.call(identityApi.me)).user.email as string
const ask = (email: string) => t.anonymous().call(identityApi.requestPasswordReset, { body: { email } })
const login = (email: string, password: string) =>
  t.anonymous().call(identityApi.login, { body: { email, password } })
const reset = (token: string) =>
  t.anonymous().call(identityApi.resetPassword, { body: { token, password: NEW } })

describe("a reset link through the company's own email account", () => {
  const connect = () =>
    t.as(company, (ctx) =>
      saveMailAccount(ctx, {
        provider: 'test',
        url: '',
        fromAddress: 'bookings@palm.example.com',
        fromName: 'Palm Kitchen',
        token: '',
      }),
    )
  const mailed = async (to: string) => {
    for (let i = 0; i < 50 && !testMail.some((m) => m.to === to); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return testMail.filter((m) => m.to === to)
  }

  it('is sent from it, and its link works', async () => {
    setPasswordResetSender(t.app.services, null)
    await connect()
    const email = await emailOf(company.owner)
    await ask(email)
    const [message] = await mailed(email)
    expect(message).toMatchObject({ from: 'bookings@palm.example.com', fromName: 'Palm Kitchen' })
    const link = /https?:\/\/\S+\/reset-password\?token=\S+/.exec(message?.text ?? '')?.[0] ?? ''
    await reset(new URL(link).searchParams.get('token') ?? '')
    await expect(login(email, NEW)).resolves.toMatchObject({ next: 'done' })
  })

  it('answers the same for an address of a company without one', async () => {
    setPasswordResetSender(t.app.services, null)
    await connect()
    const without = await t.company()
    const config = t.app.services.config
    const env = config.env
    config.env = 'production'
    try {
      // A live server: the practice sender is off, so nothing is connected here.
      const answers = [
        await ask(await emailOf(company.owner)),
        await ask(await emailOf(without.owner)),
        await ask('nobody@example.com'),
      ]
      expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1)
    } finally {
      config.env = env
    }
  })
})
