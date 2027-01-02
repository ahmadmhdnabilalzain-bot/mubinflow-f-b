/** What a package still covers today for the people in one room, and how much of a bill it takes. */
export function packageUse(input: {
  perPersonFils: number
  persons: number
  usedFils: number
  openFils: number
}): { leftFils: number; useFils: number } {
  const leftFils = Math.max(0, input.perPersonFils * Math.max(1, input.persons) - input.usedFils)
  return { leftFils, useFils: Math.min(leftFils, Math.max(0, input.openFils)) }
}
