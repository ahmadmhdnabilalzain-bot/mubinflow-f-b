import { inboxApi } from '@mubinflow/contracts'
import { useHasFeature } from '@/entities/account'
import { useVenueLink } from '@/entities/server'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, useErrorText, useToast } from '@/shared/ui'

/** Linking one's own WhatsApp number, so as to ask the system from it. */
export function MyAssistantCard() {
  const venue = useVenueLink()
  const has = useHasFeature()
  return venue || !has('inbox') ? null : <Panel />
}

function Panel() {
  const t = useT('inbox')
  const toast = useToast()
  const errorText = useErrorText('inbox')
  const state = useApi(inboxApi.myAssistant)
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const link = useAction(inboxApi.linkMyAssistant)
  const unlink = useAction(inboxApi.unlinkMyAssistant, { refreshes: [inboxApi.myAssistant] })
  if (!state.data) return null
  const { phone, available } = state.data
  return (
    <Card title={t('mine.title')} className="w-full max-w-xl">
      <div className="grid justify-items-start gap-3">
        <p>{t('mine.intro')}</p>
        {!available ? (
          <p className="text-ink-soft">{t('mine.no_number')}</p>
        ) : (
          <>
            {phone && (
              <p>
                {t('mine.linked')} <bdi dir="ltr">{phone}</bdi>
              </p>
            )}
            {link.data && (
              <p role="status">
                {t('mine.send')}{' '}
                <code dir="ltr" className="select-all rounded-control bg-sunken px-2 py-1 font-semibold">
                  link {link.data.code}
                </code>
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button busy={link.isPending} onClick={() => link.mutate({}, failed)}>
                {t(phone ? 'mine.again' : 'mine.link')}
              </Button>
              {phone && (
                <Button variant="secondary" busy={unlink.isPending} onClick={() => unlink.mutate({}, failed)}>
                  {t('mine.unlink')}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  )
}
