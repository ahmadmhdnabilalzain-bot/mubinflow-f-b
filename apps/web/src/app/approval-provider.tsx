import { identityApi } from '@mubinflow/contracts'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, ApprovalContext, call, currentBranchId } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, PinPad, useErrorText } from '@/shared/ui'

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
  const [asked, setAsked] = useState<string | null>(null)
  const finish = useCallback((token: string | null) => {
    answer.current?.(token)
    answer.current = null
    setAsked(null)
    setPermission(null)
  }, [])
  const askPhone = async () => {
    if (!permission) return
    setError(undefined)
    try {
      setAsked(
        (await call(identityApi.askApproval, { body: { permission, branchId: currentBranchId() } })).id,
      )
    } catch (e) {
      setError(errorText(e))
    }
  }
  // Looked for every couple of seconds until the manager answers or it lapses.
  useEffect(() => {
    if (!asked) return
    const timer = window.setInterval(async () => {
      const now = await call(identityApi.approvalStatus, { params: { id: asked } }).catch(() => null)
      if (!now || now.state === 'waiting') return
      if (now.state === 'approved' && now.approvalToken) return finish(now.approvalToken)
      setAsked(null)
      setError(t(now.state === 'refused' ? 'approval.refused' : 'approval.lapsed'))
    }, 2_000)
    return () => window.clearInterval(timer)
  }, [asked, finish, t])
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
        {asked ? (
          <p role="status" className="text-center font-semibold">
            {t('approval.waiting')}
          </p>
        ) : (
          <Button size="lg" variant="secondary" className="mt-3 w-full" onClick={askPhone}>
            {t('approval.ask_phone')}
          </Button>
        )}
      </Dialog>
    </ApprovalContext.Provider>
  )
}
