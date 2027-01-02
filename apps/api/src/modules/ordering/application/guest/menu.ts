import {
  type Channel,
  type GuestItem,
  type GuestMenu,
  type GuestPlace,
  type SellableItem,
  ShownDishFacts,
} from '@mubinflow/contracts'
import { businessDay, guideRateFresh, localDate } from '@mubinflow/core'
import { DAILY_KCAL, USD_PEG } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../../platform/context.ts'
import { approvedTranslations, menuStyle, sellableMenu } from '../../../catalog/index.ts'
import { mayServe } from '../../../compliance/index.ts'
import { getBranch } from '../../../identity/index.ts'
import { feeProfile } from '../../../tax/index.ts'
import { offGuestMenus } from '../../infrastructure/guest-exclusions.ts'
import { guestSettings, visitData } from './visit.ts'

export const CHANNEL_OF = { table: 'table_qr', shop: 'web', kiosk: 'kiosk' } as const satisfies Record<
  GuestPlace,
  Channel
>

const isAlcohol = (i: SellableItem) => i.containsAlcohol || i.type === 'alcohol'

const FACTS = Object.keys(ShownDishFacts.shape) as (keyof ShownDishFacts)[]
/** The facts the dish has, without the fields it does not. */
const shownFacts = (item: SellableItem): ShownDishFacts =>
  Object.fromEntries(FACTS.flatMap((f) => (item[f] === undefined ? [] : [[f, item[f]]])))

/**
 * The menu as a guest may order it: nothing about costs, stations or stock counts. Alcohol and shisha are left off
 * the online shop, and shown as not served now outside the hours and days they may be.
 */
