import { randomBytes } from 'node:crypto'
import {
  ConnectedChannels,
  InboxSettings,
  type MessagingAccount,
  type MessagingAccountInput,
  type MessagingChannel,
  type PhoneLine,
  type PhoneSystem,
} from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { stableId } from '../infrastructure/stable.ts'

const SETTINGS = 'inbox.settings'
/** Which channels the branch has, kept apart from the credentials so that a venue server knows it too. */
const CHANNELS = 'inbox.channels'

export const inboxSettings = (ctx: Ctx) => ctx.setting(SETTINGS, InboxSettings, InboxSettings.parse({}))
export const connectedChannels = (ctx: Ctx) =>
  ctx.setting(CHANNELS, ConnectedChannels, { whatsapp: false, sms: false })

export async function saveInboxSettings(ctx: Ctx, input: InboxSettings): Promise<void> {
  await ctx.saveSetting(SETTINGS, input)
  await ctx.audit('inbox.settings_changed', { details: { ...input } })
  await ctx.live('inbox')
}

type AccountRow = {
  channel: 'whatsapp' | 'sms'
  provider: 'meta' | 'http' | 'test'
  phoneNumberId: string
  url: string
  senderId: string
  sealedAccessToken: string | null
  sealedAppSecret: string | null
}

/** What still has to be filled in before a real provider can be used. The test one needs nothing. */
export function missingFor(a: AccountRow): MessagingAccount['missing'] {
  if (a.provider === 'test') return []
  const need: [MessagingAccount['missing'][number], unknown][] =
    a.channel === 'whatsapp'
      ? [
          ['phoneNumberId', a.phoneNumberId],
          ['accessToken', a.sealedAccessToken],
          ['appSecret', a.sealedAppSecret],
        ]
      : [
          ['url', a.url],
          ['senderId', a.senderId],
          ['accessToken', a.sealedAccessToken],
        ]
  return need.filter(([, value]) => !value).map(([name]) => name)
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

export async function listAccounts(ctx: Ctx, branchId: string): Promise<MessagingAccount[]> {
  await requireBranch(ctx, branchId)
  return (await accountsOf(ctx, branchId)).map((a) => ({
    channel: a.channel,
    provider: a.provider,
    phoneNumberId: a.phoneNumberId,
    url: a.url,
    senderId: a.senderId,
    hasAccessToken: a.sealedAccessToken !== null,
    hasAppSecret: a.sealedAppSecret !== null,
    missing: missingFor(a),
    webhookUrl: a.channel === 'whatsapp' ? `${ctx.services.guestUrl()}/api/inbox/whatsapp/${a.id}` : null,
    verifyToken: a.channel === 'whatsapp' ? a.verifyToken : null,
  }))
}

async function noteChannels(ctx: Ctx, branchId: string) {
  const ready = (await accountsOf(ctx, branchId)).filter((a) => missingFor(a).length === 0)
  const branch = ctx.inBranch(branchId)
  await branch.saveSetting(CHANNELS, {
    whatsapp: ready.some((a) => a.channel === 'whatsapp'),
    sms: ready.some((a) => a.channel === 'sms'),
  })
  await branch.live('inbox')
}

export async function saveAccount(ctx: Ctx, branchId: string, input: MessagingAccountInput): Promise<void> {
  await requireBranch(ctx, branchId)
  await ctx.lock(`inbox.account:${branchId}:${input.channel}`)
  const before = (await accountsOf(ctx, branchId)).find((a) => a.channel === input.channel)
  const sealed = async (given: string, kept: string | null | undefined) =>
    given ? ctx.seal(given) : (kept ?? null)
  const values = {
    provider: input.provider,
    phoneNumberId: input.channel === 'whatsapp' ? input.phoneNumberId : '',
    url: input.channel === 'sms' ? input.url : '',
    senderId: input.channel === 'sms' ? input.senderId : '',
    sealedAccessToken: await sealed(input.accessToken, before?.sealedAccessToken),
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
