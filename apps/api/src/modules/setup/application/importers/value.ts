import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../../platform/context.ts'
import {
  adjustLoyalty,
  bringOverGiftCard,
  findOrCreateGuest,
  lookupGuests,
  loyaltyFor,
  takeBackGiftCard,
  takeBackImportedGuest,
} from '../../../guests/index.ts'
import { plain, readDate, readNumber } from '../../domain/parse.ts'
import { bad, eachRow, type Importer, onceEach, type Written } from './types.ts'

const known = async (ctx: Ctx, phone: string) => (await lookupGuests(ctx, phone))[0]

const phoneOf = (text: string | undefined) => {
  const typed = plain(text)
  if (!typed) return null
  const phone = normalisePhone(typed)
  if (!phone) throw bad('phone', 'not_valid')
  return phone
}

export const giftCardImporter: Importer = {
  permission: 'guests.credit',

  async run(ctx, input) {
    const written: Written[] = []
    const once = onceEach('code')
    const rows = await eachRow(
      ctx,
      input,
      (c) => `…${plain(c.code).slice(-4)}`,
      async (cells) => {
        const code = plain(cells.code)
        if (!code) throw bad('code', 'needed')
        // The till takes codes of up to 40 characters, and a very short one could be guessed.
        if (code.replace(/[^a-z0-9]/gi, '').length < 4 || code.length > 40) throw bad('code', 'not_valid')
        once(code.toUpperCase())
        const balance = readNumber(cells.balance)
        if (balance === undefined) throw bad('balance', 'needed')
        if (!(balance > 0) || balance > 100_000) throw bad('balance', 'not_a_number')
        const expiresOn = readDate(cells.expiresOn)
        if (expiresOn === null) throw bad('expiresOn', 'not_a_date')
        const phone = phoneOf(cells.phone)
        const card = await bringOverGiftCard(ctx, {
          code,
          amountFils: Math.round(balance * 100),
          expiresOn: expiresOn ?? null,
          guestId: phone ? ((await known(ctx, phone))?.id ?? null) : null,
        })
        // Only the last four characters are kept here: the code itself is money.
        written.push({ what: 'gift_card', recordId: card.id, name: `…${code.slice(-4)}`, action: 'created' })
        return 'create'
      },
    )
    return { rows, written }
  },

  async undo(ctx, change) {
    return (await takeBackGiftCard(ctx, change.recordId)) ? 'removed' : 'used'
  },
}

export const pointsImporter: Importer = {
  permission: 'guests.loyalty',

  async run(ctx, input) {
    const written: Written[] = []
    const once = onceEach('phone')
    const rows = await eachRow(
      ctx,
      input,
      (c) => c.name || c.phone || '',
      async (cells) => {
        const phone = phoneOf(cells.phone)
        if (!phone) throw bad('phone', 'needed')
        once(phone)
        const points = readNumber(cells.points)
        if (points === undefined) throw bad('points', 'needed')
        if (!Number.isInteger(points) || points <= 0 || points > 1_000_000)
          throw bad('points', 'not_a_number')
        const before = await known(ctx, phone)
        const guest =
          before ??
          (await findOrCreateGuest(ctx, {
            name: plain(cells.name) || phone,
            phone,
            language: 'en',
            source: 'import',
          }))
        // A guest who has points already was brought over before, or has earned them here: adding would double.
        if ((await loyaltyFor(ctx, guest.id)).points > 0) throw bad('points', 'has_balance')
        await adjustLoyalty(ctx, guest.id, { amount: points, reason: 'Brought over from the old system' })
        written.push({
          what: 'points',
          recordId: guest.id,
          name: plain(cells.name) || phone,
          action: before ? 'updated' : 'created',
          data: { points },
        })
        return before ? 'update' : 'create'
      },
    )
    return { rows, written }
  },

  async undo(ctx, change) {
    const points = change.data.points as number
    if ((await loyaltyFor(ctx, change.recordId)).points < points) return 'used'
    await adjustLoyalty(ctx, change.recordId, { amount: -points, reason: 'Import undone' })
    if (change.action === 'created') await takeBackImportedGuest(ctx, change.recordId, null)
    return 'removed'
  },
}
