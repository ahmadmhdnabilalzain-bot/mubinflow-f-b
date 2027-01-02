import { useCallback } from 'react'
import { useLocalName } from '@/shared/i18n'

/** The supplier of an order, a delivery, a bill or a batch, in the reader's language. */
export function useSupplierName() {
  const localName = useLocalName()
  return useCallback(
    (of: { supplierName: string | null; supplierNameAr?: string | null }) =>
      localName({ name: of.supplierName ?? '', nameAr: of.supplierNameAr }),
    [localName],
  )
}
