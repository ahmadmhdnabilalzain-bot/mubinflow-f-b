import { createContext, useContext } from 'react'

/** Asks a manager for their PIN. Resolves to a one-time token, or null when they cancel. */
export type RequestApproval = (permission: string) => Promise<string | null>

export const ApprovalContext = createContext<RequestApproval>(async () => null)
export const useApprovalRequest = () => useContext(ApprovalContext)
