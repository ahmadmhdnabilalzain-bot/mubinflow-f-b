/** What a first shift holds, by job. Short: what someone can learn and show in one day. */
import type { FirstDayTask, Job } from '@mubinflow/contracts'

const EVERYONE: FirstDayTask[] = ['clock', 'safety', 'hygiene', 'allergy', 'team']
const TAKES_ORDERS = new Set<Job>([
  'waiter',
  'cashier',
  'bartender',
  'barista',
  'host',
  'supervisor',
  'manager',
])
const KITCHEN = new Set<Job>(['chef', 'cook', 'kitchen_helper'])

export function firstDayTasks(job: Job): FirstDayTask[] {
  if (TAKES_ORDERS.has(job)) return [...EVERYONE, 'practice_order', 'practice_send', 'practice_pay']
  if (KITCHEN.has(job)) return [...EVERYONE, 'kitchen_screen', 'date_labels']
  return EVERYONE
}

export const taskHow = (task: FirstDayTask): 'tick' | 'clock' | 'till' =>
  task === 'clock' ? 'clock' : task.startsWith('practice_') ? 'till' : 'tick'
