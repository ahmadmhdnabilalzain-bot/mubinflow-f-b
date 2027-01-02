import { allocate } from './money.ts'

/**
 * A fair split of one bill between the people at the table: drinkers pay the drinks, a shared dish goes over those
 * who shared it, children pay nothing. The shares add up to the bill to the fil, whatever was paid already.
 */

export interface FairLine {
  id: string
  amountFils: number
  /** Goes over the people who drink, unless somebody says who had it. */
  alcohol: boolean
}

export interface FairPerson {
  id: string
  child: boolean
  drinks: boolean
}

export interface FairShare {
  id: string
  /** What this person's part of the whole bill comes to. */
  shareFils: number
  paidFils: number
  /** What they still pay. All of these add up to what is open on the bill. */
  dueFils: number
}

/** Who has a part in a line: those named for it, else the drinkers for a drink, else every adult. */
export function sharersOf(
  line: FairLine,
  people: readonly FairPerson[],
  named: readonly string[] = [],
): string[] {
  const adults = people.filter((p) => !p.child)
  const chosen = adults.filter((p) => named.includes(p.id))
  const drinkers = line.alcohol ? adults.filter((p) => p.drinks) : []
  const sharers = chosen.length ? chosen : drinkers.length ? drinkers : adults
  return sharers.map((p) => p.id)
}

export function fairShares(input: {
  lines: readonly FairLine[]
  people: readonly FairPerson[]
  /** By line id: who had it. A line not listed goes by the rules of sharersOf. */
  sharing?: Readonly<Record<string, readonly string[]>>
  /** The bill with its charges and rounding, which go over the people as their dishes do. */
  totalFils: number
  /** By person id: what they have paid of this bill. */
  paid?: Readonly<Record<string, number>>
  /** What is still to pay, when money was also taken that belongs to no person here. */
  openFils?: number
}): FairShare[] {
  const { people, totalFils, paid = {} } = input
  const adults = people.filter((p) => !p.child)
  if (adults.length === 0) throw new RangeError('Somebody at the table has to pay')

  const weight = new Map<string, number>()
  for (const line of input.lines) {
    const sharers = sharersOf(line, people, input.sharing?.[line.id])
    const parts = allocate(
      line.amountFils,
      sharers.map(() => 1),
    )
    for (const [i, id] of sharers.entries()) weight.set(id, (weight.get(id) ?? 0) + (parts[i] ?? 0))
  }
  const shares = allocate(
    totalFils,
    adults.map((p) => Math.max(0, weight.get(p.id) ?? 0)),
  )
  const shareOf = new Map(adults.map((p, i) => [p.id, shares[i] ?? 0]))

  const paidBy = (id: string) => paid[id] ?? 0
  const paidAll = people.reduce((sum, p) => sum + paidBy(p.id), 0)
  const open = input.openFils ?? Math.max(0, totalFils - paidAll)
  // Dishes added after somebody paid, or money taken another way: what is open goes by what each still lacks.
  const lacking = adults.map((p) => Math.max(0, (shareOf.get(p.id) ?? 0) - paidBy(p.id)))
  const dues = allocate(open, lacking.some((d) => d > 0) ? lacking : shares)
  const dueOf = new Map(adults.map((p, i) => [p.id, dues[i] ?? 0]))

  return people.map((p) => ({
    id: p.id,
    shareFils: shareOf.get(p.id) ?? 0,
    paidFils: paidBy(p.id),
    dueFils: dueOf.get(p.id) ?? 0,
  }))
}

export interface FairPlanShape<P extends FairPerson> {
  people: P[]
  sharing: Record<string, string[]>
}

/**
 * Says that a person had a line, or did not. Taking the last one off puts the line back to the rule for it, so that a
 * dish is never left to nobody.
 */
export function toggleSharer<P extends FairPerson>(
  plan: FairPlanShape<P>,
  line: FairLine,
  personId: string,
): FairPlanShape<P> {
  const now = sharersOf(line, plan.people, plan.sharing[line.id])
  const next = now.includes(personId) ? now.filter((id) => id !== personId) : [...now, personId]
  const { [line.id]: _before, ...others } = plan.sharing
  return { ...plan, sharing: next.length ? { ...others, [line.id]: next } : others }
}

/** Takes a person off the table, and off every line. The last adult stays: somebody has to pay. */
export function removePerson<P extends FairPerson>(
  plan: FairPlanShape<P>,
  personId: string,
): FairPlanShape<P> {
  const people = plan.people.filter((p) => p.id !== personId)
  if (!people.some((p) => !p.child)) return plan
  const sharing = Object.fromEntries(
    Object.entries(plan.sharing)
      .map(([line, ids]) => [line, ids.filter((id) => id !== personId)] as const)
      .filter(([, ids]) => ids.length > 0),
  )
  return { people, sharing }
}
