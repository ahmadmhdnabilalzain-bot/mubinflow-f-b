import { orderingApi } from '@mubinflow/contracts'
import { useCallback } from 'react'
import { useApi } from '@/shared/api'
import { useLocalName } from '@/shared/i18n'
import { reasonIn } from './reason-in.ts'

/** A stored reason in the reader's language. */
export function useReasonName() {
  const localName = useLocalName()
  const reasons = useApi(orderingApi.reasons)
  const list = reasons.data
  const separator = localName({ name: ', ', nameAr: '، ' })
  return useCallback(
    (stored: string) => reasonIn(list ?? [], stored, localName, separator),
    [list, localName, separator],
  )
}
