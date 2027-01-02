import { randomBytes } from 'node:crypto'
import { withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import type { Callback, PayPage } from '../infrastructure/gateway.ts'
import { withParam } from './online.ts'
import { receiveWebhook } from './webhooks.ts'

const html = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const TEXT = {
  en: { title: 'Payment', go: 'Continue to payment' },
  ar: { title: 'الدفع', go: 'متابعة إلى الدفع' },
}

async function attempt(services: Services, id: string) {
  const row = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('payments.attempt')
      .select(['companyId', 'provider', 'state', 'language', 'payPage'])
      .where('id', '=', id)
      .where('method', '=', 'online')
      .executeTakeFirst(),
  )
  const stored = row?.payPage as { back: string; page?: PayPage } | null | undefined
  if (!row || !stored) throw notFound('Payment')
  return { ...row, ...stored }
}

/**
 * For companies that are reached by posting a form from the guest's browser, or that draw their own card fields on a
 * page by a script. The card is always typed into the company's fields, never into ours.
 */
export async function payPage(
  services: Services,
  id: string,
): Promise<{ html: string; securityPolicy: string }> {
  const row = await attempt(services, id)
  if (!row.page || row.state !== 'waiting') throw notFound('Payment')
  const language = row.language === 'ar' ? 'ar' : 'en'
  const t = TEXT[language]
  const nonce = randomBytes(16).toString('base64')
  const page = row.page
  const button = `<button type="submit" style="font:inherit;min-height:56px;padding:0 1.5rem">${t.go}</button>`
  const body =
    page.kind === 'post'
      ? `<form id="pay" method="post" action="${html(page.action)}">${Object.entries(page.fields)
          .map(([name, value]) => `<input type="hidden" name="${html(name)}" value="${html(value)}">`)
          .join('')}${button}</form><script nonce="${nonce}">document.getElementById('pay').submit()</script>`
      : `<form class="paymentWidgets" action="/api/payments/return/${id}" data-brands="${html(page.brands)}"></form><script nonce="${nonce}" src="${html(page.script)}"></script>`
  const from = page.kind === 'widget' ? new URL(page.script).origin : ''
  return {
    html: `<!doctype html><html lang="${language}" dir="${language === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title}</title></head><body style="font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;text-align:center">${body}</body></html>`,
    // The page loads nothing from anywhere else. The browser holds redirects after a posted form to "form-action"
    // too, and companies and banks send the guest on to other hosts: so any https address.
    securityPolicy:
      page.kind === 'post'
        ? `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; form-action https:; frame-ancestors 'none'`
        : `default-src 'self'; script-src 'nonce-${nonce}' 'strict-dynamic'; style-src 'self' 'unsafe-inline' ${from}; img-src 'self' data: https:; connect-src 'self' ${from}; frame-src https:; form-action 'self' https:; frame-ancestors 'none'`,
  }
}

/**
 * The guest's browser is back. What it brings is not believed: a company that posts proof with it is read like a
 * webhook, and the page the guest lands on asks the company.
 */
export async function returnedGuest(services: Services, id: string, message: Callback): Promise<string> {
  const row = await attempt(services, id)
  if (message.rawBody) {
    const account = await withSystem(services.db, (tx) =>
      tx
        .selectFrom('payments.gateway')
        .select('id')
        .where('companyId', '=', row.companyId)
        .where('provider', '=', row.provider)
        .executeTakeFirst(),
    )
    if (account) {
      await receiveWebhook(services, account.id, message).catch((error: Error) =>
        services.log.warn({ error: error.message }, 'What came back with the guest could not be read'),
      )
    }
  }
  const cancelled = new URLSearchParams(message.query).get('cancelled')
  return cancelled ? withParam(row.back, 'cancelled=1') : row.back
}
