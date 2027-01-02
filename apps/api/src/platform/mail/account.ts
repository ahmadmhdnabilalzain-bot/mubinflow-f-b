import { sql } from 'kysely'
import { z } from 'zod'
import { missingFields, outsideTransport } from '../connectors/connector.ts'
import type { Ctx } from '../context.ts'
import { invalid } from '../errors.ts'
import { checkAddressAndName, RefusedAddress } from '../outside.ts'
import type { EmailCompany } from './company.ts'
import { emailCompany } from './registry.ts'
import { type EmailSender, testEmail } from './sender.ts'

/** The company's one email account, used by everything that sends email. */

/** What a venue needs to know, without the account itself, which stays in the cloud. */
const READY_KEY = 'mail.ready'
const Ready = z.object({ ready: z.boolean(), practice: z.boolean() })

export const testMailAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'

export interface MailAccountInput {
  /** A company of the registry, or 'test'. */
  provider: string
  url: string
  fromAddress: string
  fromName: string
  /** Left empty, the saved one stays. */
  token: string
  /** What the chosen company asks for. "http" uses url and token above instead. */
  fields?: Record<string, string>
}

export const mailAccount = (ctx: Ctx) =>
  ctx.tx.selectFrom('platform.mailAccount').selectAll().executeTakeFirst()

type Account = NonNullable<Awaited<ReturnType<typeof mailAccount>>>

/** The values a company asks for, with each secret shown only as present. */
const heldValues = (account: Pick<Account, 'provider' | 'url' | 'sealedToken' | 'fields' | 'secretKeys'>) =>
  account.provider === 'http'
    ? { url: account.url, token: account.sealedToken ? 'saved' : '' }
    : {
        ...(account.fields as Record<string, string>),
        ...Object.fromEntries(account.secretKeys.map((key) => [key, 'saved'])),
      }

async function companyValues(ctx: Ctx, company: EmailCompany, input: MailAccountInput, before?: Account) {
  const typed = input.fields ?? {}
  const same = before?.provider === company.id ? before : undefined
  const fields: Record<string, string> = {}
  const secrets: Record<string, string> = {}
  const [kept = '{}'] = await ctx.unseal(same?.sealedFields ? [same.sealedFields] : [])
  const saved = JSON.parse(kept) as Record<string, string>
  let reused = false
  for (const f of company.fields) {
    const value = typed[f.key]?.trim() ?? ''
    if (!f.secret) fields[f.key] = value || (f.options?.[0]?.value ?? '')
    else if (value) secrets[f.key] = value
    else if (saved[f.key]) {
      secrets[f.key] = saved[f.key] as string
      reused = true
    }
  }
  // A saved password goes where it was typed for: another server needs it typed again.
  if (reused && (same?.fields as Record<string, string> | undefined)?.host !== fields.host) {
    throw invalid('key_again', 'Type the key again for the new address')
  }
  return {
    fields,
    sealedFields: Object.keys(secrets).length ? await ctx.seal(JSON.stringify(secrets)) : null,
    secretKeys: Object.keys(secrets),
  }
}

export async function saveMailAccount(ctx: Ctx, input: MailAccountInput): Promise<void> {
  if (input.provider === 'test' && !testMailAvailable(ctx)) {
    throw invalid('test_sender_off', 'The practice sender is not available on a live system')
  }
  const company = emailCompany(input.provider)
  if (input.provider !== 'test' && !company) {
    throw invalid('unknown_company', 'This company is not on the list')
  }
  if (input.provider === 'http' && input.url) {
    await checkAddressAndName(input.url).catch((error) => {
      if (!(error instanceof RefusedAddress)) throw error
      throw invalid('address_refused', 'This web address is not allowed')
    })
  }
  await ctx.lock('mail.account')
  const before = await mailAccount(ctx)
  const http = input.provider === 'http'
  // A saved key goes where it was typed for: a new address needs it typed again.
  if (http && !input.token && before?.sealedToken && input.url !== before.url) {
    throw invalid('key_again', 'Type the key again for the new address')
  }
  const own =
    company && !http
      ? await companyValues(ctx, company, input, before)
      : { fields: {}, sealedFields: null, secretKeys: [] }
  const values = {
    provider: input.provider,
    // The address and token of "another service" are kept while another company is tried.
    url: http ? input.url : (before?.url ?? ''),
    fromAddress: input.fromAddress,
    fromName: input.fromName,
    sealedToken: http && input.token ? await ctx.seal(input.token) : (before?.sealedToken ?? null),
    ...own,
    fields: JSON.stringify(own.fields),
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
  const ready = practice || !mailMissing({ ...values, fields: own.fields })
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

/** Whether anything the chosen company needs, or the address to send from, is still empty. */
export function mailMissing(
  account: Pick<Account, 'provider' | 'fromAddress' | 'url' | 'sealedToken' | 'fields' | 'secretKeys'>,
): boolean {
  if (account.provider === 'test') return false
  const company = emailCompany(account.provider)
  if (!company || !account.fromAddress) return true
  return missingFields(company, heldValues(account)).length > 0
}

/** What the settings screen may see of the account: never a secret, only which ones are saved. */
export function accountSummary(account: Account | undefined) {
  const own = account && account.provider !== 'http' ? account : undefined
  return {
    values: (own?.fields ?? {}) as Record<string, string>,
    saved: own?.secretKeys ?? [],
  }
}

/** What is needed to send, or null when nothing is connected. Only on the server that holds the account. */
export async function openMail(
  ctx: Ctx,
): Promise<{ sender: EmailSender; from: string; fromName: string; practice: boolean } | null> {
  const account = await mailAccount(ctx)
  if (!account) return null
  const from = { from: account.fromAddress, fromName: account.fromName }
  if (account.provider === 'test') {
    return testMailAvailable(ctx) ? { sender: testEmail, ...from, practice: true } : null
  }
  const company = emailCompany(account.provider)
  if (!company) return null
  const sealed = account.provider === 'http' ? account.sealedToken : account.sealedFields
  const [secret = ''] = await ctx.unseal(sealed ? [sealed] : [])
  const values: Record<string, string> =
    account.provider === 'http'
      ? { url: account.url, token: secret }
      : { ...(account.fields as Record<string, string>), ...(secret ? JSON.parse(secret) : {}) }
  return {
    sender: company.connect(values, { send: outsideTransport, now: ctx.now }),
    ...from,
    practice: false,
  }
}
