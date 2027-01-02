import type { WalletLinks } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { walletLinks } from '../../../platform/wallet/index.ts'
import { getCompany, listBrands } from '../../identity/index.ts'

// Cards a guest keeps in the phone's wallet. The barcode is the regular number, which the till finds a guest by. It
// carries no balance: a card in a wallet is not updated, and an old figure would be argued over at the counter.

type Language = 'en' | 'ar'

async function venueFace(ctx: Ctx, language: Language) {
  const [brand] = await listBrands(ctx)
  const name = brand?.name ?? (await getCompany(ctx)).name
  return { venue: language === 'ar' ? (brand?.nameAr ?? name) : name, color: brand?.color ?? null }
}

export async function memberCard(
  ctx: Ctx,
  guest: { id: string; regularNumber: number | string },
  language: Language,
): Promise<WalletLinks> {
  const ar = language === 'ar'
  const number = String(guest.regularNumber)
  return walletLinks(
    ctx.services,
    {
      kind: 'loyalty',
      serial: guest.id,
      ...(await venueFace(ctx, language)),
      title: ar ? 'بطاقة العضوية' : 'Member card',
      language,
      barcode: number,
      fields: [{ key: 'number', label: ar ? 'رقم العضوية' : 'Member number', value: number }],
    },
    ctx.now,
  )
}

export async function planCard(
  ctx: Ctx,
  plan: {
    id: string
    name: string
    nameAr: string | null
    periodEnd: string
    guest: { regularNumber: number | string }
  },
  language: Language,
): Promise<WalletLinks> {
  const ar = language === 'ar'
  const number = String(plan.guest.regularNumber)
  return walletLinks(
    ctx.services,
    {
      kind: 'pass',
      serial: plan.id,
      ...(await venueFace(ctx, language)),
      title: ar ? (plan.nameAr ?? plan.name) : plan.name,
      language,
      barcode: number,
      fields: [{ key: 'number', label: ar ? 'رقم العضوية' : 'Member number', value: number }],
    },
    ctx.now,
  )
}
