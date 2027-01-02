import { privateRequestApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Toggle, useErrorText, useToast } from '@/shared/ui'

/** Lets guests ask for a private event from the booking page. */
export function PrivatePageSwitch() {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const page = useApi(privateRequestApi.settings)
  const save = useAction(privateRequestApi.saveSettings, { refreshes: [privateRequestApi.settings] })
  if (!page.data) return null
  return (
    <div className="mb-4 max-w-xl">
      <Toggle
        label={t('request.take')}
        hint={t('request.take_hint')}
        checked={page.data.open}
        onChange={(open) =>
          save.mutate({ body: { open } }, { onError: (error) => toast('error', errorText(error)) })
        }
      />
      {page.data.open && (
        <p dir="ltr" className="break-all text-sm text-ink-soft" data-testid="request-url">
          {page.data.url}
        </p>
      )}
    </div>
  )
}
