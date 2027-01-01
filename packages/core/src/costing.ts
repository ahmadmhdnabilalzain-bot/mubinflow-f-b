import { type BasisPoints, type Fils, roundDiv } from './money.ts'
import type { QtyMilli } from './units.ts'

/** Cost of one base unit (1 g, 1 ml, 1 piece) in millionths of a dirham. AED 1 per kg = 1000. */
export type UnitCostMicro = number
/** An amount in millionths of a dirham, used while adding up a recipe. 1 fils = 10_000. */
export type MicroAed = number

const MICRO_PER_FILS = 10_000n

export function microToFils(micro: MicroAed): Fils {
  return Number(roundDiv(BigInt(Math.round(micro)), MICRO_PER_FILS))
}

/** Unit cost from a supplier bill line: what was paid (without recoverable VAT) for how much. */
export function unitCostFrom(netFils: Fils, qty: QtyMilli): UnitCostMicro {
  if (qty <= 0) throw new RangeError('Quantity must be more than zero')
  return Number(roundDiv(BigInt(netFils) * MICRO_PER_FILS * 1_000n, BigInt(qty)))
}

export function costOf(qty: QtyMilli, unitCost: UnitCostMicro): MicroAed {
  return Number(roundDiv(BigInt(qty) * BigInt(unitCost), 1_000n))
}

export interface PricedReceipt {
  /** ISO date of the supplier bill. */
  date: string
  netFils: Fils
  qty: QtyMilli
}

export type CostingMethod =
  | { kind: 'last_bill' }
  /** weighted: total paid divided by total quantity. simple: plain average of the unit prices. */
  | { kind: 'average_of_last'; bills: number; weighting: 'weighted' | 'simple' }
  | { kind: 'weighted_average' }

/** Ingredient cost from supplier bills, newest first or in any order. Null when nothing was ever bought. */
export function costFromBills(
  receipts: readonly PricedReceipt[],
  method: Exclude<CostingMethod, { kind: 'weighted_average' }>,
): UnitCostMicro | null {
  const usable = receipts
    .map((r, index) => ({ ...r, index }))
    .filter((r) => r.qty > 0)
    .sort((a, b) => (a.date === b.date ? b.index - a.index : a.date < b.date ? 1 : -1))
  const count = method.kind === 'last_bill' ? 1 : method.bills
  if (!Number.isInteger(count) || count < 1) throw new RangeError('At least one bill is needed')
  const chosen = usable.slice(0, count)
  if (chosen.length === 0) return null
  if (method.kind === 'average_of_last' && method.weighting === 'simple') {
    const sum = chosen.reduce((s, r) => s + BigInt(unitCostFrom(r.netFils, r.qty)), 0n)
    return Number(roundDiv(sum, BigInt(chosen.length)))
  }
  return unitCostFrom(
    chosen.reduce((s, r) => s + r.netFils, 0),
    chosen.reduce((s, r) => s + r.qty, 0),
  )
}

/** Moving weighted average after a delivery. Stock at or below zero takes the new price. */
export function movingAverage(
  onHand: { qty: QtyMilli; unitCost: UnitCostMicro },
  received: { qty: QtyMilli; unitCost: UnitCostMicro },
): UnitCostMicro {
  if (received.qty <= 0) return onHand.unitCost
  if (onHand.qty <= 0) return received.unitCost
  const value =
    BigInt(onHand.qty) * BigInt(onHand.unitCost) + BigInt(received.qty) * BigInt(received.unitCost)
  return Number(roundDiv(value, BigInt(onHand.qty) + BigInt(received.qty)))
}

export interface RecipeComponent {
  ingredientId: string
  /** Usable quantity that ends up in the dish. */
  qty: QtyMilli
  /** Usable share after trimming and cooking; 10000 = nothing lost. */
  yieldBp: BasisPoints
}

export interface RecipeDefinition {
  /** What the recipe makes: one portion = 1 piece = 1000, or for a prep item its batch size. */
  outputQty: QtyMilli
  components: readonly RecipeComponent[]
}

/** Quantity that has to leave the store room to end up with the usable quantity. */
export function grossQty(qty: QtyMilli, yieldBp: BasisPoints): QtyMilli {
  if (yieldBp <= 0 || yieldBp > 10_000) throw new RangeError('Yield must be above 0% and at most 100%')
  return Number(roundDiv(BigInt(qty) * 10_000n, BigInt(yieldBp)))
}

export type IngredientSource =
  { kind: 'bought'; unitCost: UnitCostMicro | null } | { kind: 'prepared'; recipe: RecipeDefinition }

export interface RecipeCost {
  /** Cost of the whole output. */
  totalMicro: MicroAed
  components: { ingredientId: string; costMicro: MicroAed; grossQty: QtyMilli }[]
  /** Bought ingredients without any price yet. The cost is understated while this is not empty. */
  missing: string[]
}

/** Costs a recipe, going down through prep items. Throws if a prep item contains itself. */
export function costRecipe(
  recipe: RecipeDefinition,
  source: (ingredientId: string) => IngredientSource | undefined,
  path: readonly string[] = [],
): RecipeCost {
  const missing = new Set<string>()
  const components = recipe.components.map((component) => {
    const { ingredientId } = component
    if (path.includes(ingredientId)) {
      throw new RangeError(`Recipe loop: ${[...path, ingredientId].join(' > ')}`)
    }
    const gross = grossQty(component.qty, component.yieldBp)
    const from = source(ingredientId)
    if (!from || (from.kind === 'bought' && from.unitCost === null)) {
      missing.add(ingredientId)
      return { ingredientId, grossQty: gross, costMicro: 0 }
    }
    if (from.kind === 'bought') {
      return { ingredientId, grossQty: gross, costMicro: costOf(gross, from.unitCost ?? 0) }
    }
    if (from.recipe.outputQty <= 0) throw new RangeError(`Prep item ${ingredientId} makes nothing`)
    const inner = costRecipe(from.recipe, source, [...path, ingredientId])
    for (const id of inner.missing) missing.add(id)
    const costMicro = Number(
      roundDiv(BigInt(inner.totalMicro) * BigInt(gross), BigInt(from.recipe.outputQty)),
    )
    return { ingredientId, grossQty: gross, costMicro }
  })
  return {
    totalMicro: components.reduce((s, c) => s + c.costMicro, 0),
    components,
    missing: [...missing],
  }
}

export interface ItemProfitInput {
  /** Selling price without VAT, service charge and fees. */
  netPriceFils: Fils
  ingredientCostFils: Fils
  packagingCostFils?: Fils
  commissionFils?: Fils
  paymentCostFils?: Fils
}

export function itemProfit(input: ItemProfitInput): { profitFils: Fils; marginBp: BasisPoints } {
  const cost =
    input.ingredientCostFils +
    (input.packagingCostFils ?? 0) +
    (input.commissionFils ?? 0) +
    (input.paymentCostFils ?? 0)
  const profitFils = input.netPriceFils - cost
  const marginBp =
    input.netPriceFils > 0 ? Number(roundDiv(BigInt(profitFils) * 10_000n, BigInt(input.netPriceFils))) : 0
  return { profitFils, marginBp }
}
