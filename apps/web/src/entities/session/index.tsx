import { type Branch, identityApi, type Me, type Permission } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { call, currentBranchId, rememberBranch, useApi } from '@/shared/api'
import { setClosingHour } from '@/shared/lib/trading-day.ts'
import { ErrorState, Loading } from '@/shared/ui'

const DEVICE_KEY = 'mf.device'
/** Remembers that this browser is a connected till, so people sign in with a PIN here. */
export const rememberDevice = (kind: string | null) =>
  kind ? localStorage.setItem(DEVICE_KEY, kind) : localStorage.removeItem(DEVICE_KEY)
export const rememberedDevice = () => localStorage.getItem(DEVICE_KEY)
export const signInPath = () => (localStorage.getItem(DEVICE_KEY) ? '/device' : '/login')

interface Session {
  me: Me
  branch: Branch
  selectBranch: (id: string) => void
  /** Checks a permission in the chosen branch. */
  can: (permission: Permission) => boolean
  /** Holds it for what all branches share. */
  canForAll: (permission: Permission) => boolean
}
const Context = createContext<Session | null>(null)

/** Loads who is signed in and which branch they work in. Sends everyone else to the sign-in page. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const query = useApi(identityApi.me, { live: ['identity'] })
  const client = useQueryClient()
  const [branchId, setBranchId] = useState(currentBranchId)
  const me = query.data
  const branch = me?.branches.find((b) => b.id === branchId) ?? me?.branches[0]

  useEffect(() => {
    if (branch && branch.id !== currentBranchId()) {
      rememberBranch(branch.id)
      setBranchId(branch.id)
    }
  }, [branch])

  const selectBranch = useCallback(
    (id: string) => {
      rememberBranch(id)
      setBranchId(id)
      client.invalidateQueries()
    },
    [client],
  )
  // Before the pages below are drawn: their date fields start on the day that is still open.
  if (branch) setClosingHour(branch.closingHour)
  const value = useMemo<Session | null>(() => {
    if (!me || !branch) return null
    const held = new Set([...me.permissions, ...(me.branchPermissions[branch.id] ?? [])])
    const forAll = new Set(me.wholeCompany)
    return {
      me,
      branch,
      selectBranch,
      can: (permission) => held.has(permission),
      canForAll: (permission) => forAll.has(permission),
    }
  }, [me, branch, selectBranch])

  if (value && branch?.id === currentBranchId())
    return <Context.Provider value={value}>{children}</Context.Provider>
  if (query.error?.status === 401) return <Navigate to={signInPath()} replace />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return <Loading />
}

export function useSession(): Session {
  const value = useContext(Context)
  if (!value) throw new Error('useSession needs a signed-in page')
  return value
}

/** Shows its content only to people who hold the permission. */
export function Can({ permission, children }: { permission: Permission; children: ReactNode }) {
  return useSession().can(permission) ? children : null
}

export { screenAfterEmailSignIn, screenAfterSignIn } from './work-screen.ts'

/** What the person who has just signed in may do in their branch. Nothing, should asking fail. */
export async function heldAfterSignIn(): Promise<ReadonlySet<string>> {
  const me = await call(identityApi.me).catch(() => null)
  const branch = me?.branches.find((b) => b.id === currentBranchId()) ?? me?.branches[0]
  return new Set([...(me?.permissions ?? []), ...(me?.branchPermissions[branch?.id ?? ''] ?? [])])
}
