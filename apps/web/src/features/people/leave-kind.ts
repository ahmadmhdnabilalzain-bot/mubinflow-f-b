import type { LeaveRequest } from '@mubinflow/contracts'
import { useLocalName, useT } from '@/shared/i18n'

/** What a request is called: the law's kinds by their own words, the company's own kinds by its names. */
export function useLeaveKindName() {
  const t = useT('people')
  const localName = useLocalName()
  return (r: Pick<LeaveRequest, 'kind' | 'typeName' | 'typeNameAr'>) =>
    r.kind === 'other' && r.typeName
      ? localName({ name: r.typeName, nameAr: r.typeNameAr })
      : t(`leave.kinds.${r.kind}`)
}
