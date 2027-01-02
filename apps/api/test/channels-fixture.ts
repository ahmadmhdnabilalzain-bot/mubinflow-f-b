import { type AppInput, channelsApi, identityApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { signTest } from '../src/modules/channels/infrastructure/apps.ts'
import type { TestApp, TestCompany } from './harness.ts'
import type { SeededMenu } from './menu-fixture.ts'

export const appInput = (changes: Partial<AppInput> = {}): AppInput => ({
  app: 'talabat',
  name: 'Talabat',
  mode: 'test',
  vatSeller: 'restaurant',
  rules: {
    autoAccept: false,
    autoMaxFils: 50_000,
    autoMaxCooking: 20,
    autoHoldNotes: true,
    alertAfterMinutes: 2,
    lateAfterMinutes: 10,
    whenCutOff: 'refuse',
    packagingFils: 150,
  },
  terms: { commissionBp: 2_500, commissionOn: 'full_price', feePerOrderFils: 0 },
  pricing: { markupBp: 0, roundToFils: 1 },
  ...changes,
})

export async function registerForVat(company: TestCompany): Promise<void> {
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
}

/** One app account of the test kind, and the secret its calls are signed with. */
export async function seedApp(company: TestCompany, changes: Partial<AppInput> = {}) {
  const id = newId()
  await company.owner.call(channelsApi.saveApp, { params: { id }, body: appInput(changes) })
  const { secret } =
    (changes.mode ?? 'test') === 'test'
      ? await company.owner.call(channelsApi.newWebhookSecret, { params: { id } })
      : { secret: '' }
  return { id, secret }
}

export interface TestLine {
  sku: string
  name: string
  qty?: number
  unitFils: number
  options?: { sku: string; name: string; qty?: number; priceFils: number }[]
  note?: string
}

export const margherita = (menu: SeededMenu, qty = 1): TestLine => ({
  sku: menu.items.margherita,
  name: 'Margherita',
  qty,
  unitFils: 4_500,
  options: [{ sku: menu.options.Regular as string, name: 'Regular', priceFils: 0 }],
})
export const latte = (menu: SeededMenu, qty = 1): TestLine => ({
  sku: menu.items.latte,
  name: 'Latte',
  qty,
  unitFils: 2_000,
  options: [{ sku: menu.options['Full fat'] as string, name: 'Full fat', priceFils: 0 }],
})

export function orderMessage(
  at: Date,
  ref: string,
  lines: TestLine[],
  changes: Record<string, unknown> = {},
) {
  const sum = lines.reduce(
    (s, l) =>
      s + (l.qty ?? 1) * (l.unitFils + (l.options ?? []).reduce((o, x) => o + (x.qty ?? 1) * x.priceFils, 0)),
    0,
  )
  return {
    type: 'order',
    ref,
    code: ref,
    placedAt: at.toISOString(),
    lines: lines.map((l) => ({
      ...l,
      qty: l.qty ?? 1,
      options: (l.options ?? []).map((o) => ({ qty: 1, ...o })),
    })),
    totalFils: sum - Number(changes.discountFils ?? 0),
    ...changes,
  }
}

/** Calls the webhook as the app would. */
export async function deliver(
  t: TestApp,
  app: { id: string; secret: string },
  message: unknown,
  options: { secret?: string; at?: Date } = {},
): Promise<number> {
  const body = JSON.stringify(message)
  const response = await t.app.http.inject({
    method: 'POST',
    url: `/api/channels/webhook/${app.id}`,
    headers: {
      'content-type': 'application/json',
      ...signTest(options.secret ?? app.secret, body, options.at ?? t.clock.now()),
    },
    payload: body,
  })
  return response.statusCode
}
