import { formatAed } from '@mubinflow/core'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { testWebhook } from '../infrastructure/test-gateway.ts'
import { accountOf, webhookSecretOf } from './account.ts'
import { staleNotice } from './stale-notice.ts'
import { stalePage } from './surplus.ts'
import { receiveWebhook } from './webhooks.ts'

const TEXT = {
  en: {
    title: 'Practice payment',
    note: 'No money moves on this page.',
    pay: 'Pay',
    decline: 'Decline',
    back: 'Go back',
  },
  ar: {
    title: 'دفع تجريبي',
    note: 'لا يُسحب أي مال من هذه الصفحة.',
    pay: 'ادفع',
    decline: 'رفض',
    back: 'رجوع',
  },
} as const

const html = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

async function session(services: Services, ref: string) {
  if (services.config.env === 'production') throw notFound('Page')
  const row = await withSystem(services.db, (tx) =>
    tx.selectFrom('payments.testSession').selectAll().where('id', '=', ref).executeTakeFirst(),
  )
  if (!row) throw notFound('Payment')
  return row
}

const stale = (services: Services, row: { id: string; companyId: string }) =>
  runAs(services, { companyId: row.companyId, actor: SYSTEM_ACTOR }, (ctx) => stalePage(ctx, row.id))

/** The payment page of the built-in practice gateway. */
export async function testPayPage(services: Services, ref: string): Promise<string> {
  const row = await session(services, ref)
  const language = row.language === 'ar' ? 'ar' : 'en'
  const t = TEXT[language]
  const button = (action: string, label: string, style: string) =>
    `<button name="action" value="${action}" style="font:inherit;min-height:56px;border-radius:12px;border:1px solid #333;${style}">${label}</button>`
  const why = row.state === 'paid' ? null : await stale(services, row)
  const body = why
    ? staleNotice(language, why, row.cancelUrl)
    : row.state === 'pending'
      ? `<form method="post" style="display:grid;gap:12px">${button('pay', t.pay, 'background:#1c1c1c;color:#fff')}${button('decline', t.decline, 'background:#fff')}</form>`
      : `<p><a href="${html(row.state === 'paid' ? row.successUrl : row.cancelUrl)}">${t.back}</a></p>`
  return `<!doctype html><html lang="${language}" dir="${language === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title}</title></head><body style="font-family:system-ui,sans-serif;max-width:22rem;margin:3rem auto;padding:0 1rem;text-align:center"><main><h1>${t.title}</h1><p style="font-size:2rem"><bdi>AED ${formatAed(row.amountFils)}</bdi></p><p>${html(row.description)}</p><p>${t.note}</p>${body}</main></body></html>`
}

/**
 * The guest chose. Like a real gateway it remembers the outcome and then calls our webhook, signed.
 * Returns where to send the guest.
 */
export async function testPay(services: Services, ref: string, action: 'pay' | 'decline'): Promise<string> {
  const row = await session(services, ref)
  // Pressed on a page that has been overtaken: nothing is taken, and the page says why.
  if (action === 'pay' && (await stale(services, row))) return `/api/payments/test-pay/${ref}`
  const state = action === 'pay' ? 'paid' : 'failed'
  const work = await runAs(services, { companyId: row.companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
    const changed = await ctx.tx
      .updateTable('payments.testSession')
      .set({ state })
      .where('id', '=', ref)
      .where('state', '=', 'pending')
      .returning('amountFils')
      .executeTakeFirst()
    const account = await accountOf(ctx, 'test')
    const secret = account ? await webhookSecretOf(ctx, account) : null
    return changed && account && secret
      ? { accountId: account.id, secret, amountFils: changed.amountFils }
      : null
  })
  if (work) {
    const message = testWebhook(work.secret, { ref, state, amountFils: work.amountFils })
    // A webhook that does not get through is made up for by the check-back.
    const callback = { rawBody: message.body, headers: message.headers, query: '' }
    await receiveWebhook(services, work.accountId, callback).catch((error: Error) =>
      services.log.warn({ error: error.message }, 'The practice webhook did not get through'),
    )
  }
  const now = await session(services, ref)
  return now.state === 'paid' ? now.successUrl : now.cancelUrl
}
