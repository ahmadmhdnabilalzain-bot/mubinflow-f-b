import type { Emirate } from '@mubinflow/contracts'
import { type Dated, inForce } from './rule.ts'

/** Warmest, and where the law says so coldest, a delivery may arrive, in tenths of a degree Celsius. */
export interface ReceivingRule extends Dated {
  storage: 'chilled' | 'frozen'
  maxTenthC: number
  minTenthC?: number
  /** Left out: everywhere. An emirate's own rule adds to the general one. */
  emirate?: Emirate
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
  {
    // The manual states a range for transport. No start date was found in the research.
    storage: 'chilled',
    maxTenthC: 50,
    minTenthC: -30,
    emirate: 'SHJ',
    validFrom: '2019-01-01',
    source: 'Sharjah Food Control Manual, transport: -3 to 5 °C (research 02, §1.1)',
    confidence: 'official',
  },
]

/** The range goods must arrive in, on a day, in an emirate. */
export function receivingRange(
  storage: 'chilled' | 'frozen',
  day: string,
  emirate?: Emirate,
): { maxTenthC: number; minTenthC?: number } | undefined {
  const of = RECEIVING_RULES.filter((r) => r.storage === storage)
  const general = inForce(
    of.filter((r) => !r.emirate),
    day,
  )
  const local = inForce(
    of.filter((r) => r.emirate && r.emirate === emirate),
    day,
  )
  if (!general) return undefined
  const min = local?.minTenthC ?? general.minTenthC
  return {
    maxTenthC: Math.min(general.maxTenthC, local?.maxTenthC ?? general.maxTenthC),
    ...(min === undefined ? {} : { minTenthC: min }),
  }
}

export function receivingLimit(storage: 'chilled' | 'frozen', day: string): number | undefined {
  return receivingRange(storage, day)?.maxTenthC
}
