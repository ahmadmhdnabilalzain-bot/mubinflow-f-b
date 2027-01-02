import { randomBytes } from 'node:crypto'
import {
  ConnectedChannels,
  type ConnectorInfo,
  InboxSettings,
  type MessagingAccount,
  type MessagingAccountInput,
  type MessagingChannel,
  type PhoneLine,
  type PhoneSystem,
} from '@mubinflow/contracts'
import { z } from 'zod'
import { infoOf, missingFields } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { checkAddressAndName, RefusedAddress } from '../../../platform/outside.ts'
import { getBranch } from '../../identity/index.ts'
import { smsCompanies, smsCompany } from '../infrastructure/sms/registry.ts'
import { stableId } from '../infrastructure/stable.ts'

const SETTINGS = 'inbox.settings'
/** Which channels the branch has, kept apart from the credentials so that a venue server knows it too. */
const CHANNELS = 'inbox.channels'

export const inboxSettings = (ctx: Ctx) => ctx.setting(SETTINGS, InboxSettings, InboxSettings.parse({}))
/** The practice provider keeps messages here, so that they look sent and reach nobody. A live system never offers it. */
export const testAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'

const Noted = ConnectedChannels.extend({ practice: z.array(z.enum(['whatsapp', 'sms'])).default([]) })

export async function connectedChannels(ctx: Ctx): Promise<ConnectedChannels> {
  const noted = await ctx.setting(CHANNELS, Noted, { whatsapp: false, sms: false, practice: [] })
  const real = (channel: 'whatsapp' | 'sms') =>
    noted[channel] && (testAvailable(ctx) || !noted.practice.includes(channel))
  return { whatsapp: real('whatsapp'), sms: real('sms') }
}

export async function saveInboxSettings(ctx: Ctx, input: InboxSettings): Promise<void> {
  await ctx.saveSetting(SETTINGS, input)
  await ctx.audit('inbox.settings_changed', { details: { ...input } })
  await ctx.live('inbox')
}

type AccountRow = {
  channel: 'whatsapp' | 'sms'
  provider: string
  phoneNumberId: string
  url: string
  senderId: string
  sealedAccessToken: string | null
  sealedAppSecret: string | null
  fields: unknown
  secretKeys: string[]
}

/** What is there of an account, by the names its company gives the fields. Secrets only as "there is one". */
function typedIn(a: AccountRow): Record<string, string> {
  return {
    ...(a.fields as Record<string, string>),
    ...(a.url ? { url: a.url } : {}),
    ...Object.fromEntries(a.secretKeys.map((key) => [key, 'saved'])),
    ...(a.sealedAccessToken ? { accessToken: 'saved' } : {}),
  }
}

