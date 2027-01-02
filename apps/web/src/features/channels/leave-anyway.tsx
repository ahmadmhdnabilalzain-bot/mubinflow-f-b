import { useState } from 'react'
import { ApiError } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog } from '@/shared/ui'

/**
 * Food still cooking leaves only on purpose. `refused` takes the server's refusal and how to send the same step again
 * with "anyway"; it answers false for any other error, which the caller shows as usual.
 */
export function useLeaveAnyway() {
  const t = useT('channels')
  const [asked, setAsked] = useState<{ dishes: string; again: () => void } | null>(null)
  const refused = (error: unknown, again: () => void): boolean => {
    if (!(error instanceof ApiError) || error.code !== 'food_not_ready') return false
    setAsked({ dishes: String(error.details.dishes ?? ''), again })
    return true
  }
  const dialog = asked && (
    <Dialog
      open
      onClose={() => setAsked(null)}
      title={t('early.title')}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={() => setAsked(null)}>
            {t('early.wait')}
          </Button>
          <Button
            size="lg"
            onClick={() => {
              asked.again()
              setAsked(null)
            }}
          >
            {t('early.go')}
          </Button>
        </>
      }
    >
      <p className="text-lg">
        {t('early.cooking')} <bdi className="font-semibold">{asked.dishes}</bdi>
      </p>
      <p className="mt-2 text-ink-soft">{t('early.sure')}</p>
    </Dialog>
  )
  return { refused, dialog }
}
