import { identityApi } from '@mubinflow/contracts'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { ApiError, ApprovalContext, call, currentBranchId } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Dialog, PinPad, useErrorText } from '@/shared/ui'

/** Shows the manager PIN window whenever an action asks for approval. */
export function ApprovalProvider({ children }: { children: ReactNode }) {
  const t = useT('common')
  const errorText = useErrorText()
  const [permission, setPermission] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const answer = useRef<((token: string | null) => void) | null>(null)

  const request = useCallback((wanted: string) => {
    setError(undefined)
    setPermission(wanted)
    return new Promise<string | null>((resolve) => {
      answer.current = resolve
    })
  }, [])
  const finish = (token: string | null) => {
    answer.current?.(token)
    answer.current = null
    setPermission(null)
  }
  const submit = async (pin: string) => {
    if (!permission) return
    setBusy(true)
    try {
      const { approvalToken } = await call(identityApi.approve, {
        body: { pin, permission, branchId: currentBranchId() },
      })
      finish(approvalToken)
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'not_approved' ? t('errors.forbidden') : errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <ApprovalContext.Provider value={request}>
      {children}
      <Dialog
        open={permission !== null}
        onClose={() => finish(null)}
        title={t('approval.title')}
        description={t('approval.body')}
        size="sm"
      >
        <PinPad label={t('approval.pin')} busy={busy} error={error} onSubmit={submit} />
      </Dialog>
    </ApprovalContext.Provider>
  )
}