export async function menuFor(
  ctx: Ctx,
  place: GuestPlace,
  brandId?: string,
  /** The venue said yes to drink somewhere else than here, as when it is ordered ahead with a booking. */
  drinkAllowed = false,
): Promise<GuestMenu> {
  const channel = CHANNEL_OF[place]
  const menu = await sellableMenu(ctx, { channel, brandId })
  const served = async (kind: 'alcohol' | 'shisha') => (await mayServe(ctx, { kind, channel })).allowed
  // Until the owner lets guests order drink by themselves, their own menu does not show it: a public menu is
  // advertising. Outside the hours it is shown as not served now.
  const asked =
    menu.items.some(isAlcohol) && place !== 'shop' ? await mayServe(ctx, { kind: 'alcohol', channel }) : null
  const alcohol = !!asked?.allowed
  const hideAlcohol = place === 'shop' || (asked?.reason === 'not_self_order' && !drinkAllowed)
  const shisha = menu.items.some((i) => i.type === 'shisha') && place !== 'shop' && (await served('shisha'))

  // An open-price item is a charge staff put on a bill, such as entry or a minimum spend: it is never offered.
  const notForGuests = (i: SellableItem) =>
    i.soldBy === 'open' || (hideAlcohol && isAlcohol(i)) || (place === 'shop' && i.type === 'shisha')
  // A sunbed or a day pass is sold by booking a place: ordered here it would be charged and no place kept.
  const booked = await offGuestMenus(ctx)
  const hidden = new Set(menu.items.filter((i) => booked.has(i.id) || notForGuests(i)).map((i) => i.id))
  const items = menu.items
    .filter((i) => !hidden.has(i.id))
    .map((i): GuestItem => {
      const notNow = (isAlcohol(i) && !alcohol) || (i.type === 'shisha' && !shisha)
      return {
        ...shownFacts(i),
        ...(i.notYet ? { notYet: true } : {}),
        id: i.id,
        name: i.name,
        nameAr: i.nameAr,
        description: i.description,
        descriptionAr: i.descriptionAr,
        type: i.type,
        priceFils: i.priceFils,
        soldBy: i.soldBy,
        priceUnit: i.priceUnit,
        minQty: i.minQty,
        perPerson: i.perPerson,
        marketPrice: i.marketPrice,
        priced: i.priced,
        usualPriceFils: i.usualPriceFils,
        noVat: i.vatCategory !== 'S',
        imageFileId: i.imageFileId,
        pictureCredit: i.pictureCredit,
        ...(i.pictureMade ? { pictureMade: true } : {}),
        ...(i.portionGrams ? { portionGrams: i.portionGrams } : {}),
        ...(i.pieces ? { pieces: i.pieces } : {}),
        ...(i.sizePhotoFileId ? { sizePhotoFileId: i.sizePhotoFileId } : {}),
        // The menu counts what the recipe holds too, also where nobody marked the dish with it.
        allergens: i.allergens,
        allergensKnown: known(i),
        substituteAllergens: i.substituteAllergens,
        diets: i.diets,
        containsAlcohol: i.containsAlcohol,
        containsPork: i.containsPork,
        ...(i.forChildren ? { forChildren: true } : {}),
        minAge: i.minAge,
        calories: i.calories,
        ...(i.healthyApproved ? { healthyApproved: true } : {}),
        ...(i.nutriMark ? { nutriMark: i.nutriMark } : {}),
        soldOut: i.soldOut,
        // Weighed things are agreed with a person.
        askStaff:
          i.priced === false ? 'market' : i.soldBy === 'weight' ? 'by_weight' : notNow ? 'not_now' : null,
        needsId: isAlcohol(i) || i.type === 'shisha' || i.minAge !== null,
        groups: i.groups.map((g) => ({
          id: g.id,
          kind: g.kind,
          name: g.name,
          nameAr: g.nameAr,
          min: g.min,
          max: g.max,
          ...(g.onMenu ? { onMenu: true } : {}),
          spice: g.spice,
          options: g.options.map(({ removesTag: _tag, ...option }) => option),
        })),
        comboSteps: i.comboSteps.map((s) => ({
          ...s,
          choices: s.choices.filter((c) => !hidden.has(c.itemId)),
        })),
      }
    })
  const shown = new Set(items.map((i) => i.id))
  const sections = menu.menus
    .flatMap((m) => m.sections)
    .map((s) => ({ ...s, itemIds: s.itemIds.filter((id) => shown.has(id)) }))
    .filter((s) => s.itemIds.length > 0)
  const translations = await approvedTranslations(ctx, [
    ...sections.map((s) => s.id),
    ...items.flatMap((i) => [i.id, ...i.groups.flatMap((g) => [g.id, ...g.options.map((o) => o.id)])]),
  ])
  const fees = await feeProfile(ctx, { channel })
  const guide = await guideRates(ctx)
  return {
    ...(guide.length > 0 ? { guide } : {}),
    style: await menuStyle(ctx),
    fees: {
      vatBp: fees.vatBp,
      serviceChargeBp: fees.serviceChargeBp,
      municipalityFeeBp: fees.municipalityFeeBp,
      priceBasis: fees.priceBasis,
    },
    today: businessDay(ctx.now, (await getBranch(ctx)).closingHour),
    sections,
    items,
    ...(items.some((i) => i.calories !== null) ? { dailyKcal: DAILY_KCAL } : {}),
    ...(Object.keys(translations).length > 0 ? { translations } : {}),
  }
}

export const guestMenu = (ctx: Ctx, brandId?: string) => menuFor(ctx, visitData(ctx).place, brandId)

/** Sizes and things left out add nothing to a dish. Every other question, and what it asks in turn, has to be checked. */
function known(item: SellableItem): boolean {
  const groups = item.groups.flatMap((g) => [g, ...g.options.flatMap((o) => o.followUp ?? [])])
  return (
    item.allergensConfirmed &&
    groups.every((g) => g.kind === 'size' || g.kind === 'remove' || g.allergensChecked)
  )
}

/** Dollars at the official peg; other currencies as the venue typed them, while they are recent and say where from. */
async function guideRates(ctx: Ctx): Promise<NonNullable<GuestMenu['guide']>> {
  const { on, source, asOf, rates } = (await guestSettings(ctx)).guidePrices
  if (!on) return []
  const typed = source && asOf && guideRateFresh(asOf, localDate(ctx.now)) ? rates : []
  return [
    { code: 'USD', rateMicros: USD_PEG.aedMicrosPerUsd, source: USD_PEG.source, asOf: USD_PEG.validFrom },
    ...typed.flatMap((r) => (r.code === 'USD' ? [] : [{ ...r, source: source ?? '', asOf: asOf ?? '' }])),
  ]
}
