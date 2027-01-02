import { guestsApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText } from '@/shared/ui'

/** A button, not an automatic visit: link previews must not unsubscribe anyone. */
export default function UnsubscribePage() {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const { token = '' } = useParams()
  const stop = useAction(guestsApi.unsubscribe)
  return (
    <GuestPage>
      <h1 className="text-center text-2xl font-semibold">{t('stop.title')}</h1>
      {stop.data ? (
        <p className="text-center" role="status">
          {t('stop.done')}
        </p>
      ) : (
        <>
          <p className="text-center text-ink-soft">{t('stop.intro')}</p>
          <Button size="lg" busy={stop.isPending} onClick={() => stop.mutate({ params: { token } })}>
            {t('stop.submit')}
          </Button>
          {stop.error && (
            <p className="text-danger" role="alert">
              {errorText(stop.error)}
            </p>
          )}
        </>
      )}
    </GuestPage>
  )
}
