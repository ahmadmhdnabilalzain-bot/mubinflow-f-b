import { type OperatorCapability, type OperatorRole, operatorCan } from '@mubinflow/contracts'
import { createContext, useContext } from 'react'

export interface Staff {
  id: string
  name: string
  email: string
  role: OperatorRole
  resellerName: string | null
  resellerId: string | null
}

const Context = createContext<Staff | null>(null)
export const OperatorProvider = Context.Provider

/** The member of the seller's staff who is signed in to the console. */
export function useOperator() {
  const staff = useContext(Context)
  if (!staff) throw new Error('useOperator needs a page of the console')
  return {
    staff,
    can: (capability: OperatorCapability) => operatorCan(staff.role, capability),
    /** For what only the seller itself does. */
    isSeller: staff.resellerName === null,
  }
}
