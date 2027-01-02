import { fillMessage, formatAed } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { guestContact } from '../../guests/index.ts'
import { type LastOrder, lastOrder, orderAgain, previewOrder, shopLink } from '../../ordering/index.ts'
import {
  asksForPerson,
  asksSameAgain,
  asksToOrder,
  type ChatInput,
  languageOf,
  mentionsAllergy,
  readYes,
} from '../domain/chat.ts'
import { CHAT } from '../domain/chat-texts.ts'
import { end, handOver, keep, openChat, say, staffIsWriting, type Thread } from './chat.ts'

interface Offer {
  language: 'en' | 'ar'
  last: LastOrder
  totalFils: number
}

/** Sends the shop's link, or says a person will answer. */
async function sendShop(ctx: Ctx, thread: Thread, language: 'en' | 'ar', text: 'shop' | 'not_again') {
  const guest = await guestContact(ctx, { phone: thread.phone })
  const link = await shopLink(ctx, guest?.id ?? null)
  if (!link) return handOver(ctx, thread, language)
  await say(ctx, thread, fillMessage(CHAT[language][text], { link }))
}

/** Reads the last order back and asks. Anything the shop would refuse is found out here, before offering it. */
async function offerAgain(ctx: Ctx, thread: Thread, language: 'en' | 'ar') {
  const guest = await guestContact(ctx, { phone: thread.phone })
  // Only the server in charge of the branch takes orders. The shop's link reaches it from anywhere.
  const last = guest && (await runsThisBranch(ctx)) ? await lastOrder(ctx, guest.id) : null
  if (!guest || !last) return sendShop(ctx, thread, language, 'not_again')
  try {
    const would = await previewOrder(ctx, guest.id, thread.phone, last)
    const t = CHAT[language]
    const dishes = would.dishes
      .map((d) => `${d.qty / 1000}× ${(language === 'ar' && d.nameAr) || d.name}`)
      .join(language === 'ar' ? '، ' : ', ')
    const way =
      last.way.kind === 'delivery' ? fillMessage(t.delivery, { address: last.way.address }) : t.pickup
    await keep(ctx, thread, 'reorder', { language, last, totalFils: would.totalFils } satisfies Offer)
    await say(
      ctx,
      thread,
      fillMessage(t.again, { dishes, way, total: `AED ${formatAed(would.totalFils)}` }),
      {
        choices: [
          { id: 'yes', title: t.send_it },
          { id: 'no', title: t.no },
        ],
      },
    )
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    if (error.code === 'allergy') return handOver(ctx, thread, language)
    await sendShop(ctx, thread, language, 'not_again')
  }
}

async function answerOffer(ctx: Ctx, thread: Thread, input: ChatInput, offer: Offer) {
  const t = CHAT[offer.language]
  const yes = readYes(input)
  if (yes === null) return handOver(ctx, thread, offer.language)
  await end(ctx, thread)
  if (!yes) return say(ctx, thread, t.not_sent)
  const guest = await guestContact(ctx, { phone: thread.phone })
  if (!guest) return handOver(ctx, thread, offer.language)
  try {
    const placed = await orderAgain(ctx, guest.id, thread.phone, offer.last, offer.totalFils)
    await say(
      ctx,
      thread,
      placed.payLink
        ? fillMessage(t.pay_to_start, { number: String(placed.orderNumber), link: placed.payLink })
        : fillMessage(t.ordered, { number: String(placed.orderNumber), minutes: String(placed.minutes) }),
    )
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    if (error.code === 'allergy') return handOver(ctx, thread, offer.language)
    // A price changed, the doors closed: they are shown the shop as it is now.
    await sendShop(ctx, thread, offer.language, 'not_again')
  }
}

/** Takes a message about ordering. True when it was one, so that nothing else answers it. */
export async function orderByChat(ctx: Ctx, thread: Thread, input: ChatInput): Promise<boolean> {
  const open = await openChat(ctx, thread)
  const ordering = open?.step === 'reorder'
  const wants = asksToOrder(input.text) || asksSameAgain(input.text)
  const allergy = mentionsAllergy(input.text)
  if (!ordering && !wants && !allergy) return false
  if (await staffIsWriting(ctx, thread)) {
    await end(ctx, thread)
    return true
  }
  const language = ordering ? (open.data as Offer).language : languageOf(input.text)
  // No machine talks about allergies.
  if (allergy || (ordering && asksForPerson(input.text))) await handOver(ctx, thread, language)
  else if (asksSameAgain(input.text)) await offerAgain(ctx, thread, language)
  else if (asksToOrder(input.text)) await sendShop(ctx, thread, language, 'shop')
  else await answerOffer(ctx, thread, input, open?.data as Offer)
  return true
}
