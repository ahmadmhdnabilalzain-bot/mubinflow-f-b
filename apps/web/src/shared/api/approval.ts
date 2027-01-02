import { createContext, useContext } from 'react'

/** The request that was refused: what a manager asked from elsewhere says yes to. */
export interface RefusedAction {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  body?: unknown
}

/** Asks a manager for their PIN. Resolves to a one-time token, or null when they cancel. */
export type RequestApproval = (permission: string, action: RefusedAction) => Promise<string | null>

export const ApprovalContext = createContext<RequestApproval>(async () => null)
export const useApprovalRequest = () => useContext(ApprovalContext)
