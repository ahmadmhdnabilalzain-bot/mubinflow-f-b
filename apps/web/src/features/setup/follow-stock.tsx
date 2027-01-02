import { catalogApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Toggle, useErrorText } from '@/shared/ui'

/** Offered while stock is being set up; off until somebody wants it. */
export function FollowStockOffer() {
  const t = useT('catalog')
  const settings = useApi(catalogApi.getSettings)
  const save = useAction(catalogApi.saveSettings, { refreshes: [catalogApi.getSettings] })
  const errorText = useErrorText('catalog')
  if (!settings.data) return null
  const now = settings.data
  return (
    <div className="grid gap-2">
      <Toggle
        label={t('soldOut.auto')}
        hint={t('soldOut.auto_hint')}
        checked={now.autoSoldOut}
        onChange={(autoSoldOut) => save.mutate({ body: { ...now, autoSoldOut } })}
      />
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
    </div>
  )
}
