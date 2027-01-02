import { newId } from '@mubinflow/core'
import { useMemo } from 'react'

/** One key for one thing asked: the same press sent twice is answered once, and a changed form is a new ask. */
export function useSendingKey(asked: unknown): string {
  const what = JSON.stringify(asked)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new key exactly when what is asked changes.
  return useMemo(() => newId(), [what])
}