/** What still has to be done before an account can be used. The practice one needs nothing, where it is allowed. */
export function missingFor(ctx: Ctx, a: AccountRow): MessagingAccount['missing'] {
  if (a.provider === 'test') return testAvailable(ctx) ? [] : ['provider']
  if (a.channel === 'whatsapp') {
    return (
      [
        ['phoneNumberId', a.phoneNumberId],
        ['accessToken', a.sealedAccessToken],
        ['appSecret', a.sealedAppSecret],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([name]) => name)
  }
  const company = smsCompany(a.provider)
  if (!company) return ['provider']
  return [...missingFields(company, typedIn(a)), ...(a.senderId ? [] : ['senderId'])]
}

export const accountsOf = (ctx: Ctx, branchId: string) =>
  ctx.tx
    .selectFrom('inbox.account')
    .selectAll()
    .where('forBranchId', '=', branchId)
    .orderBy('channel', 'desc')
    .execute()

async function requireBranch(ctx: Ctx, branchId: string) {
  ctx.inBranch(branchId).require('inbox.settings')
  await getBranch(ctx.inBranch(branchId))
}

export async function listAccounts(
  ctx: Ctx,
  branchId: string,
): Promise<{ items: MessagingAccount[]; testAvailable: boolean; smsCompanies: ConnectorInfo[] }> {
  await requireBranch(ctx, branchId)
  const items = (await accountsOf(ctx, branchId)).map((a) => ({
    channel: a.channel,
    provider: a.provider,
    phoneNumberId: a.phoneNumberId,
    url: a.url,
    senderId: a.senderId,
    values: a.fields as Record<string, string>,
    saved: a.secretKeys,
    hasAccessToken: a.sealedAccessToken !== null,
    hasAppSecret: a.sealedAppSecret !== null,
    missing: missingFor(ctx, a),
    webhookUrl: a.channel === 'whatsapp' ? `${ctx.services.guestUrl()}/api/inbox/whatsapp/${a.id}` : null,
    verifyToken: a.channel === 'whatsapp' ? a.verifyToken : null,
  }))
  return { items, testAvailable: testAvailable(ctx), smsCompanies: smsCompanies.map(infoOf) }
}

async function noteChannels(ctx: Ctx, branchId: string) {
  const ready = (await accountsOf(ctx, branchId)).filter((a) => missingFor(ctx, a).length === 0)
  const branch = ctx.inBranch(branchId)
  await branch.saveSetting(CHANNELS, {
    whatsapp: ready.some((a) => a.channel === 'whatsapp'),
    sms: ready.some((a) => a.channel === 'sms'),
    practice: ready.filter((a) => a.provider === 'test').map((a) => a.channel),
  })
  await branch.live('inbox')
}

export async function saveAccount(ctx: Ctx, branchId: string, input: MessagingAccountInput): Promise<void> {
  await requireBranch(ctx, branchId)
  if (input.provider === 'test' && !testAvailable(ctx)) {
    throw invalid('test_provider_off', 'The practice provider is not available on a live system')
  }
  const company =
    input.channel === 'sms' && input.provider !== 'test' ? smsCompany(input.provider) : undefined
  if (input.channel === 'sms' && input.provider !== 'test' && !company) {
    throw invalid('unknown_company', 'There is no company of this name')
  }
  // Said now, while somebody is looking at it. Every call checks again.
  if (input.channel === 'sms' && input.url) {
    await checkAddressAndName(input.url).catch((error) => {
      if (!(error instanceof RefusedAddress)) throw error
      throw invalid('address_refused', 'This web address is not allowed')
    })
  }
  await ctx.lock(`inbox.account:${branchId}:${input.channel}`)
  const before = (await accountsOf(ctx, branchId)).find((a) => a.channel === input.channel)
  // A saved key goes where it was typed for: a new address needs it typed again.
  if (
    input.channel === 'sms' &&
    !input.accessToken &&
    before?.sealedAccessToken &&
    input.url !== before.url
  ) {
    throw invalid('key_again', 'Type the key again for the new address')
  }
  const sealed = async (given: string, kept: string | null | undefined) =>
    given ? ctx.seal(given) : (kept ?? null)
  // The company's own fields, split into what may be read back and what is sealed. A secret left empty stays.
  const kept = before && before.provider === input.provider ? before : null
  const readable: Record<string, string> = {}
  const typed: Record<string, string> = {}
  for (const f of company?.fields ?? []) {
    // The two of "another gateway" have columns of their own, from before there were companies to choose.
    if (
      input.channel !== 'sms' ||
      (input.provider === 'http' && (f.key === 'url' || f.key === 'accessToken'))
    ) {
      continue
    }
    const value = input.fields[f.key] ?? ''
    if (!f.secret) readable[f.key] = value
    else if (value) typed[f.key] = value
  }
  const [opened = ''] = kept?.sealedFields ? await ctx.unseal([kept.sealedFields]) : []
  const secrets = { ...(opened ? (JSON.parse(opened) as Record<string, string>) : {}), ...typed }
  const values = {
    fields: json(readable),
    secretKeys: Object.keys(secrets).sort(),
    sealedFields: Object.keys(secrets).length ? await ctx.seal(JSON.stringify(secrets)) : null,
    provider: input.provider,
    phoneNumberId: input.channel === 'whatsapp' ? input.phoneNumberId : '',
    url: input.channel === 'sms' ? input.url : '',
    senderId: input.channel === 'sms' ? input.senderId : '',
    sealedAccessToken: await sealed(input.accessToken, kept?.sealedAccessToken),
    sealedAppSecret:
      input.channel === 'whatsapp' ? await sealed(input.appSecret, before?.sealedAppSecret) : null,
  }
  if (input.channel === 'whatsapp' && input.phoneNumberId) {
    const other = await ctx.tx
      .selectFrom('inbox.account')
      .select('forBranchId')
      .where('phoneNumberId', '=', input.phoneNumberId)
      .where('forBranchId', '<>', branchId)
      .executeTakeFirst()
    if (other) throw invalid('number_in_use', 'This WhatsApp number already belongs to another branch')
  }
  await ctx.tx
    .insertInto('inbox.account')
    .values({
      id: await stableId(ctx, 'inbox.account', branchId, input.channel),
      companyId: ctx.companyId,
      forBranchId: branchId,
      channel: input.channel,
      verifyToken: randomBytes(18).toString('base64url'),
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'forBranchId', 'channel']).doUpdateSet(values))
    .execute()
  await noteChannels(ctx, branchId)
  await ctx.audit('inbox.account_saved', { details: { channel: input.channel, provider: input.provider } })
}

export async function removeAccount(ctx: Ctx, branchId: string, channel: MessagingChannel): Promise<void> {
  await requireBranch(ctx, branchId)
  await ctx.tx
    .deleteFrom('inbox.account')
    .where('forBranchId', '=', branchId)
    .where('channel', '=', channel)
    .execute()
  await noteChannels(ctx, branchId)
  await ctx.audit('inbox.account_removed', { details: { channel } })
}

const lineUrl = (ctx: Ctx, id: string) => `${ctx.services.guestUrl()}/api/inbox/phone/${id}`

export async function listLines(ctx: Ctx): Promise<PhoneLine[]> {
  const rows = await ctx.tx
    .selectFrom('inbox.phoneLine')
    .select(['id', 'name', 'system', 'lastHeardAt'])
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .execute()
  return rows.map((r) => ({ ...r, url: lineUrl(ctx, r.id) }))
}

export async function addLine(ctx: Ctx, input: { name: string; system: PhoneSystem }) {
  const id = ctx.newId()
  const secret = randomBytes(24).toString('base64url')
  await ctx.tx
    .insertInto('inbox.phoneLine')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      name: input.name,
      system: input.system,
      sealedSecret: await ctx.seal(secret),
    })
    .execute()
  await ctx.audit('inbox.line_added', { details: { name: input.name, system: input.system } })
  return { id, name: input.name, system: input.system, url: lineUrl(ctx, id), lastHeardAt: null, secret }
}

export async function removeLine(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .deleteFrom('inbox.phoneLine')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Phone system')
  await ctx.audit('inbox.line_removed', { details: { name: row.name } })
}
