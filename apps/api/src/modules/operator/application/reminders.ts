import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { openMail } from '../../../platform/mail/account.ts'
import { getCompany, ownerOf } from '../../identity/index.ts'
import { canAlertStaff, sendStaffAlert } from '../../inbox/index.ts'
import { reminderEmail, reminderTitle, stageOf } from '../domain/reminder.ts'
import { accountIn, COMPANY_CLOSING_HOUR } from './account.ts'
import { asSeller, booksOf } from './billing.ts'

interface Due {
  code: string
  on: string
}

const LINK = '/settings/subscription'

/** Once a day, in the cloud: notes what the owner should hear about now. Sending follows the note. */
export async function queueReminders(ctx: Ctx): Promise<void> {
  if (ctx.services.config.nodeKind !== 'cloud') return
  const account = await accountIn(ctx.tx, ctx.services, ctx.now, null)
  if (!account) return
  const today = businessDay(ctx.now, COMPANY_CLOSING_HOUR)
  for (const warning of account.warnings) {
    const stage = stageOf(warning, today)
    if (!stage) continue
    const noted = await ctx.tx
      .insertInto('operator.reminder')
      .values({ id: ctx.newId(), companyId: ctx.companyId, code: warning.code, onDate: warning.on, stage })
      .onConflict((c) => c.doNothing())
      .returning('id')
      .executeTakeFirst()
    if (noted) await ctx.emit('operator.reminder_due', { code: warning.code, on: warning.on })
  }
}

/** Who to write to, and from whose books: the reseller's for its customers, otherwise the seller's. */
async function addressed(ctx: Ctx, due: Due) {
  const owner = await ownerOf(ctx)
  const books = await booksOf(ctx)
  if (!owner || !books) return null
  const company = await getCompany(ctx)
  const language = owner.language === 'ar' ? ('ar' as const) : ('en' as const)
  return {
    owner,
    books,
    language,
    company: company.name,
    title: reminderTitle(due.code, due.on, language),
  }
}

export async function remindByEmail(ctx: Ctx, due: Due): Promise<void> {
  const to = await addressed(ctx, due)
  const email = to?.owner.email
  if (!to || !email) return
  await asSeller(ctx, to.books, async (books) => {
    const mail = await openMail(books)
    if (!mail) return
    const link = `${ctx.services.guestUrl()}${LINK}`
    await mail.sender.send({
      to: email,
      from: mail.from,
      fromName: mail.fromName,
      ...reminderEmail({ ...to, name: to.owner.name, link }),
    })
  })
}

export async function remindByWhatsApp(ctx: Ctx, due: Due): Promise<void> {
  const to = await addressed(ctx, due)
  const phone = to?.owner.phone
  if (!to || !phone) return
  await asSeller(ctx, to.books, async (books) => {
    if (!(await canAlertStaff(books))) return
    await sendStaffAlert(books, {
      phone,
      name: to.owner.name,
      language: to.language,
      title: `${to.title} (${to.company})`,
      link: `${ctx.services.guestUrl()}${LINK}`,
      key: `subscription:${ctx.companyId}:${due.code}:${due.on}:${ctx.now.toISOString().slice(0, 10)}`,
    })
  })
}
