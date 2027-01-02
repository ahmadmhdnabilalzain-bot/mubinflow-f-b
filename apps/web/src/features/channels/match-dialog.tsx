import { channelsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, Dialog, SelectField, useErrorText, useToast } from '@/shared/ui'

/** Says once which of our dishes an item of the app is. */
export function MatchDialog({
  appId,
  item,
  onClose,
}: {
  appId: string
  item: { sku: string; name: string }
  onClose: () => void
}) {
  const t = useT('channels')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const menu = useApi(channelsApi.menu, { params: { id: appId } })
  const [dish, setDish] = useState('')
  const match = useAction(channelsApi.match, {
    refreshes: [channelsApi.queue, channelsApi.menu],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('which_dish', { name: item.name })}
      footer={
        <Button
          size="lg"
          disabled={!dish}
          busy={match.isPending}
          onClick={() =>
            match.mutate(
              { params: { id: appId }, body: { externalId: item.sku, menuItemId: dish } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('match')}
        </Button>
      }
    >
      <SelectField
        label={t('choose_dish')}
        placeholder="—"
        value={dish}
        onChange={(e) => setDish(e.target.value)}
        options={(menu.data?.items ?? [])
          .filter((i) => !i.leftOut && !i.notAllowed)
          .map((i) => ({ value: i.menuItemId, label: (lang === 'ar' && i.nameAr) || i.name }))}
      />
    </Dialog>
  )
}
