/**
 * Repair or replace: a rule of thumb from what a machine has cost, how often it broke and how old it is. Our own
 * advice, not a rule of law; the page says what it rests on.
 */
import type { EquipmentAdvice, EquipmentReason } from '@mubinflow/contracts'

export interface MachineFacts {
  /** Null when the day it was bought is not written down. */
  ageMonths: number | null
  newPriceFils: number | null
  lifeYears: number | null
  /** The last twelve months. */
  repairs: number
  repairCostFils: number
  daysOut: number
}

export function adviseMachine(m: MachineFacts): { advice: EquipmentAdvice; reasons: EquipmentReason[] } {
  const share = m.newPriceFils ? m.repairCostFils / m.newPriceFils : 0
  const old = m.ageMonths !== null && m.lifeYears !== null && m.ageMonths >= m.lifeYears * 12
  const reasons: EquipmentReason[] = []
  if (share >= 0.25) reasons.push('cost')
  if (m.repairs >= 2) reasons.push('often')
  if (m.daysOut >= 7) reasons.push('days_out')
  if (old) reasons.push('old')
  const replace =
    share >= 0.5 || (old && (m.repairs >= 2 || share >= 0.25)) || (m.repairs >= 3 && m.daysOut >= 14)
  return { advice: replace ? 'replace' : reasons.length ? 'watch' : 'keep', reasons }
}
