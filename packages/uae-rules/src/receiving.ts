import { type Dated, inForce } from './rule.ts'

/** Warmest a delivery may arrive, in tenths of a degree Celsius. */
export interface ReceivingRule extends Dated {
  storage: 'chilled' | 'frozen'
  maxTenthC: number
}

export const RECEIVING_RULES: readonly ReceivingRule[] = [
  {
    storage: 'chilled',
    maxTenthC: 50,
    validFrom: '2019-01-01',
    source: 'Dubai Municipality Food Code',
    confidence: 'official',
  },
  {
    storage: 'frozen',
    maxTenthC: -180,
    validFrom: '2019-01-01',
    source: 'Dubai Municipality Food Code',
    confidence: 'official',
  },
]

export function receivingLimit(storage: 'chilled' | 'frozen', day: string): number | undefined {
  return inForce(
    RECEIVING_RULES.filter((r) => r.storage === storage),
    day,
  )?.maxTenthC
}
