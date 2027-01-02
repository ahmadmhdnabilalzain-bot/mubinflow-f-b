import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../context.ts'
import { invalid } from '../errors.ts'
import { checkAddressAndName, RefusedAddress } from '../outside.ts'
import { type EmailSender, httpEmail, testEmail } from './sender.ts'

/** The company's one email account, used by everything that sends email. */

/** What a venue needs to know, without the account itself, which stays in the cloud. */
const READY_KEY = 'mail.ready'
const Ready = z.object({ ready: z.boolean(), practice: z.boolean() })

export const testMailAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'

export interface MailAccountInput {
  provider: 'http' | 'test'
  url: string
  fromAddress: string
  fromName: string
  /** Left empty, the saved one stays. */
  token: string
}

export const mailAccount = (ctx: Ctx) =>
  ctx.tx.selectFrom('platform.mailAccount').selectAll().executeTakeFirst()

export async function saveMailAccount(ctx: Ctx, input: MailAccountInput): Promise<void> {
  if (input.provider === 'test' && !testMailAvailable(ctx)) {
    throw invalid('test_sender_off', 'The practice sender is not available on a live system')
  }
  if (input.provider === 'http' && input.url) {
    await checkAddressAndName(input.url).catch((error) => {
      if (!(error instanceof RefusedAddress)) throw error
      throw invalid('address_refused', 'This web address is not allowed')
    })
  }
  await ctx.lock('mail.account')
  const before = await mailAccount(ctx)
  // A saved key goes where it was typed for: a new address needs it typed again.
  if (input.provider === 'http' && !input.token && before?.sealedToken && input.url !== before.url) {
    throw invalid('key_again', 'Type the key again for the new address')
  }
  const values = {
    provider: input.provider,
    url: input.url,
    fromAddress: input.fromAddress,
    fromName: input.fromName,
    sealedToken: input.token ? await ctx.seal(input.token) : (before?.sealedToken ?? null),
  }
  await ctx.tx
    .insertInto('platform.mailAccount')
    .values({
      id: sql<string>`platform.stable_id('platform.mail_account', ${ctx.companyId}::text)`,
      companyId: ctx.companyId,
      ...values,
    })
    .onConflict((c) => c.column('companyId').doUpdateSet(values))
    .execute()
  const practice = input.provider === 'test'
  const ready = practice || Boolean(values.url && values.fromAddress && values.sealedToken)
  await ctx.saveSetting(READY_KEY, { ready, practice }, null)
}

/** Takes the account out. Nothing is sent afterwards until another is typed in. */
export async function removeMailAccount(ctx: Ctx): Promise<void> {
  await ctx.lock('mail.account')
  await ctx.tx.deleteFrom('platform.mailAccount').where('companyId', '=', ctx.companyId).execute()
  await ctx.saveSetting(READY_KEY, { ready: false, practice: false }, null)
}

/** Whether email can leave this company. True on a venue server too, which only queues. */
export async function mailReady(ctx: Ctx): Promise<boolean> {
  const { ready, practice } = await ctx.setting(READY_KEY, Ready, { ready: false, practice: false })
  return ready && (!practice || testMailAvailable(ctx))
}

/** What is needed to send, or null when nothing is connected. Only on the server that holds the account. */
export async function openMail(
  ctx: Ctx,
): Promise<{ sender: EmailSender; from: string; fromName: string; practice: boolean } | null> {
  const account = await mailAccount(ctx)
  if (!account || (account.provider === 'test' && !testMailAvailable(ctx))) return null
  const [token = ''] = await ctx.unseal(account.sealedToken ? [account.sealedToken] : [])
  return {
    sender: account.provider === 'test' ? testEmail : httpEmail({ url: account.url, token }),
    from: account.fromAddress,
    fromName: account.fromName,
    practice: account.provider === 'test',
  }
}
