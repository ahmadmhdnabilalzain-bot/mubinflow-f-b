/** What a package still covers today for the people in one room, and how much of a bill it takes. */
export function packageUse(input: {
  perPersonFils: number
  persons: number
  usedFils: number
  openFils: number
  children?: number
  /** Null: a child counts like an adult. */
  childFils?: number | null | undefined
  /** The part of the bill the package may pay, when some dishes are left out of it. */
  coveredFils?: number | undefined
  limitPerBillFils?: number | null | undefined
}): { leftFils: number; useFils: number } {
  const persons = Math.max(1, input.persons)
  const children = input.childFils == null ? 0 : Math.min(persons, input.children ?? 0)
  const allowance = input.perPersonFils * (persons - children) + (input.childFils ?? 0) * children
  const leftFils = Math.max(0, allowance - input.usedFils)
  const useFils = Math.min(
    leftFils,
    input.openFils,
    input.coveredFils ?? input.openFils,
    input.limitPerBillFils ?? leftFils,
  )
  return { leftFils, useFils: Math.max(0, useFils) }
}
