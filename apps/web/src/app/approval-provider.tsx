import { identityApi } from '@mubinflow/contracts'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useLink } from '@/entities/server'
import { ApiError, ApprovalContext, call, currentBranchId, type RefusedAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, PinPad, useErrorText } from '@/shared/ui'

/** Shows the manager PIN window whenever an action asks for approval. */
export function ApprovalProvider({ children }: { children: ReactNode }) {
  const t = useT('common')
  const errorText = useErrorText()
  // A venue's own server asks a manager away from the venue through the cloud: with the line down it cannot.
  const link = useLink()
  const lineDown = link?.state === 'live' && !link.online
  const [permission, setPermission] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const answer = useRef<((token: string | null) => void) | null>(null)
  const refused = useRef<RefusedAction | null>(null)

  const request = useCallback((wanted: string, action: RefusedAction) => {
    refused.current = action
    setError(undefined)
    setPermission(wanted)
    return new Promise<string | null>((resolve) => {
      answer.current = resolve
    })
  }, [])
  // The question sent to a manager's phone, while it waits for an answer.
  const [asked, setAsked] = useState<string | null>(null)
  const answerWith = useCallback((token: string | null) => {
    answer.current?.(token)
    answer.current = null
    setPermission(null)
  }, [])
  const finish = (token: string | null) => {
    setAsked(null)
    answerWith(token)
  }
  // The device's Back button leaves the screen that asked, so it also takes the question back: nothing is done
  // behind a screen that is no longer there to say what to do next.
  useEffect(() => {
    if (!permission) return
    const leave = () => {
      setAsked(null)
      answerWith(null)
    }
    window.addEventListener('popstate', leave)
    return () => window.removeEventListener('popstate', leave)
  }, [permission, answerWith])
  const askElsewhere = async () => {
    const action = refused.current
    if (!permission || !action) return
    setError(undefined)
    try {
      const what = document.querySelector('h1')?.textContent?.slice(0, 120) ?? null
      const { id } = await call(identityApi.askApproval, {
        body: { permission, branchId: currentBranchId(), what, action },
      })
      setAsked(id)
    } catch (e) {
      setError(errorText(e))
    }
  }
  useEffect(() => {
    if (!asked) return
    const timer = setInterval(async () => {
      const answer = await call(identityApi.collectApproval, { params: { id: asked } }).catch(() => null)
      if (answer?.state === 'approved') {
        setAsked(null)
        answerWith(answer.approvalToken)
      } else if (answer && answer.state !== 'waiting') {
        setAsked(null)
        setError(t(answer.state === 'refused' ? 'approval.refused' : 'approval.gone'))
      }
    }, 2_000)
    return () => clearInterval(timer)
  }, [asked, t, answerWith])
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
        <div className="grid gap-4">
          <PinPad label={t('approval.pin')} busy={busy} error={error} onSubmit={submit} />
          {lineDown ? (
            <p role="status" className="text-center text-warn">
              {t('approval.line_down')}
            </p>
          ) : asked ? (
            <p role="status" className="text-center font-semibold">
              {t('approval.waiting')}
            </p>
          ) : (
            <Button variant="secondary" size="lg" onClick={askElsewhere}>
              {t('approval.ask')}
            </Button>
          )}
        </div>
      </Dialog>
    </ApprovalContext.Provider>
  )
}
