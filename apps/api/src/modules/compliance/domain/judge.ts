import type { CheckKindKey, Emirate, Limits } from '@mubinflow/contracts'
import {
  CHECK_RULES,
  COOLING,
  deliveryLimits,
  OUT_OF_CONTROL,
  outside,
  REHEAT_WITHIN_MINUTES,
  type Storage,
} from '@mubinflow/uae-rules'

export interface Reading {
  kind: CheckKindKey
  tempTenthC?: number | null | undefined
  passed?: boolean | null | undefined
  minutes?: number | null | undefined
  storage?: Storage | null | undefined
  /** Delivery: where it arrived, for the emirate's own rule. */
  emirate?: Emirate | undefined
  stage?: 'start' | 'mid' | 'end' | null | undefined
  roomTemperature?: boolean | undefined
  /** Cooling, holding and thawing: minutes since the start, by the server's clock. */
  sinceStart?: number | undefined
  /** Thawing: hours within which the food is cooked. */
  thawHours?: number | undefined
}

/** Minutes a timed piece of food has before it is thrown away. */
export const timerMinutes = (
  kind: 'holding' | 'thawing',
  storage: Storage | null | undefined,
  thawHours: number,
) =>
  kind === 'thawing' ? thawHours * 60 : OUT_OF_CONTROL[storage === 'hot' ? 'hot' : 'chilled'].withinMinutes

export type Problem = 'too_warm' | 'too_cold' | 'too_slow' | 'not_ok'

/** What has to be filled in before a reading can be judged, or null. */
export function missingAnswer(r: Reading): 'temperature_needed' | 'answer_needed' | null {
  const rule = CHECK_RULES[r.kind]
  if (rule.reads === 'timer') {
    if (r.stage !== 'end') return null
    return r.passed === null || r.passed === undefined ? 'answer_needed' : null
  }
  if (rule.reads === 'pass') return r.passed === null || r.passed === undefined ? 'answer_needed' : null
  if (r.kind === 'delivery' && (r.storage === 'ambient' || !r.storage)) {
    // Dry goods have no temperature: the person says whether they arrived in good order.
    return r.tempTenthC === null || r.tempTenthC === undefined
      ? r.passed === null || r.passed === undefined
        ? 'answer_needed'
        : null
      : null
  }
  return r.tempTenthC === null || r.tempTenthC === undefined ? 'temperature_needed' : null
}

/** What is wrong with a reading, or null when it passes. limits: the branch's limits for this kind. */
export function judge(r: Reading, limits: Limits): Problem | null {
  if (r.kind === 'holding' || r.kind === 'thawing') {
    // Throwing it away is always right. Serving or cooking it is only right in time.
    if (r.stage !== 'end' || r.passed === false) return null
    const within = timerMinutes(r.kind, r.storage, r.thawHours ?? 72)
    return (r.sinceStart ?? 0) > within ? 'too_slow' : null
  }
  if (r.passed === false) return 'not_ok'
  if (CHECK_RULES[r.kind].reads === 'pass') return null
  const temp = r.tempTenthC
  if (temp === null || temp === undefined) return null
  if (r.kind === 'cooling') {
    if (r.stage === 'start') return null
    const target = r.roomTemperature ? COOLING.roomFood : r.stage === 'mid' ? COOLING.stage : COOLING.end
    if (outside(temp, target)) return 'too_warm'
    return (r.sinceStart ?? 0) > target.withinMinutes ? 'too_slow' : null
  }
  // Food arriving and food leaving are both judged by how it has to travel.
  if (r.kind === 'delivery' || r.kind === 'dispatch') {
    return outside(temp, deliveryLimits(r.storage ?? 'ambient', r.emirate))
  }
  const wrong = outside(temp, limits)
  if (wrong) return wrong
  if (r.kind === 'reheating' && (r.minutes ?? 0) > REHEAT_WITHIN_MINUTES) return 'too_slow'
  return null
}

/** Failed checks that are looked at again. A rejected delivery or a sent-home cook has nothing to re-check. */
export const RECHECKED: readonly CheckKindKey[] = [
  'fridge',
  'freezer',
  'hot_holding',
  'cooking',
  'reheating',
  'frying_oil',
  'cleaning',
  'pest',
  'water_tank',
  'grease_trap',
  'calibration',
  'allergen',
]
