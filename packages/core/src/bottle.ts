/** What is left in an open bottle, from what it weighs now. Never below empty or above full. */
export function openBottleQty(
  weighsG: number,
  bottle: { bottleQty: number; fullG: number; tareG: number },
): number {
  const share = (weighsG - bottle.tareG) / (bottle.fullG - bottle.tareG)
  return Math.round(Math.min(1, Math.max(0, share)) * bottle.bottleQty)
}
