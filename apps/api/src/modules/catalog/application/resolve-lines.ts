import type { Allergen, Channel, SellableItem } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import {
  allergensWith,
  checkOptions,
  type LineRequest,
  lineAmount,
  SelectionError,
} from '../domain/selection.ts'
import { sellableMenu } from './sellable-menu.ts'

export interface ResolvedOption {
  optionId: string
  name: string
  nameAr: string | null
  qty: number
  /** For one unit of the option. */
  priceFils: Fils
  removesTag: string | null
  onSide?: boolean
}

export interface ResolvedPart {
  item: SellableItem
  options: ResolvedOption[]
  /** Allergens with the chosen options taken into account. */
  allergens: Allergen[]
}

/** One requested line, checked against the live menu and priced. Nothing is stored. */
export interface ResolvedLine extends ResolvedPart {
  qty: number
  unitPriceFils: Fils
  optionsFils: Fils
  /** Before discounts. */
  grossFils: Fils
  /** The dishes of a set menu, in step order. Each goes to its own kitchen station. */
  parts: (ResolvedPart & { stepId: string; surchargeFils: Fils })[]
}

/**
 * Checks and prices order lines. The only way prices enter an order, so a phone can never send its own price.
 * Throws a 409 with the code and the name of what is wrong.
 */
export async function resolveLines(
  ctx: Ctx,
  input: {
    channel: Channel
    brandId?: string
    areaId?: string | undefined
    guestTags?: readonly string[] | undefined
    /** When the order is wanted, if that is later. */
    at?: Date | undefined
    lines: readonly LineRequest[]
  },
): Promise<ResolvedLine[]> {
  const { items } = await sellableMenu(ctx, input)
  const byId = new Map(items.map((i) => [i.id, i]))
  const part = (menuItemId: string, chosen: LineRequest['options']): ResolvedPart => {
    const item = byId.get(menuItemId)
    if (!item) throw new SelectionError('not_sold_here', menuItemId)
    if (item.soldOut) throw new SelectionError('sold_out', item.name, { aboutAr: item.nameAr, left: 0 })
    const picked = checkOptions(item.groups, chosen)
    return {
      item,
      options: picked.map(({ option, qty, onSide }) => ({
        optionId: option.id,
        name: option.name,
        nameAr: option.nameAr,
        qty,
        priceFils: option.priceFils,
        removesTag: option.removesTag,
        ...(onSide ? { onSide } : {}),
      })),
      // What an option takes out cannot take out what is there because of a substitute.
      allergens: [
        ...new Set([
          ...allergensWith(
            item,
            picked.map((p) => p.option),
          ),
          ...item.substituteAllergens,
        ]),
      ],
    }
  }
  const sumOptions = (options: readonly ResolvedOption[]) =>
    options.reduce((s, o) => s + o.priceFils * o.qty, 0)

  try {
    return input.lines.map((request) => {
      const main = part(request.menuItemId, request.options)
      const { item } = main
      if (item.soldBy !== 'weight' && request.qty % 1_000 !== 0) {
        throw new SelectionError('whole_portions_only', item.name)
      }
      if (item.remaining !== null && request.qty > item.remaining * 1_000) {
        throw new SelectionError('sold_out', item.name, { aboutAr: item.nameAr, left: item.remaining })
      }
      if (item.soldBy === 'portion' && request.qty < (item.minQty ?? 1) * 1_000) {
        throw new SelectionError('minimum_portions', item.name)
      }
      // A price typed by a person: an open amount, or a market price nobody has set today.
      const typed = item.soldBy === 'open' || item.priced === false
      if (typed && request.openPriceFils === undefined) {
        throw new SelectionError('price_needed', item.name)
      }
      const parts = item.comboSteps.flatMap((step) => {
        const chosen = (request.choices ?? []).filter((c) => c.stepId === step.id)
        if (chosen.length < step.min || chosen.length > step.max) {
          throw new SelectionError('combo_incomplete', step.name)
        }
        return chosen.map((c) => {
          const allowed = step.choices.find((x) => x.itemId === c.menuItemId)
          if (!allowed) throw new SelectionError('option_unknown', c.menuItemId)
          return { ...part(c.menuItemId, c.options), stepId: step.id, surchargeFils: allowed.surchargeFils }
        })
      })
      const unitPriceFils = typed ? (request.openPriceFils ?? 0) : item.priceFils
      const optionsFils =
        sumOptions(main.options) + parts.reduce((s, p) => s + p.surchargeFils + sumOptions(p.options), 0)
      return {
        ...main,
        allergens: [...new Set([...main.allergens, ...parts.flatMap((p) => p.allergens)])],
        qty: request.qty,
        unitPriceFils,
        optionsFils,
        grossFils: lineAmount(item, unitPriceFils, optionsFils, request.qty),
        parts,
      }
    })
  } catch (error) {
    if (error instanceof SelectionError) {
      throw new AppError(409, error.problem, `${error.about}: ${error.problem.replaceAll('_', ' ')}`, {
        about: error.about,
        ...error.short,
      })
    }
    throw error
  }
}
